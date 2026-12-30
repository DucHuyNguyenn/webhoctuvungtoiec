const DEFAULT_ALLOWED_ORIGINS = [
    "https://webhoctuvungtoiecchomeomeo.vercel.app",
    "https://duchuynguyenn.github.io",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "capacitor://localhost",
    "http://localhost",
    "https://localhost"
];

const VERCEL_PREVIEW_PATTERN = /^https:\/\/webhoctuvungtoiecchomeomeo-[a-z0-9-]+\.vercel\.app$/i;
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(origin) {
    if (typeof origin !== "string") return "";
    return origin.trim().replace(/\/+$/, "");
}

function getAllowedOrigins() {
    const origins = new Set(DEFAULT_ALLOWED_ORIGINS);
    const rawExtra = process.env.ALLOWED_ORIGINS;
    if (rawExtra && typeof rawExtra === "string") {
        for (const entry of rawExtra.split(",")) {
            const normalized = normalizeOrigin(entry);
            if (normalized) {
                origins.add(normalized);
            }
        }
    }
    return Array.from(origins);
}

function isOriginAllowed(origin) {
    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;

    const allowed = getAllowedOrigins();
    if (allowed.includes(normalized)) {
        return true;
    }

    if (process.env.ALLOW_VERCEL_PREVIEWS === "true" && VERCEL_PREVIEW_PATTERN.test(normalized)) {
        return true;
    }

    return false;
}

function setVaryOrigin(res) {
    if (!res || typeof res.setHeader !== "function") return;
    const existing = typeof res.getHeader === "function" ? res.getHeader("Vary") : null;
    if (!existing) {
        res.setHeader("Vary", "Origin");
        return;
    }
    const existingStr = Array.isArray(existing) ? existing.join(", ") : String(existing);
    const parts = existingStr.split(",").map((s) => s.trim().toLowerCase());
    if (!parts.includes("origin")) {
        res.setHeader("Vary", `${existingStr}, Origin`);
    }
}

function applyCors(
    req,
    res,
    {
        methods = "GET,POST,OPTIONS",
        headers = "Content-Type, Authorization",
        credentials = true,
        strict = false
    } = {}
) {
    setVaryOrigin(res);
    res.setHeader("Access-Control-Allow-Methods", methods);
    res.setHeader("Access-Control-Allow-Headers", headers);

    const rawOrigin = req && req.headers ? req.headers.origin : undefined;
    const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
    const hasOrigin = typeof origin === "string" && origin.trim().length > 0;
    const method = String((req && req.method) || "GET").toUpperCase();

    if (hasOrigin) {
        if (isOriginAllowed(origin)) {
            res.setHeader("Access-Control-Allow-Origin", origin);
            if (credentials) {
                res.setHeader("Access-Control-Allow-Credentials", "true");
            }
        } else {
            if (strict && (method === "OPTIONS" || MUTATING_METHODS.has(method))) {
                res.status(403).json({ error: "Origin không được phép truy cập" });
                return { allowed: false, handled: true };
            }
            if (method === "OPTIONS") {
                res.status(204).end();
                return { allowed: false, handled: true };
            }
            return { allowed: false, handled: false };
        }
    }

    if (method === "OPTIONS") {
        res.status(204).end();
        return { allowed: true, handled: true };
    }

    return { allowed: true, handled: false };
}

module.exports = {
    DEFAULT_ALLOWED_ORIGINS,
    getAllowedOrigins,
    isOriginAllowed,
    applyCors
};
