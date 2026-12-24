// Audio pronunciation proxy (US / UK MP3) giúp phát âm hoạt động ổn định trên mọi điện thoại (iOS, Android, Zalo/FB WebView)
const { checkRateLimit } = require("./_ratelimit");

module.exports = async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");

    if (req.method === "OPTIONS") {
        return res.status(204).end();
    }
    if (req.method !== "GET") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    if (!checkRateLimit(req, res, {
        bucket: "tts",
        limit: 120,
        windowMs: 60 * 1000
    })) {
        return;
    }

    const rawText = String((req.query && req.query.text) || "").trim();
    if (!rawText) {
        return res.status(400).json({ error: "Thiếu tham số text" });
    }

    const text = rawText.slice(0, 200);
    const accent = String((req.query && req.query.accent) || "us").toLowerCase() === "uk" ? "uk" : "us";
    const tl = accent === "uk" ? "en-GB" : "en-US";

    const ttsUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;

    try {
        const upstream = await fetch(ttsUrl, {
            signal: AbortSignal.timeout(8000),
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "audio/mpeg,audio/*;q=0.9,*/*;q=0.8"
            }
        });

        const ct = upstream.headers.get("content-type") || "";
        if (!upstream.ok || !ct.startsWith("audio/")) {
            return res.status(502).json({ error: "Không tải được audio phát âm" });
        }

        const audioBuf = Buffer.from(await upstream.arrayBuffer());
        res.statusCode = 200;
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", String(audioBuf.length));
        res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800");
        return res.end(audioBuf);
    } catch (err) {
        console.error("[/api/tts] Error:", err.message);
        return res.status(502).json({ error: "Lỗi tải audio phát âm" });
    }
};
