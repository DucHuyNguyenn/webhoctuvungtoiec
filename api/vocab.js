const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");
const { applyCors } = require("./_cors");

const VALID_LEVELS = new Set(["500-600", "600-700", "700-800", "800-900"]);
const VALID_TOPICS = new Set([
    "office", "hr", "finance", "marketing", "contracts", "logistics",
    "travel", "dining", "tech", "manufacturing", "corporate", "grammar"
]);
const MAX_IMAGE_LENGTH = 500 * 1024; // ~500KB base64 hoặc URL

function normalizeTopic(rawTopic) {
    const slug = String(rawTopic || "").trim().toLowerCase();
    return VALID_TOPICS.has(slug) ? slug : "office";
}

function normalizeExamples(rawExamples, fallbackExample) {
    if (Array.isArray(rawExamples)) {
        const cleaned = rawExamples
            .map((item) => {
                if (!item) return null;
                if (typeof item === "string") {
                    const en = item.trim();
                    return en ? { en, vi: "" } : null;
                }
                const en = String(item.en || "").trim();
                const vi = String(item.vi || "").trim();
                return en ? { en, vi } : null;
            })
            .filter(Boolean)
            .slice(0, 10);
        if (cleaned.length > 0) return cleaned;
    }
    return fallbackExample ? [{ en: fallbackExample, vi: "" }] : [];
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
    res.setHeader("Cache-Control", "no-store");
    const isMutating = ["POST", "PUT", "PATCH", "DELETE"].includes(String(req.method || "").toUpperCase());
    const cors = applyCors(req, res, {
        methods: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        strict: isMutating
    });
    if (cors.handled) return;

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
            const topic = req.query && req.query.topic ? String(req.query.topic).trim().toLowerCase() : null;
            const conditions = [];
            const params = [];
            if (level && VALID_LEVELS.has(level)) {
                params.push(level);
                conditions.push(`level = $${params.length}`);
            }
            if (topic && VALID_TOPICS.has(topic)) {
                params.push(topic);
                conditions.push(`topic = $${params.length}`);
            }
            const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
            const result = await db.query(
                `SELECT id, word, pos, ipa, meaning, example, examples, level, topic, image_url, created_at
                 FROM vocab
                 ${whereClause}
                 ORDER BY id ASC`,
                params
            );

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

            // Nhập hàng loạt nhiều từ (chỉ dành cho Admin)
            if (Array.isArray(body.words)) {
                if (authUser.role !== "admin") {
                    return res.status(403).json({ error: "Chỉ tài khoản Admin mới có quyền nhập hàng loạt." });
                }
                const list = body.words.slice(0, 100);
                if (list.length === 0) {
                    return res.status(400).json({ error: "Danh sách từ nhập vào đang trống." });
                }

                const cleanItems = [];
                const seenInBatch = new Set();
                for (const item of list) {
                    const w = String(item.word || "").replace(/\s+/g, " ").trim();
                    const p = String(item.pos || "n").trim().slice(0, 30) || "n";
                    const ip = String(item.ipa || "").trim().slice(0, 120);
                    const m = String(item.meaning || "").trim();
                    const exRaw = String(item.example || "").trim();
                    const examples = normalizeExamples(item.examples, exRaw);
                    const ex = exRaw || (examples[0] ? examples[0].en : "");
                    const lv = VALID_LEVELS.has(String(item.level || "").trim())
                        ? String(item.level).trim()
                        : "500-600";
                    const tp = normalizeTopic(item.topic);
                    const key = w.toLowerCase();
                    if (w && m && w.length <= 120 && !seenInBatch.has(key)) {
                        seenInBatch.add(key);
                        cleanItems.push({ word: w, pos: p, ipa: ip, meaning: m, example: ex, examples, level: lv, topic: tp });
                    }
                }

                if (cleanItems.length === 0) {
                    return res.status(400).json({ error: "Không có dòng hợp lệ nào (cần ít nhất Từ tiếng Anh và Nghĩa)." });
                }

                const client = await db.connect();
                let insertedCount = 0;
                try {
                    await client.query("BEGIN");
                    for (const it of cleanItems) {
                        const dupCheck = await client.query(
                            "SELECT id FROM vocab WHERE LOWER(TRIM(word)) = LOWER($1) LIMIT 1",
                            [it.word]
                        );
                        if (dupCheck.rowCount > 0) continue;

                        const r = await client.query(
                            `INSERT INTO vocab (word, pos, ipa, meaning, example, examples, level, topic, image_url, created_by)
                             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, NULL, $9)
                             ON CONFLICT (LOWER(word), level) DO NOTHING
                             RETURNING id`,
                            [it.word, it.pos, it.ipa, it.meaning, it.example, JSON.stringify(it.examples), it.level, it.topic, authUser.id]
                        );
                        if (r.rowCount > 0) insertedCount++;
                    }
                    await client.query("COMMIT");
                } catch (txErr) {
                    await client.query("ROLLBACK");
                    throw txErr;
                } finally {
                    client.release();
                }

                return res.status(201).json({
                    message: `Đã nhập thành công ${insertedCount} từ mới (${cleanItems.length - insertedCount} từ trùng đã bỏ qua)!`,
                    insertedCount,
                    skippedCount: cleanItems.length - insertedCount
                });
            }

            const word = String(body.word || "").replace(/\s+/g, " ").trim();
            const pos = String(body.pos || "n").trim() || "n";
            const ipa = String(body.ipa || "").trim();
            const meaning = String(body.meaning || "").trim();
            const exampleRaw = String(body.example || "").trim();
            const examples = normalizeExamples(body.examples, exampleRaw);
            const example = exampleRaw || (examples[0] ? examples[0].en : "");
            const level = String(body.level || "500-600").trim();
            const topic = normalizeTopic(body.topic);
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

            // Chặn trùng từ trên toàn bộ kho (bất kể mốc điểm & hoa/thường)
            const dupRes = await db.query(
                "SELECT id, word, level, meaning FROM vocab WHERE LOWER(TRIM(word)) = LOWER($1) LIMIT 1",
                [word]
            );
            if (dupRes.rowCount > 0) {
                const dup = dupRes.rows[0];
                return res.status(409).json({
                    error: `Từ "${dup.word}" đã có sẵn trong kho (mốc ${dup.level}: ${dup.meaning}) — không thể thêm trùng!`
                });
            }

            const insertRes = await db.query(
                `INSERT INTO vocab (word, pos, ipa, meaning, example, examples, level, topic, image_url, created_by)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10)
                 RETURNING id, word, pos, ipa, meaning, example, examples, level, topic, image_url, created_by, created_at`,
                [word, pos, ipa, meaning, example, JSON.stringify(examples), level, topic, image_url, authUser.id]
            );

            return res.status(201).json({
                message: "Đã lưu từ mới vào PostgreSQL!",
                word: insertRes.rows[0]
            });
        }

        if (req.method === "PUT" || req.method === "PATCH") {
            const authUser = await getAuthUser(req, db);
            if (!authUser) {
                return res.status(401).json({ error: "Vui lòng đăng nhập." });
            }
            if (authUser.role !== "admin") {
                return res.status(403).json({ error: "Chỉ tài khoản Admin mới có quyền chỉnh sửa từ vựng." });
            }

            const id = Number(req.query && req.query.id);
            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({ error: "ID từ vựng không hợp lệ." });
            }

            const body = await parseJsonBody(req);
            const word = String(body.word || "").replace(/\s+/g, " ").trim();
            const pos = String(body.pos || "n").trim() || "n";
            const ipa = String(body.ipa || "").trim();
            const meaning = String(body.meaning || "").trim();
            const exampleRaw = String(body.example || "").trim();
            const examples = normalizeExamples(body.examples, exampleRaw);
            const example = exampleRaw || (examples[0] ? examples[0].en : "");
            const level = String(body.level || "500-600").trim();
            const topic = normalizeTopic(body.topic);
            const imageUrlRaw = body.image_url !== undefined ? body.image_url : body.imageUrl;
            const image_url = imageUrlRaw ? String(imageUrlRaw).trim() : null;

            if (!word || !meaning) {
                return res.status(400).json({ error: "Vui lòng nhập đầy đủ Từ tiếng Anh và Nghĩa tiếng Việt." });
            }
            if (word.length > 120 || pos.length > 30 || ipa.length > 120) {
                return res.status(400).json({ error: "Độ dài từ, loại từ hoặc phiên âm vượt quá giới hạn." });
            }
            if (!VALID_LEVELS.has(level)) {
                return res.status(400).json({ error: "Mốc điểm TOEIC không hợp lệ." });
            }
            if (!isValidImageUrl(image_url)) {
                return res.status(400).json({ error: "Đường dẫn ảnh không hợp lệ." });
            }

            const dupEdit = await db.query(
                "SELECT id, word, level FROM vocab WHERE LOWER(TRIM(word)) = LOWER($1) AND id <> $2 LIMIT 1",
                [word, id]
            );
            if (dupEdit.rowCount > 0) {
                const dup = dupEdit.rows[0];
                return res.status(409).json({
                    error: `Từ "${dup.word}" đã tồn tại ở mốc ${dup.level} — không thể đặt trùng!`
                });
            }

            const updRes = await db.query(
                `UPDATE vocab
                 SET word = $1, pos = $2, ipa = $3, meaning = $4, example = $5, examples = $6::jsonb, level = $7, topic = $8, image_url = $9
                 WHERE id = $10
                 RETURNING id, word, pos, ipa, meaning, example, examples, level, topic, image_url, created_by, created_at`,
                [word, pos, ipa, meaning, example, JSON.stringify(examples), level, normalizeTopic(body.topic), image_url, id]
            );
            if (updRes.rowCount === 0) {
                return res.status(404).json({ error: "Không tìm thấy từ vựng cần sửa." });
            }

            return res.status(200).json({
                message: `Đã cập nhật từ "${updRes.rows[0].word}"!`,
                word: updRes.rows[0]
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

            // Hỗ trợ xóa hàng loạt (?ids=1,2,3)
            const idsRaw = req.query && req.query.ids ? String(req.query.ids) : "";
            if (idsRaw) {
                const ids = [...new Set(idsRaw.split(",").map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 100);
                if (ids.length === 0) {
                    return res.status(400).json({ error: "Danh sách ID cần xóa không hợp lệ." });
                }
                const delMany = await db.query("DELETE FROM vocab WHERE id = ANY($1::int[]) RETURNING id", [ids]);
                return res.status(200).json({
                    message: `Đã xóa ${delMany.rowCount} từ vựng khỏi PostgreSQL`,
                    deletedCount: delMany.rowCount
                });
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
