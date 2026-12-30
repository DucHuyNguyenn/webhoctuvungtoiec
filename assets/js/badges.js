(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === "object") {
        root.ToeicBadges = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const BADGES_KEY = "toeic_badges_v1";
    const STREAK_FREEZE_KEY = "toeic_streak_freeze_v1";
    const MAX_FREEZES = 2;
    const MS_PER_DAY = 86400000;
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    const TIER_LABELS = {
        bronze: "Đồng",
        silver: "Bạc",
        gold: "Vàng",
        legend: "Huyền thoại"
    };

    const BADGE_CATALOG = Object.freeze([
        {
            id: "first_step",
            icon: "🌱",
            title: "Bước đầu tiên",
            desc: "Học thẻ đầu tiên (1 từ đã ôn)",
            tier: "bronze"
        },
        {
            id: "streak_3",
            icon: "🔥",
            title: "Khởi động 3 ngày",
            desc: "Giữ chuỗi 3 ngày liên tiếp",
            tier: "bronze"
        },
        {
            id: "streak_7",
            icon: "⚡",
            title: "Tuần lễ bền bỉ",
            desc: "Giữ chuỗi 7 ngày liên tiếp",
            tier: "silver"
        },
        {
            id: "streak_30",
            icon: "👑",
            title: "Kỷ luật thép",
            desc: "Giữ chuỗi 30 ngày liên tiếp",
            tier: "legend"
        },
        {
            id: "master_50",
            icon: "📘",
            title: "Khởi sắc 50 từ",
            desc: "Thuộc 50 từ vựng TOEIC",
            tier: "bronze"
        },
        {
            id: "master_250",
            icon: "📗",
            title: "Vững nền 250 từ",
            desc: "Thuộc 250 từ vựng TOEIC",
            tier: "silver"
        },
        {
            id: "master_500",
            icon: "🏆",
            title: "Cao thủ 500 từ",
            desc: "Thuộc 500 từ vựng TOEIC",
            tier: "gold"
        },
        {
            id: "master_1000",
            icon: "💎",
            title: "Kho từ khổng lồ",
            desc: "Thuộc 1.000+ từ vựng TOEIC",
            tier: "legend"
        },
        {
            id: "band_clear",
            icon: "🎯",
            title: "Chinh phục mốc điểm",
            desc: "Thuộc ít nhất 80% một mốc điểm (500–900)",
            tier: "gold"
        },
        {
            id: "blitz_ace",
            icon: "🚀",
            title: "Vua tốc độ",
            desc: "Đạt kỷ lục Speed Blitz từ 20 điểm trở lên",
            tier: "gold"
        },
        {
            id: "wrong_zero",
            icon: "🧹",
            title: "Quét sạch lỗi sai",
            desc: "Dọn sạch Sổ từ sai sau khi từng có >= 10 từ sai",
            tier: "silver"
        },
        {
            id: "time_champion",
            icon: "🦉",
            title: "Chiến binh ngày & đêm",
            desc: "Hoàn thành phiên học trước 7h sáng hoặc sau 22h tối",
            tier: "silver"
        }
    ]);

    const VALID_BADGE_IDS = new Set(BADGE_CATALOG.map((b) => b.id));

    let hooks = {};
    let badgesState = createDefaultBadgesState();
    let freezeState = createDefaultFreezeState();

    function createDefaultBadgesState() {
        return {
            unlocked: {},
            updatedAt: 0
        };
    }

    function createDefaultFreezeState() {
        return {
            count: 0,
            usedDates: [],
            lastGrantStreak: 0,
            updatedAt: 0
        };
    }

    function clamp(value, min, max) {
        const num = Number(value);
        if (!Number.isFinite(num)) return min;
        return Math.max(min, Math.min(max, num));
    }

    function isValidDateStr(value) {
        if (typeof value !== "string" || !DATE_RE.test(value)) return false;
        const parts = value.split("-").map(Number);
        const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
        return (
            d.getUTCFullYear() === parts[0] &&
            d.getUTCMonth() === parts[1] - 1 &&
            d.getUTCDate() === parts[2]
        );
    }

    function getLocalDateStr(input) {
        if (typeof input === "string" && isValidDateStr(input)) {
            return input;
        }
        const date = input instanceof Date && !Number.isNaN(input.getTime()) ? input : new Date();
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function parseYmdToUtcMs(dateStr) {
        const parts = dateStr.split("-").map(Number);
        return Date.UTC(parts[0], parts[1] - 1, parts[2]);
    }

    function shiftDateStr(dateStr, deltaDays) {
        const base = isValidDateStr(dateStr) ? dateStr : getLocalDateStr();
        const shifted = new Date(parseYmdToUtcMs(base) + deltaDays * MS_PER_DAY);
        const y = shifted.getUTCFullYear();
        const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
        const d = String(shifted.getUTCDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function formatTimestampDate(ts) {
        const num = Number(ts);
        if (!Number.isFinite(num) || num <= 0) return "";
        const d = new Date(num);
        if (Number.isNaN(d.getTime())) return "";
        const day = String(d.getDate()).padStart(2, "0");
        const month = String(d.getMonth() + 1).padStart(2, "0");
        const year = d.getFullYear();
        return `${day}/${month}/${year}`;
    }

    function hasLocalStorage() {
        try {
            return typeof localStorage !== "undefined" && localStorage !== null;
        } catch {
            return false;
        }
    }

    function readStorageJson(key) {
        if (!hasLocalStorage()) return null;
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : null;
        } catch {
            return null;
        }
    }

    function writeStorageJson(key, value) {
        if (!hasLocalStorage()) return;
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // Ignore storage quota or private mode errors
        }
    }

    function removeStorageKey(key) {
        if (!hasLocalStorage()) return;
        try {
            localStorage.removeItem(key);
        } catch {
            // Ignore storage errors
        }
    }

    function sanitizeUnlockedMap(rawUnlocked) {
        const out = {};
        if (!rawUnlocked || typeof rawUnlocked !== "object" || Array.isArray(rawUnlocked)) {
            return out;
        }
        const keys = Object.keys(rawUnlocked);
        for (let i = 0; i < keys.length; i++) {
            const id = keys[i];
            if (!VALID_BADGE_IDS.has(id)) continue;
            const ts = Number(rawUnlocked[id]);
            if (Number.isFinite(ts) && ts > 0) {
                out[id] = Math.floor(ts);
            }
        }
        return out;
    }

    function sanitizeFreezeState(raw) {
        if (!raw || typeof raw !== "object") {
            return createDefaultFreezeState();
        }
        const usedSet = new Set();
        if (Array.isArray(raw.usedDates)) {
            for (let i = 0; i < raw.usedDates.length; i++) {
                if (isValidDateStr(raw.usedDates[i])) {
                    usedSet.add(raw.usedDates[i]);
                }
            }
        }
        const sortedDates = Array.from(usedSet).sort().slice(-60);
        return {
            count: clamp(Math.floor(Number(raw.count) || 0), 0, MAX_FREEZES),
            usedDates: sortedDates,
            lastGrantStreak: Math.max(0, Math.floor(Number(raw.lastGrantStreak) || 0)),
            updatedAt: Math.max(0, Number(raw.updatedAt) || 0)
        };
    }

    function hasBandClear(metrics) {
        if (metrics.bandClear === true) return true;
        if (Number(metrics.maxBandCompletion) >= 0.8) return true;

        const stats = metrics.bandStats;
        if (Array.isArray(stats)) {
            for (let i = 0; i < stats.length; i++) {
                const entry = stats[i];
                if (entry && entry.total > 0 && entry.mastered / entry.total >= 0.8) {
                    return true;
                }
            }
        } else if (stats && typeof stats === "object") {
            const keys = Object.keys(stats);
            for (let i = 0; i < keys.length; i++) {
                const entry = stats[keys[i]];
                if (entry && entry.total > 0 && entry.mastered / entry.total >= 0.8) {
                    return true;
                }
            }
        }
        return false;
    }

    function checkBadgeCondition(badgeId, metrics) {
        const reviewed = Math.max(
            Number(metrics.reviewedCount) || 0,
            Number(metrics.totalReviewed) || 0,
            Number(metrics.cardsStudied) || 0,
            Number(metrics.masteredCount) || 0,
            Number(metrics.wordsMastered) || 0
        );
        const streak = Math.max(
            Number(metrics.streak) || 0,
            Number(metrics.maxStreak) || 0
        );
        const mastered = Math.max(
            Number(metrics.masteredCount) || 0,
            Number(metrics.wordsMastered) || 0
        );
        const blitzBest = Math.max(0, Number(metrics.blitzBest) || 0);
        const wrongCount = metrics.wrongCount !== undefined ? Number(metrics.wrongCount) : NaN;
        const peakWrong = Math.max(
            Number(metrics.peakWrongCount) || 0,
            Number(metrics.maxWrongCount) || 0
        );
        const sessionHour =
            typeof metrics.sessionHour === "number" && Number.isFinite(metrics.sessionHour)
                ? metrics.sessionHour
                : null;

        switch (badgeId) {
            case "first_step":
                return reviewed >= 1;
            case "streak_3":
                return streak >= 3;
            case "streak_7":
                return streak >= 7;
            case "streak_30":
                return streak >= 30;
            case "master_50":
                return mastered >= 50;
            case "master_250":
                return mastered >= 250;
            case "master_500":
                return mastered >= 500;
            case "master_1000":
                return mastered >= 1000;
            case "band_clear":
                return hasBandClear(metrics);
            case "blitz_ace":
                return blitzBest >= 20;
            case "wrong_zero":
                return (
                    metrics.wrongZero === true ||
                    (Number.isFinite(wrongCount) && wrongCount === 0 && peakWrong >= 10)
                );
            case "time_champion":
                return (
                    metrics.timeChampion === true ||
                    metrics.isEarlyOrLateSession === true ||
                    (sessionHour !== null && (sessionHour < 7 || sessionHour >= 22))
                );
            default:
                return false;
        }
    }

    /**
     * Pure function: evaluates all 12 badges against current metrics without unlocking any badge twice.
     */
    function evaluateBadges(metrics, currentUnlocked, nowMs) {
        const safeMetrics = metrics && typeof metrics === "object" ? metrics : {};
        const unlocked = sanitizeUnlockedMap(currentUnlocked);
        const ts =
            typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0
                ? Math.floor(nowMs)
                : Date.now();
        const newlyUnlocked = [];

        for (let i = 0; i < BADGE_CATALOG.length; i++) {
            const badge = BADGE_CATALOG[i];
            if (Object.prototype.hasOwnProperty.call(unlocked, badge.id)) {
                continue;
            }
            if (checkBadgeCondition(badge.id, safeMetrics)) {
                unlocked[badge.id] = ts;
                newlyUnlocked.push(Object.assign({}, badge, { unlockedAt: ts }));
            }
        }

        return {
            newlyUnlocked,
            unlocked
        };
    }

    /**
     * Pure function: applies Streak Freeze protection for a 1-day miss and handles freeze milestone grants.
     */
    function applyStreakFreeze(streakData, currentFreezeState, todayStr) {
        const today = getLocalDateStr(todayStr);
        const yesterday = shiftDateStr(today, -1);
        const twoDaysAgo = shiftDateStr(today, -2);

        const nextStreak = {
            streak: Math.max(0, Math.floor(Number(streakData && streakData.streak) || 0)),
            lastDate:
                streakData && isValidDateStr(streakData.lastDate) ? streakData.lastDate : "",
            todayCount: Math.max(0, Math.floor(Number(streakData && streakData.todayCount) || 0))
        };

        const nextFreeze = sanitizeFreezeState(currentFreezeState);
        let usedFreeze = false;
        let resetStreak = false;
        let grantedFreezes = 0;
        let freezeMutated = false;

        if (nextStreak.lastDate && nextStreak.streak > 0) {
            if (nextStreak.lastDate === today) {
                // Active today — preserve everything as-is
            } else if (nextStreak.lastDate === yesterday) {
                // Active yesterday — streak intact, reset todayCount for the new day
                nextStreak.todayCount = 0;
            } else if (nextStreak.lastDate === twoDaysAgo) {
                // Missed exactly 1 day (yesterday)
                if (nextFreeze.usedDates.includes(yesterday)) {
                    // Already protected for yesterday
                    nextStreak.lastDate = yesterday;
                    nextStreak.todayCount = 0;
                } else if (nextFreeze.count > 0) {
                    nextFreeze.count -= 1;
                    nextFreeze.usedDates = nextFreeze.usedDates.concat(yesterday).sort().slice(-60);
                    nextStreak.lastDate = yesterday;
                    nextStreak.todayCount = 0;
                    usedFreeze = true;
                    freezeMutated = true;
                } else {
                    nextStreak.streak = 0;
                    nextStreak.lastDate = "";
                    nextStreak.todayCount = 0;
                    resetStreak = true;
                }
            } else {
                // Missed >= 2 days (or future/stale mismatch beyond 2 days)
                const diffDays = Math.round(
                    (parseYmdToUtcMs(today) - parseYmdToUtcMs(nextStreak.lastDate)) / MS_PER_DAY
                );
                if (diffDays >= 3) {
                    nextStreak.streak = 0;
                    nextStreak.lastDate = "";
                    nextStreak.todayCount = 0;
                    resetStreak = true;
                }
            }
        }

        if (resetStreak) {
            // Preserve the one-time 3-day milestone flag while allowing 7-day milestones after rebuilding
            if (nextFreeze.lastGrantStreak > 3) {
                nextFreeze.lastGrantStreak = 3;
                freezeMutated = true;
            }
        } else if (nextStreak.streak > 0) {
            // Grant +1 freeze (max 2) on hitting streak >= 3 for the first time
            if (nextStreak.streak >= 3 && nextFreeze.lastGrantStreak < 3) {
                if (nextFreeze.count < MAX_FREEZES) {
                    nextFreeze.count = Math.min(MAX_FREEZES, nextFreeze.count + 1);
                    grantedFreezes += 1;
                }
                nextFreeze.lastGrantStreak = 3;
                freezeMutated = true;
            }

            // Grant +1 freeze (max 2) on every 7-day milestone (7, 14, 21, ...)
            const latestSevenMilestone = Math.floor(nextStreak.streak / 7) * 7;
            if (latestSevenMilestone >= 7 && latestSevenMilestone > nextFreeze.lastGrantStreak) {
                const prevSevenMilestone = Math.floor(nextFreeze.lastGrantStreak / 7) * 7;
                const newMilestones = Math.floor((latestSevenMilestone - prevSevenMilestone) / 7);
                const toAdd = Math.min(newMilestones, MAX_FREEZES - nextFreeze.count);
                if (toAdd > 0) {
                    nextFreeze.count += toAdd;
                    grantedFreezes += toAdd;
                }
                nextFreeze.lastGrantStreak = latestSevenMilestone;
                freezeMutated = true;
            }
        }

        if (freezeMutated) {
            nextFreeze.updatedAt = Date.now();
        }

        return {
            usedFreeze,
            resetStreak,
            grantedFreezes,
            frozenDate: usedFreeze ? yesterday : null,
            streakData: nextStreak,
            freezeState: nextFreeze
        };
    }

    function persistBadges() {
        writeStorageJson(BADGES_KEY, badgesState);
    }

    function persistFreeze() {
        writeStorageJson(STREAK_FREEZE_KEY, freezeState);
    }

    function notifySync() {
        if (typeof hooks.onScheduleSync === "function") {
            hooks.onScheduleSync();
        }
    }

    function notifyToast(message) {
        if (!message) return;
        if (typeof hooks.onToast === "function") {
            hooks.onToast(String(message));
            return;
        }
        if (typeof document !== "undefined") {
            const el = document.getElementById("toast");
            if (el) {
                el.textContent = String(message);
                el.classList.remove("hidden");
            }
        }
    }

    function init(userHooks) {
        hooks = userHooks && typeof userHooks === "object" ? Object.assign({}, userHooks) : {};

        const rawBadges = readStorageJson(BADGES_KEY);
        if (rawBadges) {
            badgesState = {
                unlocked: sanitizeUnlockedMap(rawBadges.unlocked),
                updatedAt: Math.max(0, Number(rawBadges.updatedAt) || 0)
            };
        } else {
            badgesState = createDefaultBadgesState();
        }

        const rawFreeze = readStorageJson(STREAK_FREEZE_KEY);
        freezeState = sanitizeFreezeState(rawFreeze);

        if (hooks.containerEl) {
            renderBadgesSection(hooks.containerEl);
        }
    }

    function checkAndNotify(overrideMetrics) {
        const metrics =
            overrideMetrics && typeof overrideMetrics === "object"
                ? overrideMetrics
                : typeof hooks.getMetrics === "function"
                    ? hooks.getMetrics()
                    : {};

        const result = evaluateBadges(metrics, badgesState.unlocked);
        if (result.newlyUnlocked.length > 0) {
            badgesState = {
                unlocked: result.unlocked,
                updatedAt: Date.now()
            };
            persistBadges();

            if (typeof hooks.onLaunchConfetti === "function") {
                hooks.onLaunchConfetti(45);
            }

            if (result.newlyUnlocked.length === 1) {
                const badge = result.newlyUnlocked[0];
                notifyToast(`🏅 Mở khóa huy hiệu mới: ${badge.icon} ${badge.title}!`);
            } else {
                const names = result.newlyUnlocked.map((b) => `${b.icon} ${b.title}`).join(", ");
                notifyToast(`🏅 Mở khóa ${result.newlyUnlocked.length} huy hiệu mới: ${names}!`);
            }

            notifySync();
            if (hooks.containerEl) {
                renderBadgesSection(hooks.containerEl);
            }
        }

        return result;
    }

    function processStreakFreeze(streakData, todayStr) {
        const prevUpdatedAt = freezeState.updatedAt;
        const result = applyStreakFreeze(streakData, freezeState, todayStr);
        freezeState = result.freezeState;

        if (freezeState.updatedAt !== prevUpdatedAt) {
            persistFreeze();
            notifySync();
        }

        if (result.usedFreeze) {
            notifyToast(
                `❄️ Đã dùng 1 Đóng băng chuỗi để bảo vệ chuỗi ${result.streakData.streak} ngày của bạn!`
            );
        } else if (result.grantedFreezes > 0) {
            notifyToast(
                `❄️ Nhận thêm +${result.grantedFreezes} Đóng băng chuỗi! Hiện có ${freezeState.count}/${MAX_FREEZES} lượt.`
            );
        }

        if (hooks.containerEl) {
            renderBadgesSection(hooks.containerEl);
        }

        return result;
    }

    function renderBadgesSection(targetEl) {
        if (typeof document === "undefined") return;
        const container = targetEl || hooks.containerEl;
        if (!container) return;

        const unlockedMap = badgesState.unlocked || {};
        const unlockedCount = Object.keys(unlockedMap).length;

        const frag = document.createDocumentFragment();

        const wrapper = document.createElement("div");
        wrapper.className = "badges-section";

        // Header row: title + counter + Streak Freeze status pill
        const header = document.createElement("div");
        header.className = "badges-section-header";

        const titleWrap = document.createElement("div");
        titleWrap.className = "badges-title-wrap";

        const titleEl = document.createElement("h3");
        titleEl.className = "badges-section-title";
        titleEl.textContent = "🏅 Huy hiệu thành tích";
        titleWrap.appendChild(titleEl);

        const countPill = document.createElement("span");
        countPill.className = "badges-count-pill";
        countPill.textContent = `${unlockedCount}/${BADGE_CATALOG.length}`;
        titleWrap.appendChild(countPill);

        header.appendChild(titleWrap);

        const freezePill = document.createElement("div");
        freezePill.className =
            freezeState.count > 0 ? "streak-freeze-pill has-freeze" : "streak-freeze-pill";
        freezePill.title =
            "Đóng băng chuỗi tự động bảo vệ chuỗi khi bạn lỡ nghỉ đúng 1 ngày (nhận +1 ở chuỗi 3 ngày và mỗi mốc 7 ngày, tối đa 2 lượt).";
        freezePill.setAttribute(
            "aria-label",
            `Đóng băng chuỗi: ${freezeState.count} trên ${MAX_FREEZES} lượt`
        );
        freezePill.textContent = `❄️ ${freezeState.count}/${MAX_FREEZES}`;
        header.appendChild(freezePill);

        wrapper.appendChild(header);

        // Freeze helper subtitle
        const freezeHint = document.createElement("p");
        freezeHint.className = "badges-freeze-hint";
        freezeHint.textContent =
            freezeState.count > 0
                ? `Đang có ${freezeState.count}/${MAX_FREEZES} Đóng băng chuỗi sẵn sàng bảo vệ nếu bạn lỡ nghỉ 1 ngày.`
                : "Đạt chuỗi 3 ngày đầu tiên hoặc mỗi mốc 7 ngày để nhận Đóng băng chuỗi miễn phí (tối đa 2 lượt).";
        wrapper.appendChild(freezeHint);

        // Responsive grid of all 12 badges
        const grid = document.createElement("div");
        grid.className = "badges-grid";

        for (let i = 0; i < BADGE_CATALOG.length; i++) {
            const badge = BADGE_CATALOG[i];
            const unlockedTs = unlockedMap[badge.id];
            const isUnlocked = Number.isFinite(unlockedTs) && unlockedTs > 0;

            const card = document.createElement("div");
            card.className = `badge-card badge-tier-${badge.tier} ${isUnlocked ? "unlocked" : "locked"}`;
            card.dataset.badgeId = badge.id;

            const iconWrap = document.createElement("div");
            iconWrap.className = "badge-icon";
            iconWrap.setAttribute("aria-hidden", "true");
            iconWrap.textContent = badge.icon;
            card.appendChild(iconWrap);

            const body = document.createElement("div");
            body.className = "badge-body";

            const badgeTitle = document.createElement("div");
            badgeTitle.className = "badge-title";
            badgeTitle.textContent = badge.title;
            body.appendChild(badgeTitle);

            const badgeDesc = document.createElement("div");
            badgeDesc.className = "badge-desc";
            badgeDesc.textContent = badge.desc;
            body.appendChild(badgeDesc);

            const metaRow = document.createElement("div");
            metaRow.className = "badge-meta";

            const tierTag = document.createElement("span");
            tierTag.className = `badge-tier-tag tier-${badge.tier}`;
            tierTag.textContent = TIER_LABELS[badge.tier] || badge.tier;
            metaRow.appendChild(tierTag);

            const statusEl = document.createElement("span");
            statusEl.className = "badge-status";
            if (isUnlocked) {
                const dateLabel = formatTimestampDate(unlockedTs);
                statusEl.textContent = dateLabel ? `✓ ${dateLabel}` : "✓ Đã mở khóa";
            } else {
                statusEl.textContent = "🔒 Chưa mở";
            }
            metaRow.appendChild(statusEl);

            body.appendChild(metaRow);
            card.appendChild(body);
            grid.appendChild(card);
        }

        wrapper.appendChild(grid);
        frag.appendChild(wrapper);

        container.textContent = "";
        container.appendChild(frag);
    }

    function getStateForSync() {
        return {
            badges: {
                unlocked: Object.assign({}, badgesState.unlocked),
                updatedAt: badgesState.updatedAt || 0
            },
            streak_freeze: {
                count: freezeState.count,
                usedDates: freezeState.usedDates.slice(),
                lastGrantStreak: freezeState.lastGrantStreak,
                updatedAt: freezeState.updatedAt || 0
            }
        };
    }

    function applyCloudState(cloudBadges, cloudFreeze) {
        let updated = false;

        if (cloudBadges && typeof cloudBadges === "object") {
            const incomingUnlocked = sanitizeUnlockedMap(cloudBadges.unlocked);
            const mergedUnlocked = Object.assign({}, badgesState.unlocked);
            let unlockedChanged = false;

            const ids = Object.keys(incomingUnlocked);
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i];
                const cloudTs = incomingUnlocked[id];
                const localTs = mergedUnlocked[id];
                if (!localTs || cloudTs < localTs) {
                    mergedUnlocked[id] = cloudTs;
                    unlockedChanged = true;
                }
            }

            const cloudUpdatedAt = Math.max(0, Number(cloudBadges.updatedAt) || 0);
            if (unlockedChanged || cloudUpdatedAt > badgesState.updatedAt) {
                badgesState = {
                    unlocked: mergedUnlocked,
                    updatedAt: Math.max(badgesState.updatedAt || 0, cloudUpdatedAt)
                };
                persistBadges();
                updated = true;
            }
        }

        if (cloudFreeze && typeof cloudFreeze === "object" && Object.keys(cloudFreeze).length > 0) {
            const incoming = sanitizeFreezeState(cloudFreeze);
            if (incoming.updatedAt > (freezeState.updatedAt || 0)) {
                freezeState = incoming;
                persistFreeze();
                updated = true;
            }
        }

        if (updated && hooks.containerEl) {
            renderBadgesSection(hooks.containerEl);
        }

        return updated;
    }

    function clearLocalState() {
        removeStorageKey(BADGES_KEY);
        removeStorageKey(STREAK_FREEZE_KEY);
        badgesState = createDefaultBadgesState();
        freezeState = createDefaultFreezeState();
        if (hooks.containerEl) {
            renderBadgesSection(hooks.containerEl);
        }
    }

    function getUnlockedBadges() {
        return Object.assign({}, badgesState.unlocked);
    }

    function getFreezeState() {
        return {
            count: freezeState.count,
            usedDates: freezeState.usedDates.slice(),
            lastGrantStreak: freezeState.lastGrantStreak,
            updatedAt: freezeState.updatedAt
        };
    }

    return {
        BADGES_KEY,
        STREAK_FREEZE_KEY,
        MAX_FREEZES,
        BADGE_CATALOG,
        getLocalDateStr,
        evaluateBadges,
        applyStreakFreeze,
        init,
        checkAndNotify,
        processStreakFreeze,
        renderBadgesSection,
        getUnlockedBadges,
        getFreezeState,
        getStateForSync,
        applyCloudState,
        clearLocalState
    };
});
