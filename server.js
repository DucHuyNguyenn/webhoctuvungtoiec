require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");

const vocabHandler = require("./api/vocab");
const healthHandler = require("./api/health");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// API routes (dùng chung handler với Vercel Serverless Functions)
app.all("/api/vocab", (req, res) => vocabHandler(req, res));
app.get("/api/health", (req, res) => healthHandler(req, res));

// Chặn truy cập trực tiếp file server/backend/env qua static
app.use((req, res, next) => {
    if (/^\/(\.|api\/|db\/|node_modules\/|server\.js|package(-lock)?\.json|vercel\.json)/i.test(req.path)) {
        return res.status(404).end();
    }
    next();
});

// Phục vụ file tĩnh frontend
app.use(express.static(path.join(__dirname), {
    index: "index.html",
    extensions: ["html"]
}));

app.listen(PORT, () => {
    console.log(`🚀 TOEIC Master server đang chạy tại http://localhost:${PORT}`);
    if (process.env.DATABASE_URL) {
        console.log("🗄️  Đã nhận DATABASE_URL (PostgreSQL mode)");
    } else {
        console.log("⚠️  Chưa có DATABASE_URL trong .env — frontend sẽ dùng fallback vocab.json + localStorage");
    }
});
