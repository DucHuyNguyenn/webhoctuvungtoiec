const crypto = require("crypto");

let warnedMissingAuthSecret = false;

function getAuthSecret() {
    if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim()) {
        return crypto.createHash("sha256").update(`toeic-auth:${process.env.AUTH_SECRET.trim()}`).digest("hex");
    }
    const fallback = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
    if (!warnedMissingAuthSecret) {
        warnedMissingAuthSecret = true;
        console.warn("[auth] Chưa cấu hình AUTH_SECRET — hãy đặt AUTH_SECRET ngẫu nhiên mạnh trong biến môi trường.");
    }
    const raw = fallback || "toeic-master-local-dev-secret-v1";
    return crypto.createHash("sha256").update(`toeic-auth:${raw}`).digest("hex");
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
    return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
    if (typeof storedHash !== "string" || !storedHash.includes(":")) return false;
    const [salt, keyHex] = storedHash.split(":");
    if (!salt || !keyHex) return false;
    const derived = crypto.scryptSync(String(password), salt, 64);
    const keyBuf = Buffer.from(keyHex, "hex");
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
}

function base64UrlEncode(str) {
    return Buffer.from(str, "utf8")
        .toString("base64")
        .replace(/=/g, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
}

function base64UrlDecode(str) {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
    return Buffer.from(padded, "base64").toString("utf8");
}

function signToken(user) {
    const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payload = base64UrlEncode(
        JSON.stringify({
            sub: user.id,
            username: user.username,
            role: user.role,
            exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 // 7 ngày
        })
    );
    const signature = crypto
        .createHmac("sha256", getAuthSecret())
        .update(`${header}.${payload}`)
        .digest("base64")
        .replace(/=/g, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
    return `${header}.${payload}.${signature}`;
}

function verifyToken(token) {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, sig] = parts;
    const expectedSig = crypto
        .createHmac("sha256", getAuthSecret())
        .update(`${header}.${payload}`)
        .digest("base64")
        .replace(/=/g, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_");

    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
    }

    try {
        const data = JSON.parse(base64UrlDecode(payload));
        if (!data || !data.sub || typeof data.exp !== "number" || data.exp < Math.floor(Date.now() / 1000)) {
            return null;
        }
        return data;
    } catch {
        return null;
    }
}

function extractToken(req) {
    const authHeader = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
    if (authHeader.startsWith("Bearer ")) {
        return authHeader.slice(7).trim();
    }
    const cookieHeader = (req.headers && req.headers.cookie) || "";
    const match = cookieHeader.match(/(?:^|;\s*)toeic_token=([^;]+)/);
    if (!match) return "";
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return "";
    }
}

async function getAuthUser(req, db) {
    const token = extractToken(req);
    const payload = verifyToken(token);
    if (!payload) return null;

    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;

    const { rows } = await db.query(
        `SELECT id, username, display_name, email, role, created_at, last_login_at
         FROM users
         WHERE id = $1`,
        [userId]
    );
    return rows[0] || null;
}

function setAuthCookie(res, token) {
    const maxAge = 60 * 60 * 24 * 7;
    const secure = process.env.VERCEL ? "; Secure" : "";
    res.setHeader(
        "Set-Cookie",
        `toeic_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
    );
}

function clearAuthCookie(res) {
    const secure = process.env.VERCEL ? "; Secure" : "";
    res.setHeader(
        "Set-Cookie",
        `toeic_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
    );
}

module.exports = {
    hashPassword,
    verifyPassword,
    signToken,
    verifyToken,
    extractToken,
    getAuthUser,
    setAuthCookie,
    clearAuthCookie
};
