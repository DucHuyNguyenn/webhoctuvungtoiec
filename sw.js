const CACHE_NAME = "toeic-pwa-v26";
const ASSETS = [
    "./",
    "./index.html",
    "./login.html",
    "./admin.html",
    "./assets/css/style.css?v=25",
    "./assets/css/pages.css",
    "./assets/js/app.js?v=25",
    "./assets/js/login.js",
    "./assets/js/admin.js",
    "./assets/js/pwa-install.js",
    "./assets/icons/icon.svg",
    "./assets/icons/icon-192.png",
    "./assets/icons/icon-512.png",
    "./assets/icons/apple-touch-icon.png",
    "./data/vocab.json",
    "./manifest.json"
];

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
            .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", (e) => {
    const url = new URL(e.request.url);

    // Không bao giờ cache các request API hoặc non-GET
    if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) {
        return;
    }

    const isSameOrigin = url.origin === self.location.origin;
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
