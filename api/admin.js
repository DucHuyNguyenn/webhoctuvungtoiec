const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");

const VALID_LEVELS = new Set(["500-600", "600-700", "700-800", "800-900"]);

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === "object") return req.body;
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 64 * 1024) reject(new Error("Payload quá lớn"));
        });
        req.on("end", () => {
            if (!data) return resolve({});
            try {
                resolve(JSON.parse(data));
            } catch {
                reject(new Error("JSON không hợp lệ"));
            }
        });
        req.on("error", reject);
    });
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
        const db = await ensureDatabaseReady();
        const admin = await getAuthUser(req, db);

        if (!admin) {
            return res.status(401).json({ error: "Vui lòng đăng nhập tài khoản Admin." });
        }
        if (admin.role !== "admin") {
            return res.status(403).json({ error: "Chỉ tài khoản Admin mới có quyền truy cập Dashboard." });
        }

        if (req.method === "GET") {
            const resource = String((req.query && req.query.resource) || "overview");

            if (resource === "vocab") {
                const q = String((req.query && req.query.q) || "").trim();
                const level = String((req.query && req.query.level) || "").trim();
                const pos = String((req.query && req.query.pos) || "").trim().toLowerCase();
                const sort = String((req.query && req.query.sort) || "newest").trim().toLowerCase();
                const onlyUserAdded = String((req.query && req.query.onlyUserAdded) || "") === "1";
                const onlyWithImage = String((req.query && req.query.onlyWithImage) || "") === "1";
                const page = Math.max(1, Number((req.query && req.query.page) || 1) || 1);
                const limit = Math.min(100, Math.max(10, Number((req.query && req.query.limit) || 30) || 30));
                const offset = (page - 1) * limit;

                const baseWhere = [];
                const baseParams = [];

                if (level && VALID_LEVELS.has(level)) {
                    baseParams.push(level);
                    baseWhere.push(`v.level = $${baseParams.length}`);
                }
                if (q) {
                    baseParams.push(`%${q}%`);
                    baseWhere.push(`(v.word ILIKE $${baseParams.length} OR v.meaning ILIKE $${baseParams.length} OR v.example ILIKE $${baseParams.length})`);
                }
                if (onlyUserAdded) {
                    baseWhere.push(`v.created_by IS NOT NULL`);
                }
                if (onlyWithImage) {
                    baseWhere.push(`v.image_url IS NOT NULL AND v.image_url <> ''`);
                }

                const baseWhereSql = baseWhere.length > 0 ? `WHERE ${baseWhere.join(" AND ")}` : "";

                // Thống kê số lượng từng loại từ trong mốc điểm + từ khóa hiện tại
                const posCountRes = await db.query(
                    `SELECT
                        COUNT(*)::int AS all,
                        COUNT(*) FILTER (WHERE LOWER(v.pos) ~ '(^|/)n($|/)')::int AS n,
                        COUNT(*) FILTER (WHERE LOWER(v.pos) ~ '(^|/)v($|/)')::int AS v,
                        COUNT(*) FILTER (WHERE LOWER(v.pos) ~ '(^|/)adj($|/)')::int AS adj,
                        COUNT(*) FILTER (WHERE LOWER(v.pos) ~ '(^|/)adv($|/)')::int AS adv,
                        COUNT(*) FILTER (WHERE v.pos LIKE '%/%')::int AS multi,
                        COUNT(*) FILTER (WHERE LOWER(v.pos) !~ '(^|/)(n|v|adj|adv)($|/)')::int AS other
                     FROM vocab v ${baseWhereSql}`,
                    baseParams
                );

                const where = [...baseWhere];
                const params = [...baseParams];

                if (pos === "n" || pos === "v" || pos === "adj" || pos === "adv") {
                    where.push(`LOWER(v.pos) ~ '(^|/)${pos}($|/)'`);
                } else if (pos === "multi") {
                    where.push(`v.pos LIKE '%/%'`);
                } else if (pos === "other") {
                    where.push(`LOWER(v.pos) !~ '(^|/)(n|v|adj|adv)($|/)'`);
                }

                const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

                const orderSql =
                    sort === "az"
                        ? "ORDER BY LOWER(v.word) ASC, v.id ASC"
                        : sort === "za"
                            ? "ORDER BY LOWER(v.word) DESC, v.id DESC"
                            : sort === "user_added"
                                ? "ORDER BY (v.created_by IS NOT NULL) DESC, v.id DESC"
                                : "ORDER BY v.id DESC";

                const countRes = await db.query(
                    `SELECT COUNT(*)::int AS total FROM vocab v ${whereSql}`,
                    params
                );
                const total = countRes.rows[0].total;

                params.push(limit, offset);
                const listRes = await db.query(
                    `SELECT v.id, v.word, v.pos, v.ipa, v.meaning, v.example, v.examples, v.level, v.image_url, v.created_at,
                            u.username AS created_by_username
                     FROM vocab v
                     LEFT JOIN users u ON u.id = v.created_by
                     ${whereSql}
                     ${orderSql}
                     LIMIT $${params.length - 1} OFFSET $${params.length}`,
                    params
                );

                return res.status(200).json({
                    total,
                    page,
                    limit,
                    totalPages: Math.max(1, Math.ceil(total / limit)),
                    posCounts: posCountRes.rows[0],
                    words: listRes.rows
                });
            }

            // Overview: stats + realtime online list + user list
            const [statsRes, onlineRes, usersRes, bandRes] = await Promise.all([
                db.query(`
                    SELECT
                        (SELECT COUNT(*)::int FROM users) AS total_users,
                        (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS total_admins,
                        (SELECT COUNT(*)::int FROM vocab) AS total_vocab,
                        (SELECT COUNT(*)::int FROM study_sessions) AS total_sessions,
                        (SELECT COUNT(*)::int FROM feedback WHERE status = 'new') AS unread_feedback,
                        (SELECT COUNT(*)::int FROM feedback) AS total_feedback,
                        (SELECT COUNT(DISTINCT COALESCE(user_id::text, session_key))::int FROM user_presence WHERE last_seen_at >= NOW() - INTERVAL '35 seconds') AS online_now
                `),
                db.query(`
                    SELECT session_key, user_id, username, display_name, role, current_view, current_band, last_seen_at
                    FROM (
                        SELECT DISTINCT ON (COALESCE(user_id::text, session_key))
                            session_key, user_id, username, display_name, role, current_view, current_band, last_seen_at
                        FROM user_presence
                        WHERE last_seen_at >= NOW() - INTERVAL '35 seconds'
                        ORDER BY COALESCE(user_id::text, session_key), last_seen_at DESC
                    ) dedup
                    ORDER BY last_seen_at DESC
                `),
                db.query(`
                    SELECT
                        u.id, u.username, u.display_name, u.email, u.role, u.created_at, u.last_login_at,
                        (SELECT COUNT(*)::int FROM study_sessions s WHERE s.user_id = u.id) AS session_count,
                        (SELECT COUNT(*)::int FROM vocab v WHERE v.created_by = u.id) AS vocab_added_count,
                        EXISTS (
                            SELECT 1 FROM user_presence p
                            WHERE p.user_id = u.id AND p.last_seen_at >= NOW() - INTERVAL '35 seconds'
                        ) AS is_online
                    FROM users u
                    ORDER BY is_online DESC, u.created_at DESC
                `),
                db.query(`
                    SELECT level, COUNT(*)::int AS count
                    FROM vocab
                    GROUP BY level
                    ORDER BY level ASC
                `)
            ]);

            return res.status(200).json({
                stats: statsRes.rows[0],
                bandBreakdown: bandRes.rows,
                onlineUsers: onlineRes.rows,
                users: usersRes.rows,
                serverTime: new Date().toISOString()
            });
        }

        if (req.method === "PATCH") {
            const targetUserId = Number(req.query && req.query.userId);
            if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
                return res.status(400).json({ error: "ID người dùng không hợp lệ." });
            }
            if (targetUserId === admin.id) {
                return res.status(400).json({ error: "Không thể tự thay đổi quyền của chính mình." });
            }

            const body = await parseJsonBody(req);
            const newRole = String(body.role || "").trim();
            if (newRole !== "admin" && newRole !== "user") {
                return res.status(400).json({ error: "Quyền không hợp lệ (chọn admin hoặc user)." });
            }

            const updateRes = await db.query(
                `UPDATE users SET role = $1 WHERE id = $2
                 RETURNING id, username, display_name, email, role`,
                [newRole, targetUserId]
            );
            if (updateRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy người dùng." });
            }

            return res.status(200).json({
                message: `Đã đổi quyền của ${updateRes.rows[0].username} thành ${newRole}`,
                user: updateRes.rows[0]
            });
        }

        if (req.method === "DELETE") {
            const targetUserId = Number(req.query && req.query.userId);
            if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
                return res.status(400).json({ error: "ID người dùng không hợp lệ." });
            }
            if (targetUserId === admin.id) {
                return res.status(400).json({ error: "Không thể tự xóa tài khoản Admin đang đăng nhập." });
            }

            const delRes = await db.query(
                "DELETE FROM users WHERE id = $1 RETURNING id, username",
                [targetUserId]
            );
            if (delRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy người dùng." });
            }

            return res.status(200).json({
                message: `Đã xóa tài khoản ${delRes.rows[0].username}`,
                deleted: delRes.rows[0]
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        console.error("[/api/admin] Error:", err);
        return res.status(500).json({ error: "Lỗi máy chủ khi tải dữ liệu Admin Dashboard." });
    }
};
