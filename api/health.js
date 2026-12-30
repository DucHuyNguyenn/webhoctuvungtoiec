const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { applyCors } = require("./_cors");

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    const cors = applyCors(req, res, {
        methods: "GET, OPTIONS",
        strict: false
    });
    if (cors.handled) return;

    if (!getConnectionString()) {
        return res.status(200).json({
            status: "degraded",
            database: "not_configured",
            message: "DATABASE_URL chưa được thiết lập; frontend sẽ tự dùng vocab.json + localStorage."
        });
    }

    try {
        const db = await ensureDatabaseReady();
        const { rows } = await db.query("SELECT COUNT(*)::int AS total FROM vocab");
        return res.status(200).json({
            status: "ok",
            database: "postgresql",
            totalWords: rows[0].total
        });
    } catch (err) {
        return res.status(503).json({
            status: "error",
            database: "disconnected",
            error: err.message
        });
    }
};
