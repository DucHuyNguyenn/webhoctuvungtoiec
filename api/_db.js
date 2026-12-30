const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");
const { hashPassword } = require("./_auth");

let pool = null;
let initPromise = null;

function getConnectionString() {
    const direct =
        process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.POSTGRES_PRISMA_URL ||
        process.env.POSTGRES_URL_NON_POOLING ||
        process.env.NEON_DATABASE_URL ||
        "";
    if (direct.trim()) return direct.trim();

    // Hỗ trợ biến môi trường có prefix tùy chỉnh từ Vercel Storage / Neon (vd: STORAGE_DATABASE_URL)
    const fallbackKey = Object.keys(process.env).find(
        (key) => /_(DATABASE_URL|POSTGRES_URL|POSTGRES_PRISMA_URL)$/i.test(key) && process.env[key]
    );
    return fallbackKey ? String(process.env[fallbackKey]).trim() : "";
}

function shouldUseSSL(connStr) {
    if (process.env.PGSSLMODE === "disable") return false;
    if (process.env.PGSSLMODE === "require") return { rejectUnauthorized: false };
    if (/localhost|127\.0\.0\.1/i.test(connStr)) return false;
    if (/sslmode=(require|verify-full|verify-ca)|neon\.tech|supabase\.(co|com)|vercel-storage\.com|render\.com/i.test(connStr)) {
        return { rejectUnauthorized: false };
    }
    return false;
}

function getPool() {
    const connStr = getConnectionString();
    if (!connStr) {
        return null;
    }
    if (!pool) {
        pool = new Pool({
            connectionString: connStr,
            ssl: shouldUseSSL(connStr),
            max: 5,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 8000
        });
        pool.on("error", (err) => {
            console.error("[pg pool] Idle client error:", err.message);
        });
    }
    return pool;
}

