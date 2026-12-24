const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");
const { checkRateLimit } = require("./_ratelimit");

const MAX_XP_DELTA = 500;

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

function parseNonNegInt(value) {
    if (value === undefined || value === null || value === "") return null;
    const num = Number(value);
    if (!Number.isInteger(num) || num < 0) return null;
    return Math.min(1000000, num);
}

function clampXpDelta(value) {
    const num = Number(value ?? 0);
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.min(MAX_XP_DELTA, Math.trunc(num)));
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

module.exports = async function handler(req, res) {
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
        if (req.method === "POST" && !checkRateLimit(req, res, {
            bucket: "leaderboard",
            limit: 60,
            windowMs: 60 * 1000
        })) {
            return;
        }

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

            let body;
            try {
                body = await parseJsonBody(req);
            } catch (parseErr) {
                return res.status(400).json({ error: parseErr.message || "Dữ liệu JSON không hợp lệ" });
            }

            const xpDelta = clampXpDelta(body.xpDelta);
            const streakVal = parseNonNegInt(body.streak);
            const wordsMasteredVal = parseNonNegInt(body.wordsMastered);

            const updateRes = await db.query(
                `UPDATE users
                 SET
                     xp = xp + $1,
                     streak = GREATEST(streak, $2),
                     words_mastered = GREATEST(words_mastered, $3)
                 WHERE id = $4
                 RETURNING id, username, display_name, role, xp, streak, words_mastered`,
                [xpDelta, streakVal ?? 0, wordsMasteredVal ?? 0, authUser.id]
            );

            if (updateRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy người dùng." });
            }

            const rankedUser = await getRankedUserById(db, authUser.id);
            return res.status(200).json({
                user: rankedUser || updateRes.rows[0]
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        console.error("[/api/leaderboard] Error:", err);
        return res.status(500).json({
            error: "Lỗi cơ sở dữ liệu khi xử lý bảng xếp hạng."
        });
    }
};
