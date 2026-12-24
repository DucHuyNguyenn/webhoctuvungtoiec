const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const rootDir = path.join(__dirname, "..");
require("dotenv").config({ path: path.join(rootDir, ".env") });

const vocabHandler = require("../api/vocab");
const healthHandler = require("../api/health");
const sessionsHandler = require("../api/sessions");
const authHandler = require("../api/auth");
const presenceHandler = require("../api/presence");
const adminHandler = require("../api/admin");
const feedbackHandler = require("../api/feedback");
const ttsHandler = require("../api/tts");
const leaderboardHandler = require("../api/leaderboard");
const syncHandler = require("../api/sync");

const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon"
};

function enhanceResponse(res) {
    res.status = (code) => {
        res.statusCode = code;
        return res;
    };
    res.json = (data) => {
        if (!res.getHeader("Content-Type")) {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
        }
        res.end(JSON.stringify(data));
    };
    return res;
}

const server = http.createServer(async (req, res) => {
    enhanceResponse(res);

    let parsedUrl;
    let pathname;
    try {
        parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
        pathname = decodeURIComponent(parsedUrl.pathname);
    } catch {
        res.statusCode = 400;
        return res.end("Bad Request");
    }
    req.query = Object.fromEntries(parsedUrl.searchParams.entries());

    // API routes (dùng chung handler với Vercel Serverless Functions)
    if (pathname === "/api/vocab") {
        return vocabHandler(req, res);
    }
    if (pathname === "/api/sessions") {
        return sessionsHandler(req, res);
    }
    if (pathname === "/api/auth") {
        return authHandler(req, res);
    }
    if (pathname === "/api/presence") {
        return presenceHandler(req, res);
    }
    if (pathname === "/api/admin") {
        return adminHandler(req, res);
    }
    if (pathname === "/api/feedback") {
        return feedbackHandler(req, res);
    }
    if (pathname === "/api/tts") {
        return ttsHandler(req, res);
    }
    if (pathname === "/api/leaderboard") {
        return leaderboardHandler(req, res);
    }
    if (pathname === "/api/sync") {
        return syncHandler(req, res);
    }
    if (pathname === "/api/health") {
        return healthHandler(req, res);
    }

    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const safePath = path.normalize(relPath).replace(/\\/g, "/");
    if (safePath.startsWith("..") || path.isAbsolute(safePath)) {
        res.statusCode = 403;
        return res.end("Forbidden");
    }

    // Chặn truy cập trực tiếp file backend/database/env sau khi đã normalize đường dẫn
    if (/^(\.|api\/|database\/|server\/|node_modules\/|package(-lock)?\.json|vercel\.json)/i.test(safePath)) {
        res.statusCode = 404;
        return res.end("Not Found");
    }

    const filePath = path.join(rootDir, safePath);
    fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
            res.statusCode = 404;
            return res.end("Not Found");
        }

        const ext = path.extname(filePath).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
        fs.createReadStream(filePath).pipe(res);
    });
});

server.listen(PORT, () => {
    console.log(`🚀 TOEIC Master server đang chạy tại http://localhost:${PORT}`);
    if (process.env.DATABASE_URL) {
        console.log("🗄️  Đã nhận DATABASE_URL (PostgreSQL mode)");
    } else {
        console.log("⚠️  Chưa có DATABASE_URL trong .env — frontend sẽ dùng fallback data/vocab.json + localStorage");
    }
});
