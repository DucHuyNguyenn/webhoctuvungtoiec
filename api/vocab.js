const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");

const VALID_LEVELS = new Set(["500-600", "600-700", "700-800", "800-900"]);
const MAX_IMAGE_LENGTH = 500 * 1024; // ~500KB base64 hoặc URL

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

function isValidImageUrl(url) {
    if (!url) return true;
    if (typeof url !== "string") return false;
    const trimmed = url.trim();
    if (trimmed.length === 0) return true;
    if (trimmed.length > MAX_IMAGE_LENGTH) return false;
    return (
        /^https?:\/\/.+/i.test(trimmed) ||
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    );
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === "object") return req.body;
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 1024 * 1024) {
                reject(new Error("Payload quá lớn (tối đa 1MB)"));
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

        if (req.method === "GET") {
            const level = req.query && req.query.level ? String(req.query.level) : null;
            let result;
            if (level && VALID_LEVELS.has(level)) {
                result = await db.query(
                    `SELECT id, word, pos, ipa, meaning, example, level, image_url, created_at
                     FROM vocab
                     WHERE level = $1
                     ORDER BY id ASC`,
                    [level]
                );
            } else {
                result = await db.query(
                    `SELECT id, word, pos, ipa, meaning, example, level, image_url, created_at
                     FROM vocab
                     ORDER BY id ASC`
                );
            }

            return res.status(200).json({
                source: "postgresql",
                count: result.rows.length,
                words: result.rows
            });
        }

        if (req.method === "POST") {
            const authUser = await getAuthUser(req, db);
            if (!authUser) {
                return res.status(401).json({
                    error: "Vui lòng đăng nhập để thêm từ mới vào cơ sở dữ liệu."
                });
            }

            const body = await parseJsonBody(req);
            const word = String(body.word || "").trim();
            const pos = String(body.pos || "n").trim() || "n";
            const ipa = String(body.ipa || "").trim();
            const meaning = String(body.meaning || "").trim();
            const example = String(body.example || "").trim();
            const level = String(body.level || "500-600").trim();
            const imageUrlRaw = body.image_url !== undefined ? body.image_url : body.imageUrl;
            const image_url = imageUrlRaw ? String(imageUrlRaw).trim() : null;

            if (!word || !meaning) {
                return res.status(400).json({
                    error: "Vui lòng nhập đầy đủ Từ tiếng Anh và Nghĩa tiếng Việt."
                });
            }

            if (word.length > 120 || pos.length > 30 || ipa.length > 120) {
                return res.status(400).json({ error: "Độ dài từ, loại từ hoặc phiên âm vượt quá giới hạn cho phép." });
            }

            if (!VALID_LEVELS.has(level)) {
                return res.status(400).json({
                    error: "Mốc điểm TOEIC không hợp lệ (chọn 500-600, 600-700, 700-800 hoặc 800-900)."
                });
            }

            if (!isValidImageUrl(image_url)) {
                return res.status(400).json({
                    error: "Đường dẫn ảnh không hợp lệ (hỗ trợ link http/https hoặc ảnh tải lên dưới 500KB)."
                });
            }

            const insertRes = await db.query(
                `INSERT INTO vocab (word, pos, ipa, meaning, example, level, image_url, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING id, word, pos, ipa, meaning, example, level, image_url, created_by, created_at`,
                [word, pos, ipa, meaning, example, level, image_url, authUser.id]
            );

            return res.status(201).json({
                message: "Đã lưu từ mới vào PostgreSQL!",
                word: insertRes.rows[0]
            });
        }

        if (req.method === "DELETE") {
            const authUser = await getAuthUser(req, db);
            if (!authUser) {
                return res.status(401).json({ error: "Vui lòng đăng nhập." });
            }
            if (authUser.role !== "admin") {
                return res.status(403).json({ error: "Chỉ tài khoản Admin mới có quyền xóa từ vựng." });
            }

            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID từ vựng không hợp lệ." });
            }

            const delRes = await db.query("DELETE FROM vocab WHERE id = $1 RETURNING id, word", [id]);
            if (delRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy từ vựng để xóa." });
            }

            return res.status(200).json({
                message: "Đã xóa từ khỏi PostgreSQL",
                deleted: delRes.rows[0]
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        if (err && err.code === "23505") {
            return res.status(409).json({
                error: "Từ này đã tồn tại trong mốc điểm này rồi!"
            });
        }
        console.error("[/api/vocab] Error:", err);
        return res.status(500).json({
            error: "Lỗi kết nối cơ sở dữ liệu PostgreSQL"
        });
    }
};
