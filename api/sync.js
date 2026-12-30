const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");
const { applyCors } = require("./_cors");

const MAX_BODY_BYTES = 512 * 1024;
const MAX_PG_INT = 2147483647;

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
        study_plan: {},
        daily_missions: {},
        badges: {},
        streak_freeze: {},
        custom_decks: {},
        updated_at: null
    };
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    const cors = applyCors(req, res, {
        methods: "GET, POST, PUT, OPTIONS",
        strict: true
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
        const authUser = await getAuthUser(req, db);

        if (!authUser) {
            return res.status(401).json({
                error: "Vui lòng đăng nhập để đồng bộ dữ liệu học tập."
            });
        }

        if (req.method === "GET") {
            const result = await db.query(
                `SELECT progress, srs_schedule, wrong_words, starred_ids, skipped_ids, notes, daily_log,
                        study_plan, daily_missions, badges, streak_freeze, custom_decks, updated_at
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
                    study_plan: sanitizePlainObject(row.study_plan),
                    daily_missions: sanitizePlainObject(row.daily_missions),
                    badges: sanitizePlainObject(row.badges),
                    streak_freeze: sanitizePlainObject(row.streak_freeze),
                    custom_decks: sanitizePlainObject(row.custom_decks),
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
            const hasStudyPlan = body.study_plan !== undefined;
            const hasDailyMissions = body.daily_missions !== undefined;
            const hasBadges = body.badges !== undefined;
            const hasStreakFreeze = body.streak_freeze !== undefined;
            const hasCustomDecks = body.custom_decks !== undefined;
            const studyPlan = sanitizePlainObject(body.study_plan);
            const dailyMissions = sanitizePlainObject(body.daily_missions);
            const badges = sanitizePlainObject(body.badges);
            const streakFreeze = sanitizePlainObject(body.streak_freeze);
            const customDecks = sanitizePlainObject(body.custom_decks);

            const upsertRes = await db.query(
                `INSERT INTO user_learning_state (
                    user_id, progress, srs_schedule, wrong_words, starred_ids, skipped_ids, notes, daily_log,
                    study_plan, daily_missions, badges, streak_freeze, custom_decks, updated_at
                 )
                 VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5::int[], $6::int[], $7::jsonb, $8::jsonb,
                         $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, NOW())
                 ON CONFLICT (user_id) DO UPDATE SET
                    progress = EXCLUDED.progress,
                    srs_schedule = EXCLUDED.srs_schedule,
                    wrong_words = EXCLUDED.wrong_words,
                    starred_ids = EXCLUDED.starred_ids,
                    skipped_ids = EXCLUDED.skipped_ids,
                    notes = EXCLUDED.notes,
                    daily_log = EXCLUDED.daily_log,
                    study_plan = CASE WHEN $14::boolean THEN EXCLUDED.study_plan ELSE user_learning_state.study_plan END,
                    daily_missions = CASE WHEN $15::boolean THEN EXCLUDED.daily_missions ELSE user_learning_state.daily_missions END,
                    badges = CASE WHEN $16::boolean THEN EXCLUDED.badges ELSE user_learning_state.badges END,
                    streak_freeze = CASE WHEN $17::boolean THEN EXCLUDED.streak_freeze ELSE user_learning_state.streak_freeze END,
                    custom_decks = CASE WHEN $18::boolean THEN EXCLUDED.custom_decks ELSE user_learning_state.custom_decks END,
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
                    JSON.stringify(dailyLog),
                    JSON.stringify(studyPlan),
                    JSON.stringify(dailyMissions),
                    JSON.stringify(badges),
                    JSON.stringify(streakFreeze),
                    JSON.stringify(customDecks),
                    hasStudyPlan,
                    hasDailyMissions,
                    hasBadges,
                    hasStreakFreeze,
                    hasCustomDecks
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