async function ensureDatabaseReady() {
    const db = getPool();
    if (!db) {
        throw new Error("DATABASE_URL chưa được cấu hình");
    }

    if (!initPromise) {
        initPromise = (async () => {
            // Fast-path: bỏ qua chạy DDL mỗi lần cold start nếu cả 7 bảng đã tồn tại
            const check = await db.query(`
                SELECT
                    to_regclass('public.vocab') AS v,
                    to_regclass('public.users') AS u,
                    to_regclass('public.study_sessions') AS s,
                    to_regclass('public.user_presence') AS p,
                    to_regclass('public.feedback') AS f,
                    to_regclass('public.user_learning_state') AS uls,
                    to_regclass('public.app_meta') AS meta
            `);
            const c = check.rows[0] || {};
            const allTablesExist = Boolean(c.v && c.u && c.s && c.p && c.f && c.uls && c.meta);

            if (!allTablesExist) {
                const schemaPath = path.join(__dirname, "..", "database", "schema.sql");
                const schemaSql = fs.readFileSync(schemaPath, "utf8");
                await db.query(schemaSql);
            } else {
                const colCheck = await db.query(`
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_name = 'vocab' AND column_name IN ('examples', 'topic')
                `);
                if (colCheck.rowCount < 2) {
                    await db.query(`
                        ALTER TABLE vocab ADD COLUMN IF NOT EXISTS examples JSONB NOT NULL DEFAULT '[]'::jsonb;
                        ALTER TABLE vocab ADD COLUMN IF NOT EXISTS topic VARCHAR(32) NOT NULL DEFAULT 'office';
                        CREATE INDEX IF NOT EXISTS vocab_topic_idx ON vocab (topic);
                    `);
                }

                const ulsColCheck = await db.query(`
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_name = 'user_learning_state'
                      AND column_name IN ('study_plan', 'daily_missions', 'badges', 'streak_freeze', 'custom_decks')
                `);
                if (ulsColCheck.rowCount < 5) {
                    await db.query(`
                        ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS study_plan JSONB NOT NULL DEFAULT '{}'::jsonb;
                        ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS daily_missions JSONB NOT NULL DEFAULT '{}'::jsonb;
                        ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS badges JSONB NOT NULL DEFAULT '{}'::jsonb;
                        ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS streak_freeze JSONB NOT NULL DEFAULT '{}'::jsonb;
                        ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS custom_decks JSONB NOT NULL DEFAULT '{}'::jsonb;
                    `);
                }

                const userXpCheck = await db.query(`
                    SELECT column_name
                    FROM information_schema.columns
                    WHERE table_name = 'users' AND column_name IN ('xp', 'daily_xp', 'daily_xp_date', 'last_xp_at')
                `);
                if (userXpCheck.rowCount < 4) {
                    await db.query(`
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INTEGER NOT NULL DEFAULT 0;
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS streak INTEGER NOT NULL DEFAULT 0;
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS words_mastered INTEGER NOT NULL DEFAULT 0;
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_xp INTEGER NOT NULL DEFAULT 0;
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_xp_date DATE DEFAULT NULL;
                        ALTER TABLE users ADD COLUMN IF NOT EXISTS last_xp_at TIMESTAMPTZ DEFAULT NULL;
                        CREATE INDEX IF NOT EXISTS users_xp_idx ON users (xp DESC);
                    `);
                }
            }

            const counts = await db.query(`
                SELECT
                    (SELECT COUNT(*)::int FROM vocab) AS vocab_count,
                    (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admin_count,
                    (SELECT value FROM app_meta WHERE key = 'vocab_seed_count' LIMIT 1) AS vocab_seed_count,
                    (SELECT value FROM app_meta WHERE key = 'topic_backfill_v1' LIMIT 1) AS topic_backfill_v1
            `);
            const vocabCount = counts.rows[0].vocab_count || 0;
            const bundledCount = getBundledVocabCount();
            const recordedSeedCount = Number(counts.rows[0].vocab_seed_count || 0);

            if (vocabCount === 0 || (bundledCount > 0 && recordedSeedCount !== bundledCount)) {
                await seedFromVocabJson(db);
                if (bundledCount > 0) {
                    await db.query(
                        `INSERT INTO app_meta (key, value, updated_at)
                         VALUES ('vocab_seed_count', $1, NOW())
                         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
                        [String(bundledCount)]
                    );
                }
            }
            if (counts.rows[0].topic_backfill_v1 !== "1") {
                await backfillTopicsFromVocabJson(db);
                await db.query(
                    `INSERT INTO app_meta (key, value, updated_at)
                     VALUES ('topic_backfill_v1', '1', NOW())
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`
                );
            }
            const missingRes = await db.query(`
                SELECT COUNT(*)::int AS missing
                FROM vocab
                WHERE jsonb_array_length(COALESCE(examples, '[]'::jsonb)) = 0
            `);
            if ((missingRes.rows[0]?.missing || 0) > 0) {
                await backfillExamplesFromVocabJson(db);
            }
            if (counts.rows[0].admin_count === 0) {
                await ensureDefaultAdmin(db);
            }
        })().catch((err) => {
            initPromise = null;
            throw err;
        });
    }

    await initPromise;
    return db;
}

function getBundledVocabCount() {
    const vocabPath = path.join(__dirname, "..", "data", "vocab.json");
    if (!fs.existsSync(vocabPath)) return 0;
    try {
        const items = JSON.parse(fs.readFileSync(vocabPath, "utf8"));
        return Array.isArray(items) ? items.length : 0;
    } catch {
        return 0;
    }
}

async function ensureDefaultAdmin(db) {
    const adminUsername = (process.env.ADMIN_USERNAME || "").trim();
    const adminPassword = (process.env.ADMIN_PASSWORD || "").trim();

    if (!adminUsername || !adminPassword) {
        console.warn(
            "[auth] Chưa có tài khoản Admin và chưa thiết lập ADMIN_USERNAME / ADMIN_PASSWORD trong biến môi trường — bỏ qua tự tạo Admin mặc định."
        );
        return;
    }

    const existing = await db.query(
        "SELECT id, role FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
        [adminUsername]
    );
    if (existing.rows.length > 0) {
        if (existing.rows[0].role !== "admin") {
            await db.query("UPDATE users SET role = 'admin' WHERE id = $1", [existing.rows[0].id]);
        }
        return;
    }

    await db.query(
        `INSERT INTO users (username, display_name, email, password_hash, role)
         VALUES ($1, $2, NULL, $3, 'admin')
         ON CONFLICT (LOWER(username)) DO UPDATE SET role = 'admin'`,
        [adminUsername, "Admin", hashPassword(adminPassword)]
    );
}

async function seedFromVocabJson(db) {
    const vocabPath = path.join(__dirname, "..", "data", "vocab.json");
    if (!fs.existsSync(vocabPath)) return 0;

    const raw = fs.readFileSync(vocabPath, "utf8");
    const items = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return 0;

    const existingRes = await db.query("SELECT LOWER(word) AS w FROM vocab");
    const existingSet = new Set(existingRes.rows.map((r) => String(r.w || "").trim().toLowerCase()));
    const missingItems = items.filter((item) => {
        const key = String(item && item.word ? item.word : "").trim().toLowerCase();
        if (!key || existingSet.has(key)) return false;
        existingSet.add(key);
        return true;
    });
    if (missingItems.length === 0) return 0;

    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const chunkSize = 200;
        for (let i = 0; i < missingItems.length; i += chunkSize) {
            const chunk = missingItems.slice(i, i + chunkSize);
            const values = [];
            const placeholders = chunk.map((item, idx) => {
                const base = idx * 9;
                values.push(
                    item.word,
                    item.pos || "n",
                    item.ipa || "",
                    item.meaning,
                    item.example || "",
                    JSON.stringify(item.examples || []),
                    item.level,
                    item.topic || "office",
                    item.image_url || item.imageUrl || null
                );
                return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}::jsonb, $${base + 7}, $${base + 8}, $${base + 9})`;
            });

            await client.query(
                `INSERT INTO vocab (word, pos, ipa, meaning, example, examples, level, topic, image_url)
                 VALUES ${placeholders.join(", ")}
                 ON CONFLICT (LOWER(word), level) DO NOTHING`,
                values
            );
        }
        await client.query("COMMIT");
        return missingItems.length;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

async function backfillExamplesFromVocabJson(db) {
    const vocabPath = path.join(__dirname, "..", "data", "vocab.json");
    if (!fs.existsSync(vocabPath)) return 0;

    const raw = fs.readFileSync(vocabPath, "utf8");
    const items = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return 0;

    const itemsWithExamples = items.filter(
        (item) =>
            item &&
            item.word &&
            item.level &&
            Array.isArray(item.examples) &&
            item.examples.length > 0
    );
    if (itemsWithExamples.length === 0) return 0;

    const client = await db.connect();
    let updatedTotal = 0;
    try {
        await client.query("BEGIN");
        const chunkSize = 200;
        for (let i = 0; i < itemsWithExamples.length; i += chunkSize) {
            const chunk = itemsWithExamples.slice(i, i + chunkSize);
            const values = [];
            const placeholders = chunk.map((item, idx) => {
                const base = idx * 3;
                values.push(
                    String(item.word),
                    String(item.level),
                    JSON.stringify(item.examples)
                );
                return `($${base + 1}::text, $${base + 2}::text, $${base + 3}::jsonb)`;
            });

            const res = await client.query(
                `UPDATE vocab
                 SET examples = v.examples
                 FROM (VALUES ${placeholders.join(", ")}) AS v(word, level, examples)
                 WHERE LOWER(vocab.word) = LOWER(v.word)
                   AND vocab.level = v.level
                   AND jsonb_array_length(COALESCE(vocab.examples, '[]'::jsonb)) = 0`,
                values
            );
            updatedTotal += res.rowCount || 0;
        }
        await client.query("COMMIT");
        return updatedTotal;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

async function backfillTopicsFromVocabJson(db) {
    const vocabPath = path.join(__dirname, "..", "data", "vocab.json");
    if (!fs.existsSync(vocabPath)) return 0;

    const raw = fs.readFileSync(vocabPath, "utf8");
    const items = JSON.parse(raw);
    if (!Array.isArray(items) || items.length === 0) return 0;

    const validItems = items.filter((item) => item && item.word && item.topic);
    if (validItems.length === 0) return 0;

    const client = await db.connect();
    let updatedTotal = 0;
    try {
        await client.query("BEGIN");
        const chunkSize = 250;
        for (let i = 0; i < validItems.length; i += chunkSize) {
            const chunk = validItems.slice(i, i + chunkSize);
            const values = [];
            const placeholders = chunk.map((item, idx) => {
                const base = idx * 2;
                values.push(String(item.word), String(item.topic));
                return `($${base + 1}::text, $${base + 2}::text)`;
            });

            const res = await client.query(
                `UPDATE vocab
                 SET topic = v.topic
                 FROM (VALUES ${placeholders.join(", ")}) AS v(word, topic)
                 WHERE LOWER(vocab.word) = LOWER(v.word)
                   AND vocab.topic IS DISTINCT FROM v.topic`,
                values
            );
            updatedTotal += res.rowCount || 0;
        }
        await client.query("COMMIT");
        return updatedTotal;
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

module.exports = {
    getPool,
    getConnectionString,
    ensureDatabaseReady,
    seedFromVocabJson,
    backfillExamplesFromVocabJson,
    backfillTopicsFromVocabJson
};
