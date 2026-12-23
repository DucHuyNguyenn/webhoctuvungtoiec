const path = require("path");
const rootDir = path.join(__dirname, "..");
require("dotenv").config({ path: path.join(rootDir, ".env") });

const express = require("express");
const cors = require("cors");

const vocabHandler = require("../api/vocab");
const healthHandler = require("../api/health");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// API routes (dùng chung handler với Vercel Serverless Functions)
app.all("/api/vocab", (req, res) => vocabHandler(req, res));
app.get("/api/health", (req, res) => healthHandler(req, res));

// Chặn truy cập trực tiếp file server/backend/database/env qua static
app.use((req, res, next) => {
    if (/^\/(\.|api\/|database\/|server\/|node_modules\/|package(-lock)?\.json|vercel\.json)/i.test(req.path)) {
        return res.status(404).end();
    }
    next();
});

// Phục vụ file tĩnh frontend từ thư mục gốc
app.use(express.static(rootDir, {
    index: "index.html",
    extensions: ["html"]
}));

app.listen(PORT, () => {
    console.log(`🚀 TOEIC Master server đang chạy tại http://localhost:${PORT}`);
    if (process.env.DATABASE_URL) {
        console.log("🗄️  Đã nhận DATABASE_URL (PostgreSQL mode)");
    } else {
        console.log("⚠️  Chưa có DATABASE_URL trong .env — frontend sẽ dùng fallback data/vocab.json + localStorage");
    }
});
