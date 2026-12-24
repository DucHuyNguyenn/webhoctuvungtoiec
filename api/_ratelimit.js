const MAX_ENTRIES = 5000;
const store = new Map();

function getClientIp(req) {
    const headers = (req && req.headers) || {};
    const forwarded = headers["x-forwarded-for"];
    if (forwarded) {
        const first = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded)).split(",")[0].trim();
        if (first) return first;
    }

    const realIp = headers["x-real-ip"];
    if (realIp) {
        const val = (Array.isArray(realIp) ? realIp[0] : String(realIp)).trim();
        if (val) return val;
    }

    return (req && req.socket && req.socket.remoteAddress) || "unknown";
}

function pruneStore(now) {
    for (const [key, entry] of store) {
        if (entry.expiresAt <= now) {
            store.delete(key);
        }
    }
    while (store.size >= MAX_ENTRIES) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
    }
}

function checkRateLimit(req, res, { bucket, limit, windowMs }) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const ip = getClientIp(req);
    const key = `${bucket}:${ip}`;

    const existing = store.get(key);
    const active = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

    if (active.length >= limit) {
        const oldest = active[0];
        const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        store.set(key, { timestamps: active, expiresAt: oldest + windowMs });
        res.setHeader("Retry-After", String(retryAfter));
        res.status(429).json({
            error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít giây.",
            retryAfter
        });
        return false;
    }

    if (!existing && store.size >= MAX_ENTRIES) {
        pruneStore(now);
    }

    active.push(now);
    if (existing) {
        store.delete(key);
    }
    store.set(key, { timestamps: active, expiresAt: now + windowMs });
    return true;
}

module.exports = { checkRateLimit };
