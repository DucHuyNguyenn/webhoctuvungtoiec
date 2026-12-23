const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { Client } = require("pg");
const { ensureDatabaseReady, seedFromVocabJson, getConnectionString } = require("../api/_db");

async function ensureDatabaseExists(connStr) {
    const url = new URL(connStr);
    const targetDb = url.pathname.replace(/^\//, "");
    if (!targetDb || !/localhost|127\.0\.0\.1/i.test(url.hostname)) {
        return;
    }

    const adminUrl = new URL(connStr);
    adminUrl.pathname = "/postgres";

    const client = new Client({ connectionString: adminUrl.toString() });
    try {
        await client.connect();
        const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [targetDb]);
        if (exists.rowCount === 0) {
            const safeName = targetDb.replace(/[^a-zA-Z0-9_]/g, "");
            await client.query(`CREATE DATABASE "${safeName}"`);
            console.log(`✅ Đã tạo database "${safeName}"`);
        } else {
            console.log(`ℹ️ Database "${targetDb}" đã tồn tại`);
        }
    } finally {
        await client.end().catch(() => {});
    }
}

async function main() {
    const connStr = getConnectionString();
    if (!connStr) {
        console.error("❌ Chưa cấu hình DATABASE_URL. Hãy copy .env.example thành .env và điền mật khẩu PostgreSQL.");
        process.exit(1);
    }

    try {
        await ensureDatabaseExists(connStr);
        const db = await ensureDatabaseReady();
        const inserted = await seedFromVocabJson(db);
        const { rows } = await db.query("SELECT COUNT(*)::int AS total FROM vocab");
        console.log(`✅ Khởi tạo bảng & đồng bộ dữ liệu xong! Tổng số từ trong PostgreSQL: ${rows[0].total} (từ nguồn ${inserted} từ).`);
        process.exit(0);
    } catch (err) {
        console.error("❌ Lỗi khởi tạo PostgreSQL:", err.message);
        process.exit(1);
    }
}

main();
