(() => {
    const DISMISS_KEY = "toeic_install_dismissed_v2";
    let deferredPrompt = null;

    const isStandalone = () =>
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true;

    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isInAppBrowser = /(Zalo|FBAN|FBAV|Messenger|Instagram|Line|TikTok|MicroMessenger)/i.test(ua);
    const isMobile = isIOS || isAndroid || window.innerWidth <= 900;

    function getPlatformHint() {
        if (isInAppBrowser) {
            return "Bạn đang mở trong Zalo/Facebook: bấm dấu ⋯ góc trên → Mở bằng Safari / Chrome để cài App";
        }
        if (isIOS) {
            return "Trên iPhone: bấm biểu tượng Chia sẻ (↑) ở dưới → Thêm vào Màn hình chính";
        }
        if (deferredPrompt) {
            return "Bấm 'Cài App' để cài trực tiếp lên màn hình chính (1 chạm)";
        }
        return "Bấm menu ⋮ góc trên trình duyệt → chọn 'Cài đặt ứng dụng' hoặc 'Thêm vào MH chính'";
    }

    function ensureGuideModal() {
        let modal = document.getElementById("pwaGuideModal");
        if (modal) return modal;

        modal = document.createElement("div");
        modal.id = "pwaGuideModal";
        modal.className = "modal-backdrop hidden";
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.innerHTML = `
            <div class="modal-card auth-modal-card">
                <div class="modal-header">
                    <div>
                        <h2>Cài App TOEIC Master</h2>
                        <p class="modal-sub">Mở toàn màn hình nhanh như ứng dụng Android & iOS</p>
                    </div>
                    <button class="icon-btn" id="closePwaGuideBtn" type="button" aria-label="Đóng">✕</button>
                </div>
                <div class="pwa-guide-steps" id="pwaGuideBody"></div>
                <div class="modal-actions">
                    <button class="btn-primary auth-submit-full hidden" id="pwaNativeInstallNowBtn" type="button">Cài đặt ngay (1 chạm)</button>
                    <button class="btn-secondary auth-submit-full" id="pwaGuideOkBtn" type="button">Đã hiểu</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        const close = () => modal.classList.add("hidden");
        modal.querySelector("#closePwaGuideBtn").addEventListener("click", close);
        modal.querySelector("#pwaGuideOkBtn").addEventListener("click", close);
        modal.addEventListener("click", (e) => {
            if (e.target === modal) close();
        });
        modal.querySelector("#pwaNativeInstallNowBtn").addEventListener("click", triggerInstall);
        return modal;
    }

    function openGuideModal() {
        const modal = ensureGuideModal();
        const body = modal.querySelector("#pwaGuideBody");
        const nativeBtn = modal.querySelector("#pwaNativeInstallNowBtn");
        nativeBtn.classList.toggle("hidden", !deferredPrompt);

        const stepsHtml = [];
        if (isInAppBrowser) {
            stepsHtml.push(`
                <div class="pwa-step-box is-warn">
                    <strong>Đang mở trong ứng dụng (Zalo / Facebook / Messenger)</strong>
                    <p>Trình duyệt bên trong Zalo/Facebook chặn tính năng cài App. Hãy bấm nút <b>⋯</b> (hoặc <b>⋮</b>) ở góc trên → chọn <b>Mở bằng Chrome</b> (Android) hoặc <b>Mở bằng Safari</b> (iPhone).</p>
                </div>
            `);
        }

        stepsHtml.push(`
            <div class="pwa-step-box">
                <strong>📱 Trên Android (Chrome / Edge / Samsung)</strong>
                <p>1. Mở trang bằng <b>Chrome</b>.<br/>2. Bấm nút <b>Cài đặt ngay</b> (nếu hiện) hoặc chạm menu <b>⋮</b> góc trên bên phải.<br/>3. Chọn <b>Cài đặt ứng dụng</b> (hoặc <b>Thêm vào Màn hình chính</b>) → <b>Cài đặt</b>.</p>
            </div>
            <div class="pwa-step-box">
                <strong>🍎 Trên iPhone / iPad (Safari)</strong>
                <p>1. Mở trang bằng trình duyệt <b>Safari</b>.<br/>2. Chạm nút <b>Chia sẻ (↑)</b> ở thanh dưới cùng.<br/>3. Cuộn xuống chọn <b>Thêm vào Màn hình chính</b> → bấm <b>Thêm</b>.</p>
            </div>
        `);

        body.innerHTML = stepsHtml.join("");
        modal.classList.remove("hidden");
    }

    async function triggerInstall() {
        if (deferredPrompt) {
            const promptEvent = deferredPrompt;
            deferredPrompt = null;
            try {
                promptEvent.prompt();
                const choice = await promptEvent.userChoice;
                if (choice && choice.outcome === "accepted") {
                    hideAllInstallUI();
                    return;
                }
            } catch {}
        }
        openGuideModal();
    }

    function hideAllInstallUI() {
        const banner = document.getElementById("installAppBanner");
        if (banner) banner.classList.add("hidden");
        const loginBtn = document.getElementById("loginInstallAppBtn");
        if (loginBtn) loginBtn.classList.add("hidden");
        const modal = document.getElementById("pwaGuideModal");
        if (modal) modal.classList.add("hidden");
    }

    function syncInstallUI() {
        if (isStandalone()) {
            hideAllInstallUI();
            return;
        }

        const banner = document.getElementById("installAppBanner");
        const desc = document.getElementById("installAppDesc");
        const loginBtn = document.getElementById("loginInstallAppBtn");

        if (loginBtn) {
            loginBtn.classList.remove("hidden");
            loginBtn.textContent = deferredPrompt
                ? "📲 Cài App TOEIC Master (1 chạm)"
                : "📲 Cài App về điện thoại (Android & iOS)";
        }

        if (banner) {
            let dismissedRecently = false;
            try {
                const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
                dismissedRecently = ts > 0 && Date.now() - ts < 3 * 24 * 60 * 60 * 1000;
            } catch {}

            if (desc) desc.textContent = getPlatformHint();
            // Luôn hiển thị trên điện thoại (hoặc khi trình duyệt hỗ trợ cài đặt) trừ khi người dùng chủ động bấm ẩn
            if (!dismissedRecently && (isMobile || deferredPrompt)) {
                banner.classList.remove("hidden");
            }
        }
    }

    function bindEvents() {
        const installBtn = document.getElementById("installAppBtn");
        const dismissBtn = document.getElementById("dismissInstallBtn");
        const loginInstallBtn = document.getElementById("loginInstallAppBtn");
        const footerInstallBtn = document.getElementById("openInstallGuideLink");

        if (installBtn) {
            installBtn.addEventListener("click", triggerInstall);
        }
        if (loginInstallBtn) {
            loginInstallBtn.addEventListener("click", triggerInstall);
        }
        if (footerInstallBtn) {
            footerInstallBtn.addEventListener("click", triggerInstall);
        }
        if (dismissBtn) {
            dismissBtn.addEventListener("click", () => {
                const banner = document.getElementById("installAppBanner");
                if (banner) banner.classList.add("hidden");
                try {
                    localStorage.setItem(DISMISS_KEY, String(Date.now()));
                } catch {}
            });
        }
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredPrompt = e;
        syncInstallUI();
    });

    window.addEventListener("appinstalled", () => {
        deferredPrompt = null;
        hideAllInstallUI();
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            bindEvents();
            syncInstallUI();
        });
    } else {
        bindEvents();
        syncInstallUI();
    }
})();
