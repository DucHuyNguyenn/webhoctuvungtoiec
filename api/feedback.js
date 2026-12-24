const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");
const { checkRateLimit } = require("./_ratelimit");

const VALID_CATEGORIES = new Set(["bug", "feature", "vocab", "other"]);
const VALID_STATUSES = new Set(["new", "resolved"]);

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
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
        if (req.method === "POST" && !checkRateLimit(req, res, {
            bucket: "feedback",
            limit: 10,
            windowMs: 10 * 60 * 1000
        })) {
            return;
        }

        const db = await ensureDatabaseReady();

        // Người dùng (hoặc khách) gửi góp ý
        if (req.method === "POST") {
            const body = await parseJsonBody(req);
            const authUser = await getAuthUser(req, db);

            const message = String(body.message || "").trim();
            const category = VALID_CATEGORIES.has(String(body.category || "").trim())
                ? String(body.category).trim()
                : "feature";
            const ratingNum = Number(body.rating);
            const rating = Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : 5;

            if (!message || message.length < 4) {
                return res.status(400).json({ error: "Vui lòng nhập nội dung góp ý (tối thiểu 4 ký tự)." });
            }
            if (message.length > 1500) {
                return res.status(400).json({ error: "Nội dung góp ý tối đa 1.500 ký tự." });
            }

            const userId = authUser ? authUser.id : null;
            const username = authUser ? authUser.username : "Khách";
            const displayName = authUser ? (authUser.display_name || authUser.username) : "Khách vãng lai";

            const insertRes = await db.query(
                `INSERT INTO feedback (user_id, username, display_name, category, rating, message, status)
                 VALUES ($1, $2, $3, $4, $5, $6, 'new')
                 RETURNING id, user_id, username, display_name, category, rating, message, status, created_at`,
                [userId, username, displayName, category, rating, message]
            );

            return res.status(201).json({
                message: "Cảm ơn bạn! Góp ý đã được gửi tới Admin.",
                feedback: insertRes.rows[0]
            });
        }

        // Các thao tác đọc / cập nhật / xóa chỉ dành cho Admin
        const admin = await getAuthUser(req, db);
        if (!admin) {
            return res.status(401).json({ error: "Vui lòng đăng nhập tài khoản Admin." });
        }
        if (admin.role !== "admin") {
            return res.status(403).json({ error: "Chỉ Admin mới có quyền đọc góp ý." });
        }

        if (req.method === "GET") {
            const status = String((req.query && req.query.status) || "").trim();
            const result = VALID_STATUSES.has(status)
                ? await db.query(
                    `SELECT id, user_id, username, display_name, category, rating, message, status, created_at
                     FROM feedback
                     WHERE status = $1
                     ORDER BY created_at DESC, id DESC`,
                    [status]
                )
                : await db.query(
                    `SELECT id, user_id, username, display_name, category, rating, message, status, created_at
                     FROM feedback
                     ORDER BY CASE WHEN status = 'new' THEN 0 ELSE 1 END, created_at DESC, id DESC`
                );

            const unreadRes = await db.query(
                "SELECT COUNT(*)::int AS unread FROM feedback WHERE status = 'new'"
            );

            return res.status(200).json({
                unread: unreadRes.rows[0].unread,
                total: result.rows.length,
                items: result.rows
            });
        }

        if (req.method === "PATCH") {
            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID góp ý không hợp lệ." });
            }

            const body = await parseJsonBody(req);
            const nextStatus = String(body.status || "resolved").trim();
            if (!VALID_STATUSES.has(nextStatus)) {
                return res.status(400).json({ error: "Trạng thái không hợp lệ (new hoặc resolved)." });
            }

            const upd = await db.query(
                `UPDATE feedback SET status = $1 WHERE id = $2
                 RETURNING id, user_id, username, display_name, category, rating, message, status, created_at`,
                [nextStatus, id]
            );
            if (upd.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy góp ý." });
            }

            return res.status(200).json({
                message: nextStatus === "resolved" ? "Đã đánh dấu đã xử lý" : "Đã mở lại góp ý",
                feedback: upd.rows[0]
            });
        }

        if (req.method === "DELETE") {
            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID góp ý không hợp lệ." });
            }

            const del = await db.query("DELETE FROM feedback WHERE id = $1 RETURNING id", [id]);
            if (del.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy góp ý để xóa." });
            }

            return res.status(200).json({ message: "Đã xóa góp ý" });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        console.error("[/api/feedback] Error:", err);
        return res.status(500).json({ error: "Lỗi máy chủ khi xử lý góp ý." });
    }
};
