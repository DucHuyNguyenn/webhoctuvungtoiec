const MAX_ENTRIES = 5000;
const UPSTASH_TIMEOUT_MS = 1500;
const buckets = new Map();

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
    for (const [key, entry] of buckets) {
        if (entry.expiresAt <= now) {
            buckets.delete(key);
        }
    }
    while (buckets.size >= MAX_ENTRIES) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
    }
}

function sendRateLimitResponse(res, retryAfter) {
    const seconds = Math.max(1, Number(retryAfter) || 1);
    res.setHeader("Retry-After", String(seconds));
    res.status(429).json({
        error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít giây.",
        retryAfter: seconds
    });
}

function checkRateLimit(req, res, { bucket, limit, windowMs }) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const ip = getClientIp(req);
    const key = `${bucket}:${ip}`;

    if (buckets.size > MAX_ENTRIES) {
        pruneStore(now);
    }

    const existing = buckets.get(key);
    const active = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

    if (active.length >= limit) {
        const oldest = active[0];
        const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        buckets.set(key, { timestamps: active, expiresAt: oldest + windowMs });
        sendRateLimitResponse(res, retryAfter);
        return false;
    }

    if (!existing && buckets.size >= MAX_ENTRIES) {
        pruneStore(now);
    }

    active.push(now);
    if (existing) {
        buckets.delete(key);
    }
    buckets.set(key, { timestamps: active, expiresAt: now + windowMs });
    return true;
}

function getUpstashConfig() {
    const url = (process.env.UPSTASH_REDIS_REST_URL || "").trim().replace(/\/+$/, "");
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
    if (!url || !token) return null;
    return { url, token };
}

async function checkRateLimitUpstash(config, key, limit, windowMs) {
    const redisKey = `rl:${key}`;
    const response = await fetch(`${config.url}/pipeline`, {
        method: "POST",
        signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
        headers: {
            Authorization: `Bearer ${config.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify([
            ["INCR", redisKey],
            ["PEXPIRE", redisKey, String(windowMs), "NX"],
            ["PTTL", redisKey]
        ])
    });

    if (!response.ok) {
        throw new Error(`Upstash HTTP ${response.status}`);
    }

    const results = await response.json();
    if (!Array.isArray(results) || results.length < 3 || results[0].error) {
        throw new Error("Invalid Upstash pipeline response");
    }

    const count = Number(results[0].result);
    const pttl = Number(results[2] && results[2].result);
    if (!Number.isFinite(count)) {
        throw new Error("Invalid Upstash INCR result");
    }

    const remainingMs = Number.isFinite(pttl) && pttl > 0 ? pttl : windowMs;
    if (count > limit) {
        return {
            allowed: false,
            retryAfter: Math.max(1, Math.ceil(remainingMs / 1000))
        };
    }

    return { allowed: true, retryAfter: 0 };
}

async function checkRateLimitAsync(req, res, { bucket, limit, windowMs }) {
    const upstash = getUpstashConfig();
    if (upstash && typeof fetch === "function") {
        const ip = getClientIp(req);
        const key = `${bucket}:${ip}`;
        try {
            const verdict = await checkRateLimitUpstash(upstash, key, limit, windowMs);
            if (!verdict.allowed) {
                sendRateLimitResponse(res, verdict.retryAfter);
                return false;
            }
            return true;
        } catch {
            // Fail-safe fallback to in-memory limiter when Upstash is temporarily unavailable
        }
    }

    return checkRateLimit(req, res, { bucket, limit, windowMs });
}

module.exports = { checkRateLimit, checkRateLimitAsync, getClientIp };
