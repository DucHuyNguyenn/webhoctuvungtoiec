const { ensureDatabaseReady, getConnectionString } = require("./_db");
const { getAuthUser } = require("./_auth");

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === "object") return req.body;
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 32 * 1024) reject(new Error("Payload quá lớn"));
        });
        req.on("end", () => {
            if (!data) return resolve({});
            try {
                resolve(JSON.parse(data));
            } catch {
                resolve({});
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

    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    if (!getConnectionString()) {
        return res.status(200).json({ ok: false, onlineCount: 0 });
    }

    try {
        const db = await ensureDatabaseReady();
        const body = await parseJsonBody(req);
        const sessionKey = String(body.session_key || "").trim().slice(0, 120);

        if (!sessionKey) {
            return res.status(400).json({ error: "Thiếu session_key" });
        }

        if (body.offline === true) {
            await db.query("DELETE FROM user_presence WHERE session_key = $1", [sessionKey]);
            return res.status(200).json({ ok: true });
        }

        const user = await getAuthUser(req, db);
        const currentView = String(body.current_view || "study").trim().slice(0, 40);
        const currentBand = String(body.current_band || "500-600").trim().slice(0, 20);

        const userId = user ? user.id : null;
        const username = user ? user.username : `Khách-${sessionKey.slice(-4).toUpperCase()}`;
        const displayName = user ? user.display_name : "Khách vãng lai";
        const role = user ? user.role : "guest";

        await db.query(
            `INSERT INTO user_presence (session_key, user_id, username, display_name, role, current_view, current_band, last_seen_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
             ON CONFLICT (session_key) DO UPDATE SET
                user_id = EXCLUDED.user_id,
                username = EXCLUDED.username,
                display_name = EXCLUDED.display_name,
                role = EXCLUDED.role,
                current_view = EXCLUDED.current_view,
                current_band = EXCLUDED.current_band,
                last_seen_at = NOW()`,
            [sessionKey, userId, username, displayName, role, currentView, currentBand]
        );

        // Dọn các bản ghi cũ hơn 3 phút
        await db.query("DELETE FROM user_presence WHERE last_seen_at < NOW() - INTERVAL '3 minutes'");

        const { rows } = await db.query(
            "SELECT COUNT(*)::int AS online_count FROM user_presence WHERE last_seen_at >= NOW() - INTERVAL '35 seconds'"
        );

        return res.status(200).json({
            ok: true,
            onlineCount: rows[0].online_count
        });
    } catch (err) {
        console.error("[/api/presence] Error:", err);
        return res.status(500).json({ ok: false });
    }
};
