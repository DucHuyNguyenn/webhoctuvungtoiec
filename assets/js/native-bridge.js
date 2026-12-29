// Native bridge cho Capacitor Android/iOS — tự động fallback mượt mà trên trình duyệt / PWA
(() => {
    const REMINDER_KEY = "toeic_daily_reminder_v1";
    const REMINDER_NOTIF_ID = 21102026;
    let lastBackPressAt = 0;

    function getCapacitor() {
        return typeof window !== "undefined" && window.Capacitor ? window.Capacitor : null;
    }

    function getPlugins() {
        const cap = getCapacitor();
        return (cap && cap.Plugins) || {};
    }

    function isNative() {
        const cap = getCapacitor();
        if (!cap) return false;
        try {
            if (typeof cap.isNativePlatform === "function") return Boolean(cap.isNativePlatform());
            if (typeof cap.getPlatform === "function") return cap.getPlatform() !== "web";
        } catch {}
        return false;
    }

    async function haptic(kind = "light", webPattern = 10) {
        const { Haptics } = getPlugins();
        if (Haptics) {
            try {
                if (kind === "success" && typeof Haptics.notification === "function") {
                    await Haptics.notification({ type: "SUCCESS" });
                    return;
                }
                if (kind === "error" && typeof Haptics.notification === "function") {
                    await Haptics.notification({ type: "ERROR" });
                    return;
                }
                if (typeof Haptics.impact === "function") {
                    const style = kind === "heavy" ? "HEAVY" : kind === "medium" ? "MEDIUM" : "LIGHT";
                    await Haptics.impact({ style });
                    return;
                }
            } catch {}
        }
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            try {
                navigator.vibrate(webPattern);
            } catch {}
        }
    }

    async function syncStatusBar(theme) {
        const { StatusBar } = getPlugins();
        if (!StatusBar) return;
        const isDark = theme === "dark";
        try {
            if (typeof StatusBar.setStyle === "function") {
                await StatusBar.setStyle({ style: isDark ? "DARK" : "LIGHT" });
            }
            if (typeof StatusBar.setBackgroundColor === "function") {
                await StatusBar.setBackgroundColor({ color: isDark ? "#0b1120" : "#4f46e5" });
            }
        } catch {}
    }

    function getReminderConfig() {
        try {
            const raw = JSON.parse(localStorage.getItem(REMINDER_KEY) || "null");
            if (raw && typeof raw === "object") {
                return {
                    enabled: Boolean(raw.enabled),
                    hour: Number.isInteger(raw.hour) ? raw.hour : 20,
                    minute: Number.isInteger(raw.minute) ? raw.minute : 0
                };
            }
        } catch {}
        return { enabled: false, hour: 20, minute: 0 };
    }

    function saveReminderConfig(cfg) {
        try {
            localStorage.setItem(REMINDER_KEY, JSON.stringify(cfg));
        } catch {}
    }

    async function setDailyReminder(enabled, hour = 20, minute = 0) {
        const { LocalNotifications } = getPlugins();
        const cfg = { enabled: Boolean(enabled), hour, minute };

        if (LocalNotifications) {
            try {
                if (!enabled) {
                    if (typeof LocalNotifications.cancel === "function") {
                        await LocalNotifications.cancel({ notifications: [{ id: REMINDER_NOTIF_ID }] });
                    }
                    saveReminderConfig(cfg);
                    return { ok: true, mode: "native", message: "Đã tắt nhắc học hằng ngày." };
                }

                if (typeof LocalNotifications.requestPermissions === "function") {
                    const perm = await LocalNotifications.requestPermissions();
                    if (perm && perm.display !== "granted") {
                        return { ok: false, mode: "native", message: "Bạn chưa cấp quyền thông báo cho ứng dụng." };
                    }
                }
                if (typeof LocalNotifications.cancel === "function") {
                    await LocalNotifications.cancel({ notifications: [{ id: REMINDER_NOTIF_ID }] }).catch(() => {});
                }
                await LocalNotifications.schedule({
                    notifications: [
                        {
                            id: REMINDER_NOTIF_ID,
                            title: "🔥 Đến giờ ôn từ vựng TOEIC!",
                            body: "Dành 5 phút ôn Flashcard SM-2 hôm nay để giữ chuỗi streak nhé.",
                            schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true }
                        }
                    ]
                });
                saveReminderConfig(cfg);
                return {
                    ok: true,
                    mode: "native",
                    message: `Đã bật nhắc học hằng ngày lúc ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}!`
                };
            } catch {
                return { ok: false, mode: "native", message: "Không thể đặt lịch nhắc thông báo trên thiết bị." };
            }
        }

        // Web / PWA fallback
        if (!enabled) {
            saveReminderConfig(cfg);
            return { ok: true, mode: "web", message: "Đã tắt nhắc học." };
        }
        if (typeof Notification === "undefined") {
            return {
                ok: false,
                mode: "web",
                message: "Trình duyệt chưa hỗ trợ thông báo. Hãy cài bản App Android (.apk) để nhận nhắc học mỗi ngày!"
            };
        }
        try {
            const perm = Notification.permission === "granted"
                ? "granted"
                : await Notification.requestPermission();
            if (perm !== "granted") {
                return { ok: false, mode: "web", message: "Bạn đã chặn quyền thông báo trên trình duyệt." };
            }
            saveReminderConfig(cfg);
            return {
                ok: true,
                mode: "web",
                message: `Đã lưu giờ nhắc ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} (thông báo hoạt động khi mở app/PWA).`
            };
        } catch {
            return { ok: false, mode: "web", message: "Không thể bật thông báo trên thiết bị này." };
        }
    }

    function setupAndroidBackButton() {
        const { App } = getPlugins();
        if (!App || typeof App.addListener !== "function") return;

        App.addListener("backButton", ({ canGoBack }) => {
            // 1. Đóng Interactive Tour nếu đang mở
            const tourLayer = document.getElementById("tourLayer");
            if (tourLayer && !tourLayer.classList.contains("hidden")) {
                const skipBtn = document.getElementById("tourSkipBtn");
                if (skipBtn) skipBtn.click();
                return;
            }

            // 2. Đóng modal đang mở (nếu có)
            const openModal = document.querySelector(".modal-backdrop:not(.hidden)");
            if (openModal) {
                const closeBtn = openModal.querySelector(".modal-header .icon-btn, #closePwaGuideBtn");
                if (closeBtn) closeBtn.click();
                else openModal.classList.add("hidden");
                return;
            }

            // 3. Nếu đang ở tab khác Flashcard thì quay về Flashcard
            const tabStudy = document.getElementById("tabStudy");
            if (tabStudy && !tabStudy.classList.contains("active")) {
                tabStudy.click();
                return;
            }

            // 4. Đóng Podcast bar nếu đang hiện
            const podcastBar = document.getElementById("podcastBar");
            if (podcastBar && !podcastBar.classList.contains("hidden")) {
                const closePod = document.getElementById("podcastCloseBtn");
                if (closePod) closePod.click();
                return;
            }

            // 5. Nếu đang ở trang phụ (login / admin) thì quay lại trang trước
            if (canGoBack && !/index\.html$|\/$/i.test(window.location.pathname)) {
                window.history.back();
                return;
            }

            // 6. Bấm Back 2 lần trong 2 giây để thoát ứng dụng
            const now = Date.now();
            if (now - lastBackPressAt < 2000) {
                if (typeof App.exitApp === "function") App.exitApp();
                return;
            }
            lastBackPressAt = now;
            const toast = document.getElementById("toast");
            if (toast) {
                toast.textContent = "Bấm quay lại lần nữa để thoát ứng dụng";
                toast.classList.remove("hidden");
                setTimeout(() => toast.classList.add("hidden"), 1800);
            }
        });
    }

    function initNativeBridge() {
        setupAndroidBackButton();
        const currentTheme = document.documentElement.getAttribute("data-theme") || "light";
        syncStatusBar(currentTheme);
    }

    window.TOEICNative = {
        isNative,
        haptic,
        syncStatusBar,
        getReminderConfig,
        setDailyReminder
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initNativeBridge);
    } else {
        initNativeBridge();
    }
})();
