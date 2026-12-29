const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");
const { checkRateLimit } = require("./_ratelimit");

const MAX_XP_DELTA = 80;
const MAX_DAILY_XP = 2500;

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === "object") return req.body;
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 64 * 1024) {
                reject(new Error("Payload quá lớn"));
            }
        });
        req.on("end", () => {
            if (!data) return resolve({});
            try {
                resolve(JSON.parse(data));
            } catch {
                reject(new Error("Dữ liệu JSON không hợp lệ"));
            }
        });
        req.on("error", reject);
    });
}

function clampXpDelta(value) {
    const num = Number(value ?? 0);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(MAX_XP_DELTA, Math.trunc(num)));
}

function computeMasteredFromProgress(progress) {
    if (!progress || typeof progress !== "object" || Array.isArray(progress)) return 0;
    let count = 0;
    for (const val of Object.values(progress)) {
        if (val === "easy") count++;
    }
    return count;
}

function formatUtcDate(date) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, "0");
    const d = String(date.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function computeStreakFromDailyLog(dailyLog, now = new Date()) {
    if (!dailyLog || typeof dailyLog !== "object" || Array.isArray(dailyLog)) return 0;
    const activeDates = new Set();
    for (const [k, v] of Object.entries(dailyLog)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number(v) > 0) {
            activeDates.add(k);
        }
    }
    if (activeDates.size === 0) return 0;

    // Cho phép lệch múi giờ +14h / -12h (kiểm tra từ ngày mai UTC lùi về hôm qua UTC để tìm điểm neo gần nhất)
    const anchorCandidates = [1, 0, -1].map((offset) => {
        const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
        return { dt, key: formatUtcDate(dt) };
    });
    const anchor = anchorCandidates.find((c) => activeDates.has(c.key));
    if (!anchor) return 0;

    let streak = 0;
    const cursor = new Date(anchor.dt.getTime());
    while (activeDates.has(formatUtcDate(cursor)) && streak < 3650) {
        streak++;
        cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
}

async function getRankedUserById(db, userId) {
    const res = await db.query(
        `WITH ranked AS (
            SELECT
                id,
                username,
                display_name,
                role,
                xp,
                streak,
                words_mastered,
                ROW_NUMBER() OVER (
                    ORDER BY xp DESC, words_mastered DESC, streak DESC, id ASC
                )::int AS rank
            FROM users
        )
        SELECT id, username, display_name, role, xp, streak, words_mastered, rank
        FROM ranked
        WHERE id = $1`,
        [userId]
    );
    return res.rows[0] || null;
}

async function handler(req, res) {
    setCors(res);

    if (req.method === "OPTIONS") {
        return res.status(204).end();
    }

    if (!getConnectionString()) {
        return res.status(503).json({
            error: "Chưa cấu hình DATABASE_URL cho PostgreSQL",
            code: "DB_NOT_CONFIGURED"
        });
    }

    try {
        const db = await ensureDatabaseReady();

        if (req.method === "GET") {
            const authUser = await getAuthUser(req, db);

            const topRes = await db.query(`
                WITH ranked AS (
                    SELECT
                        id,
                        username,
                        display_name,
                        role,
                        xp,
                        streak,
                        words_mastered,
                        ROW_NUMBER() OVER (
                            ORDER BY xp DESC, words_mastered DESC, streak DESC, id ASC
                        )::int AS rank
                    FROM users
                )
                SELECT id, username, display_name, role, xp, streak, words_mastered, rank
                FROM ranked
                ORDER BY rank ASC
                LIMIT 20
            `);

            let me = null;
            if (authUser) {
                me = topRes.rows.find((row) => row.id === authUser.id) || null;
                if (!me) {
                    me = await getRankedUserById(db, authUser.id);
                }
            }

            return res.status(200).json({
                leaderboard: topRes.rows,
                me
            });
        }

        if (req.method === "POST") {
            const authUser = await getAuthUser(req, db);
            if (!authUser) {
                return res.status(401).json({
                    error: "Vui lòng đăng nhập để cập nhật điểm và bảng xếp hạng."
                });
            }

            if (!checkRateLimit(req, res, {
                bucket: `leaderboard:u:${authUser.id}`,
                limit: 40,
                windowMs: 60 * 1000
            })) {
                return;
            }

            let body;
            try {
                body = await parseJsonBody(req);
            } catch (parseErr) {
                return res.status(400).json({ error: parseErr.message || "Dữ liệu JSON không hợp lệ" });
            }

            const requestedDelta = clampXpDelta(body.xpDelta);

            // Tính words_mastered và streak phía server từ user_learning_state để chống fake điểm
            const stateRes = await db.query(
                `SELECT progress, daily_log
                 FROM user_learning_state
                 WHERE user_id = $1
                 LIMIT 1`,
                [authUser.id]
            );

            let verifiedMastered = 0;
            let verifiedStreak = 0;
            if (stateRes.rowCount > 0) {
                verifiedMastered = computeMasteredFromProgress(stateRes.rows[0].progress);
                verifiedStreak = computeStreakFromDailyLog(stateRes.rows[0].daily_log);
            } else {
                // Tài khoản mới chưa kịp sync lần đầu: giới hạn chặt giá trị khởi tạo
                const fallbackMastered = Math.trunc(Number(body.wordsMastered) || 0);
                const fallbackStreak = Math.trunc(Number(body.streak) || 0);
                verifiedMastered = Math.max(0, Math.min(40, fallbackMastered));
                verifiedStreak = Math.max(0, Math.min(2, fallbackStreak));
            }

            // Áp trần XP theo ngày lưu trực tiếp trong PostgreSQL (không bị reset khi serverless cold start)
            const updateRes = await db.query(
                `UPDATE users
                 SET
                     xp = xp + LEAST($1::int, GREATEST(0, $4::int - CASE WHEN daily_xp_date = CURRENT_DATE THEN daily_xp ELSE 0 END)),
                     daily_xp = LEAST($4::int, (CASE WHEN daily_xp_date = CURRENT_DATE THEN daily_xp ELSE 0 END) + $1::int),
                     daily_xp_date = CURRENT_DATE,
                     last_xp_at = NOW(),
                     streak = GREATEST(streak, $2::int),
                     words_mastered = GREATEST(words_mastered, $3::int)
                 WHERE id = $5
                 RETURNING id, username, display_name, role, xp, streak, words_mastered, daily_xp`,
                [requestedDelta, verifiedStreak, verifiedMastered, MAX_DAILY_XP, authUser.id]
            );

            if (updateRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy người dùng." });
            }

            const rankedUser = await getRankedUserById(db, authUser.id);
            return res.status(200).json({
                user: rankedUser || updateRes.rows[0],
                dailyXpCap: MAX_DAILY_XP
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        console.error("[/api/leaderboard] Error:", err);
        return res.status(500).json({
            error: "Lỗi cơ sở dữ liệu khi xử lý bảng xếp hạng."
        });
    }
}

handler._helpers = {
    MAX_XP_DELTA,
    MAX_DAILY_XP,
    clampXpDelta,
    computeMasteredFromProgress,
    computeStreakFromDailyLog
};

module.exports = handler;
