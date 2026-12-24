const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");

const MAX_BODY_BYTES = 512 * 1024;
const MAX_PG_INT = 2147483647;

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

function createHttpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

async function parseJsonBody(req) {
    if (req.body !== undefined) {
        if (typeof req.body === "string") {
            if (Buffer.byteLength(req.body, "utf8") > MAX_BODY_BYTES) {
                throw createHttpError(413, "Payload vượt quá giới hạn 512KB.");
            }
            if (!req.body.trim()) return {};
            try {
                return JSON.parse(req.body);
            } catch {
                throw createHttpError(400, "Dữ liệu JSON không hợp lệ.");
            }
        }
        if (req.body && typeof req.body === "object") {
            const serialized = JSON.stringify(req.body);
            if (Buffer.byteLength(serialized, "utf8") > MAX_BODY_BYTES) {
                throw createHttpError(413, "Payload vượt quá giới hạn 512KB.");
            }
            return req.body;
        }
        throw createHttpError(400, "Dữ liệu JSON không hợp lệ.");
    }

    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalBytes = 0;
        let settled = false;

        req.on("data", (chunk) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > MAX_BODY_BYTES) {
                settled = true;
                reject(createHttpError(413, "Payload vượt quá giới hạn 512KB."));
                return;
            }
            chunks.push(buf);
        });

        req.on("end", () => {
            if (settled) return;
            const raw = Buffer.concat(chunks).toString("utf8").trim();
            if (!raw) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch {
                reject(createHttpError(400, "Dữ liệu JSON không hợp lệ."));
            }
        });

        req.on("error", (err) => {
            if (settled) return;
            settled = true;
            reject(err);
        });
    });
}

function sanitizePlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {};
    }
    return value;
}

function sanitizePositiveIntArray(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const out = [];
    for (const item of value) {
        const num = Number(item);
        if (Number.isInteger(num) && num > 0 && num <= MAX_PG_INT && !seen.has(num)) {
            seen.add(num);
            out.push(num);
        }
    }
    return out;
}

function emptyLearningState() {
    return {
        progress: {},
        srs_schedule: {},
        wrong_words: {},
        starred_ids: [],
        skipped_ids: [],
        notes: {},
        daily_log: {},
        updated_at: null
    };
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
                error: "Vui lòng đăng nhập để đồng bộ dữ liệu học tập."
            });
        }

        if (req.method === "GET") {
            const result = await db.query(
                `SELECT progress, srs_schedule, wrong_words, starred_ids, skipped_ids, notes, daily_log, updated_at
                 FROM user_learning_state
                 WHERE user_id = $1
                 LIMIT 1`,
                [authUser.id]
            );

            if (result.rowCount === 0) {
                return res.status(200).json({
                    synced: true,
                    state: emptyLearningState()
                });
            }

            const row = result.rows[0];
            return res.status(200).json({
                synced: true,
                state: {
                    progress: sanitizePlainObject(row.progress),
                    srs_schedule: sanitizePlainObject(row.srs_schedule),
                    wrong_words: sanitizePlainObject(row.wrong_words),
                    starred_ids: sanitizePositiveIntArray(row.starred_ids),
                    skipped_ids: sanitizePositiveIntArray(row.skipped_ids),
                    notes: sanitizePlainObject(row.notes),
                    daily_log: sanitizePlainObject(row.daily_log),
                    updated_at: row.updated_at || null
                }
            });
        }

        if (req.method === "PUT" || req.method === "POST") {
            const body = await parseJsonBody(req);
            if (!body || typeof body !== "object" || Array.isArray(body)) {
                return res.status(400).json({ error: "Dữ liệu đồng bộ phải là một JSON object." });
            }

            const progress = sanitizePlainObject(body.progress);
            const srsSchedule = sanitizePlainObject(body.srs_schedule);
            const wrongWords = sanitizePlainObject(body.wrong_words);
            const starredIds = sanitizePositiveIntArray(body.starred_ids);
            const skippedIds = sanitizePositiveIntArray(body.skipped_ids);
            const notes = sanitizePlainObject(body.notes);
            const dailyLog = sanitizePlainObject(body.daily_log);

            const upsertRes = await db.query(
                `INSERT INTO user_learning_state (
                    user_id, progress, srs_schedule, wrong_words, starred_ids, skipped_ids, notes, daily_log, updated_at
                 )
                 VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::int[], $6::int[], $7::jsonb, $8::jsonb, NOW())
                 ON CONFLICT (user_id) DO UPDATE SET
                    progress = EXCLUDED.progress,
                    srs_schedule = EXCLUDED.srs_schedule,
                    wrong_words = EXCLUDED.wrong_words,
                    starred_ids = EXCLUDED.starred_ids,
                    skipped_ids = EXCLUDED.skipped_ids,
                    notes = EXCLUDED.notes,
                    daily_log = EXCLUDED.daily_log,
                    updated_at = NOW()
                 RETURNING updated_at`,
                [
                    authUser.id,
                    JSON.stringify(progress),
                    JSON.stringify(srsSchedule),
                    JSON.stringify(wrongWords),
                    starredIds,
                    skippedIds,
                    JSON.stringify(notes),
                    JSON.stringify(dailyLog)
                ]
            );

            return res.status(200).json({
                synced: true,
                updated_at: upsertRes.rows[0].updated_at
            });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        if (err && err.status) {
            return res.status(err.status).json({ error: err.message });
        }
        console.error("[/api/sync] Error:", err);
        return res.status(500).json({
            error: "Lỗi cơ sở dữ liệu khi đồng bộ trạng thái học tập"
        });
    }
};
