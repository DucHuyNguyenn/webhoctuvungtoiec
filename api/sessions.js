const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");

const VALID_LEVELS = new Set(["500-600", "600-700", "700-800", "800-900"]);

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
            if (data.length > 256 * 1024) {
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
        const authUser = await getAuthUser(req, db);

        if (!authUser) {
            return res.status(401).json({
                error: "Vui lòng đăng nhập để đồng bộ lịch sử phiên học với PostgreSQL."
            });
        }

        if (req.method === "GET") {
            const band = req.query && req.query.band ? String(req.query.band) : null;
            const result = band && VALID_LEVELS.has(band)
                ? await db.query(
                    `SELECT id, user_id, title, band, word_ids, word_count, best_score, created_at
                     FROM study_sessions
                     WHERE user_id = $1 AND band = $2
                     ORDER BY created_at DESC, id DESC`,
                    [authUser.id, band]
                )
                : await db.query(
                    `SELECT id, user_id, title, band, word_ids, word_count, best_score, created_at
                     FROM study_sessions
                     WHERE user_id = $1
                     ORDER BY created_at DESC, id DESC`,
                    [authUser.id]
                );

            return res.status(200).json({
                source: "postgresql",
                count: result.rows.length,
                sessions: result.rows
            });
        }

        if (req.method === "POST") {
            const body = await parseJsonBody(req);
            const band = String(body.band || "").trim();
            const rawIds = Array.isArray(body.word_ids) ? body.word_ids : [];
            const wordIds = [...new Set(rawIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];

            if (!VALID_LEVELS.has(band)) {
                return res.status(400).json({ error: "Mốc điểm TOEIC không hợp lệ." });
            }
            if (wordIds.length === 0 || wordIds.length > 200) {
                return res.status(400).json({ error: "Danh sách từ của phiên không hợp lệ." });
            }

            let title = String(body.title || "").trim().slice(0, 160);
            if (!title) {
                const countRes = await db.query(
                    "SELECT COUNT(*)::int AS cnt FROM study_sessions WHERE user_id = $1 AND band = $2",
                    [authUser.id, band]
                );
                const nextNum = (countRes.rows[0].cnt || 0) + 1;
                title = `Phiên #${nextNum} · ${band}`;
            }

            const bestScore =
                body.best_score !== undefined && body.best_score !== null && Number.isInteger(Number(body.best_score))
                    ? Number(body.best_score)
                    : null;

            const insertRes = await db.query(
                `INSERT INTO study_sessions (user_id, title, band, word_ids, word_count, best_score)
                 VALUES ($1, $2, $3, $4::int[], $5, $6)
                 RETURNING id, user_id, title, band, word_ids, word_count, best_score, created_at`,
                [authUser.id, title, band, wordIds, wordIds.length, bestScore]
            );

            return res.status(201).json({
                message: "Đã lưu phiên học vào PostgreSQL",
                session: insertRes.rows[0]
            });
        }

        if (req.method === "PATCH") {
            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID phiên học không hợp lệ." });
            }

            const body = await parseJsonBody(req);
            const updates = [];
            const values = [];

            if (body.title !== undefined) {
                const title = String(body.title).trim().slice(0, 160);
                if (title) {
                    values.push(title);
                    updates.push(`title = $${values.length}`);
                }
            }

            if (body.best_score !== undefined && body.best_score !== null) {
                const score = Number(body.best_score);
                if (Number.isInteger(score) && score >= 0) {
                    values.push(score);
                    updates.push(`best_score = GREATEST(COALESCE(best_score, 0), $${values.length})`);
                }
            }

            if (updates.length === 0) {
                return res.status(400).json({ error: "Không có dữ liệu cần cập nhật." });
            }

            values.push(id, authUser.id);
            const updateRes = await db.query(
                `UPDATE study_sessions
                 SET ${updates.join(", ")}
                 WHERE id = $${values.length - 1} AND user_id = $${values.length}
                 RETURNING id, user_id, title, band, word_ids, word_count, best_score, created_at`,
                values
            );

            if (updateRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy phiên học." });
            }

            return res.status(200).json({
                session: updateRes.rows[0]
            });
        }

        if (req.method === "DELETE") {
            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID phiên học không hợp lệ." });
            }

            const delRes = await db.query(
                "DELETE FROM study_sessions WHERE id = $1 AND user_id = $2 RETURNING id, title",
                [id, authUser.id]
            );
            if (delRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy phiên học để xóa." });
            }

            return res.status(200).json({
                message: "Đã xóa phiên học khỏi lịch sử",
                deleted: delRes.rows[0]
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        console.error("[/api/sessions] Error:", err);
        return res.status(500).json({
            error: "Lỗi cơ sở dữ liệu khi xử lý lịch sử phiên học"
        });
    }
};
