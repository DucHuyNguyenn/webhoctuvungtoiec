const CACHE_NAME = "toeic-pwa-v32";
const TTS_CACHE_NAME = "toeic-tts-cache-v1";
const MAX_TTS_ENTRIES = 400;
const ASSETS = [
    "./",
    "./index.html",
    "./login.html",
    "./admin.html",
    "./assets/css/style.css?v=30",
    "./assets/css/pages.css?v=28",
    "./assets/js/native-bridge.js?v=28",
    "./assets/js/topic-decks.js?v=30",
    "./assets/js/part5-test.js?v=30",
    "./assets/js/study-plan.js?v=30",
    "./assets/js/badges.js?v=30",
    "./assets/js/mic-shadowing.js?v=30",
    "./assets/js/custom-decks.js?v=30",
    "./assets/js/app.js?v=30",
    "./assets/js/word-family.js?v=28",
    "./assets/js/account-modal.js?v=28",
    "./assets/js/login.js?v=28",
    "./assets/js/admin.js?v=28",
    "./assets/js/pwa-install.js?v=28",
    "./assets/icons/icon.svg?v=29",
    "./assets/icons/icon-192.png?v=29",
    "./assets/icons/icon-512.png",
    "./assets/icons/apple-touch-icon.png?v=29",
    "./data/vocab.json",
    "./data/part5.json",
    "./manifest.json"
];

async function trimTtsCache() {
    try {
        const cache = await caches.open(TTS_CACHE_NAME);
        const keys = await cache.keys();
        if (keys.length > MAX_TTS_ENTRIES) {
            const removeCount = keys.length - MAX_TTS_ENTRIES;
            await Promise.all(keys.slice(0, removeCount).map((req) => cache.delete(req)));
        }
    } catch {}
}

self.addEventListener("install", (e) => {
    self.skipWaiting();
    e.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.all(
                ASSETS.map(url =>
                    fetch(new Request(url, { cache: "reload" }))
                        .then(res => (res.ok ? cache.put(url, res) : null))
                        .catch(() => null)
                )
            )
        )
    );
});

self.addEventListener("activate", (e) => {
    e.waitUntil(
        caches.keys()
            .then(keys =>
                Promise.all(
                    keys
                        .filter(k => k !== CACHE_NAME && k !== TTS_CACHE_NAME)
                        .map(k => caches.delete(k))
                )
            )
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (e) => {
    const url = new URL(e.request.url);
    const isSameOrigin = url.origin === self.location.origin;

    // Cache riêng audio phát âm /api/tts để nghe được cả khi offline (giới hạn 400 file)
    if (e.request.method === "GET" && isSameOrigin && url.pathname === "/api/tts") {
        e.respondWith(
            caches.open(TTS_CACHE_NAME).then(async (cache) => {
                const cached = await cache.match(e.request);
                if (cached) return cached;
                const res = await fetch(e.request);
                if (res && res.ok && (res.headers.get("content-type") || "").startsWith("audio/")) {
                    cache.put(e.request, res.clone()).then(trimTtsCache).catch(() => {});
                }
                return res;
            })
        );
        return;
    }

    // Không bao giờ cache các request API dữ liệu hoặc non-GET
    if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) {
        return;
    }

    const req = isSameOrigin ? new Request(e.request, { cache: "no-cache" }) : e.request;

    e.respondWith(
        fetch(req)
            .then(res => {
                if (res && res.status === 200 && isSameOrigin) {
                    const clone = res.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(e.request, clone));
                }
                return res;
            })
            .catch(() => caches.match(e.request))
    );
});
