(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === "object") {
        root.ToeicStudyPlan = api;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const STUDY_PLAN_KEY = "toeic_study_plan_v1";
    const DAILY_MISSIONS_KEY = "toeic_daily_missions_v1";
    const TARGET_SCORES = [600, 700, 800, 900];
    const DEFAULT_TARGET_SCORE = 700;
    const MIN_DAILY_NEW_WORDS = 10;
    const MAX_DAILY_NEW_WORDS = 60;
    const MIN_DAILY_REVIEW_WORDS = 10;
    const MAX_DAILY_REVIEW_WORDS = 40;
    const MS_PER_DAY = 86400000;
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    const BAND_LOWER_BOUNDS = {
        "500-600": 500,
        "600-700": 600,
        "700-800": 700,
        "800-900": 800
    };

    let hooks = {};
    let planState = createEmptyPlan(DEFAULT_TARGET_SCORE);
    let missionsState = null;
    let draftExamDate = "";
    let draftTargetScore = DEFAULT_TARGET_SCORE;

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

    function formatDisplayDate(dateStr) {
        if (!isValidDateStr(dateStr)) return "";
        const parts = dateStr.split("-");
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }

    function getBandLowerScore(level) {
        if (typeof level !== "string") return 900;
        if (Object.prototype.hasOwnProperty.call(BAND_LOWER_BOUNDS, level)) {
            return BAND_LOWER_BOUNDS[level];
        }
        const match = level.match(/^(\d{3,4})\s*[-–]/);
        if (match) return Number(match[1]);
        return 900;
    }

    function normalizeTargetScore(score) {
        const num = Number(score);
        if (!Number.isFinite(num) || num <= 0) return DEFAULT_TARGET_SCORE;
        return Math.max(600, Math.min(990, Math.round(num)));
    }

    function createEmptyPlan(targetScore) {
        return {
            examDate: null,
            targetScore: normalizeTargetScore(targetScore),
            daysLeft: 1,
            remainingWords: 0,
            dailyNewWords: 20,
            dailyReviewWords: MIN_DAILY_REVIEW_WORDS,
            updatedAt: 0
        };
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

    function cloneObject(obj) {
        if (!obj || typeof obj !== "object") return {};
        return JSON.parse(JSON.stringify(obj));
    }

    /**
     * Pure function: calculates personalized study plan KPIs from exam date & target score.
     */
    function calculateStudyPlan(options) {
        const opts = options && typeof options === "object" ? options : {};
        const today = getLocalDateStr(opts.todayStr);
        const validExamDate = isValidDateStr(opts.examDate) ? opts.examDate : null;
        const targetScore = normalizeTargetScore(opts.targetScore);
        const vocabList = Array.isArray(opts.allVocab) ? opts.allVocab : [];
        const progressMap = opts.progress && typeof opts.progress === "object" ? opts.progress : {};
        const dueSrs = Math.max(0, Number(opts.dueSrsCount) || 0);

        let daysLeft = 1;
        if (validExamDate) {
            const diffMs = parseYmdToUtcMs(validExamDate) - parseYmdToUtcMs(today);
            daysLeft = Math.max(1, Math.ceil(diffMs / MS_PER_DAY));
        }

        let remainingWords = 0;
        for (let i = 0; i < vocabList.length; i++) {
            const item = vocabList[i];
            if (!item || typeof item !== "object") continue;
            const lowerBound = getBandLowerScore(item.level);
            if (lowerBound >= targetScore) continue;
            const status = progressMap[item.id] || progressMap[String(item.id)];
            if (status !== "easy") {
                remainingWords += 1;
            }
        }

        const rawDailyNew = validExamDate
            ? Math.ceil(remainingWords / daysLeft)
            : 20;
        const dailyNewWords = clamp(rawDailyNew, MIN_DAILY_NEW_WORDS, MAX_DAILY_NEW_WORDS);
        const dailyReviewWords = Math.max(
            MIN_DAILY_REVIEW_WORDS,
            Math.min(dueSrs, MAX_DAILY_REVIEW_WORDS)
        );

        return {
            examDate: validExamDate,
            targetScore,
            daysLeft,
            remainingWords,
            dailyNewWords,
            dailyReviewWords,
            updatedAt: Date.now()
        };
    }

    /**
     * Pure function: builds the 3 daily missions for a given local date.
     */
    function createDailyMissions(todayStr, plan, dueSrsCount) {
        const date = getLocalDateStr(todayStr);
        const dailyNew = clamp(
            Number(plan && plan.dailyNewWords) || 20,
            MIN_DAILY_NEW_WORDS,
            MAX_DAILY_NEW_WORDS
        );
        const dueCount = Math.max(0, Number(dueSrsCount) || 0);
        const useSrsReview = dueCount > 0;

        const quests = [
            {
                id: "cards",
                type: "cards",
                icon: "🗂️",
                title: `Học / đánh giá ${dailyNew} thẻ Flashcard`,
                target: dailyNew,
                progress: 0,
                rewardXp: 15,
                claimed: false
            },
            {
                id: "quiz",
                type: "quiz",
                icon: "✍️",
                title: "Hoàn thành 1 bài Test hoặc đúng 10 câu Quiz",
                target: 10,
                progress: 0,
                rewardXp: 20,
                claimed: false
            },
            {
                id: "review_or_audio",
                type: useSrsReview ? "srs_review" : "audio",
                icon: useSrsReview ? "🔁" : "🎧",
                title: useSrsReview
                    ? "Ôn tối thiểu 5 từ đến hạn SRS / Sổ từ sai"
                    : "Nghe phát âm / Podcast 5 từ vựng",
                target: 5,
                progress: 0,
                rewardXp: 15,
                claimed: false
            }
        ];

        return {
            date,
            quests,
            updatedAt: Date.now()
        };
    }

    /**
     * Pure function: claims XP reward for a completed mission (strictly blocks double-claiming).
     */
    function claimMissionReward(state, questId) {
        if (!state || typeof state !== "object" || !Array.isArray(state.quests)) {
            return { claimed: false, rewardXp: 0, nextState: state };
        }

        const idx = state.quests.findIndex((q) => q && q.id === questId);
        if (idx === -1) {
            return { claimed: false, rewardXp: 0, nextState: state };
        }

        const quest = state.quests[idx];
        const progress = Math.max(0, Number(quest.progress) || 0);
        const target = Math.max(1, Number(quest.target) || 1);

        if (quest.claimed === true || progress < target) {
            return { claimed: false, rewardXp: 0, nextState: state };
        }

        const rewardXp = Math.max(0, Number(quest.rewardXp) || 0);
        const nextQuests = state.quests.map((q, i) =>
            i === idx ? Object.assign({}, q, { claimed: true }) : Object.assign({}, q)
        );

        const nextState = Object.assign({}, state, {
            quests: nextQuests,
            updatedAt: Date.now()
        });

        return {
            claimed: true,
            rewardXp,
            nextState
        };
    }

    function readHooksContext() {
        const allVocab = typeof hooks.getAllVocab === "function" ? hooks.getAllVocab() : [];
        const progress = typeof hooks.getProgress === "function" ? hooks.getProgress() : {};
        const dueSrsCount = typeof hooks.getDueSrsCount === "function" ? hooks.getDueSrsCount() : 0;
        return {
            allVocab: Array.isArray(allVocab) ? allVocab : [],
            progress: progress && typeof progress === "object" ? progress : {},
            dueSrsCount: Math.max(0, Number(dueSrsCount) || 0)
        };
    }

    function sanitizeStoredPlan(raw) {
        if (!raw || typeof raw !== "object") {
            return createEmptyPlan(DEFAULT_TARGET_SCORE);
        }
        const examDate = isValidDateStr(raw.examDate) ? raw.examDate : null;
        const targetScore = normalizeTargetScore(raw.targetScore);
        const updatedAt = Math.max(0, Number(raw.updatedAt) || 0);
        const ctx = readHooksContext();

        if (!examDate) {
            return {
                examDate: null,
                targetScore,
                daysLeft: 1,
                remainingWords: calculateStudyPlan({
                    examDate: null,
                    targetScore,
                    allVocab: ctx.allVocab,
                    progress: ctx.progress,
                    dueSrsCount: ctx.dueSrsCount
                }).remainingWords,
                dailyNewWords: clamp(Number(raw.dailyNewWords) || 20, MIN_DAILY_NEW_WORDS, MAX_DAILY_NEW_WORDS),
                dailyReviewWords: clamp(
                    Number(raw.dailyReviewWords) || MIN_DAILY_REVIEW_WORDS,
                    MIN_DAILY_REVIEW_WORDS,
                    MAX_DAILY_REVIEW_WORDS
                ),
                updatedAt
            };
        }

        const calculated = calculateStudyPlan({
            examDate,
            targetScore,
            allVocab: ctx.allVocab,
            progress: ctx.progress,
            dueSrsCount: ctx.dueSrsCount
        });
        calculated.updatedAt = updatedAt;
        return calculated;
    }

    function sanitizeStoredMissions(raw, todayStr) {
        const today = getLocalDateStr(todayStr);
        const ctx = readHooksContext();
        const fresh = createDailyMissions(today, planState, ctx.dueSrsCount);
        fresh.updatedAt = 0;

        if (!raw || typeof raw !== "object" || raw.date !== today || !Array.isArray(raw.quests)) {
            return fresh;
        }

        const byId = new Map();
        for (let i = 0; i < raw.quests.length; i++) {
            const q = raw.quests[i];
            if (q && typeof q.id === "string") {
                byId.set(q.id, q);
            }
        }

        const mergedQuests = fresh.quests.map((baseQuest) => {
            const saved = byId.get(baseQuest.id);
            if (!saved) return baseQuest;

            const target = Math.max(1, Number(saved.target) || baseQuest.target);
            const progress = clamp(Number(saved.progress) || 0, 0, target);
            const claimed = saved.claimed === true;
            const type =
                baseQuest.id === "review_or_audio" &&
                (saved.type === "srs_review" || saved.type === "audio")
                    ? saved.type
                    : baseQuest.type;

            let title = baseQuest.title;
            let icon = baseQuest.icon;
            if (baseQuest.id === "cards") {
                title = `Học / đánh giá ${target} thẻ Flashcard`;
            } else if (baseQuest.id === "review_or_audio") {
                icon = type === "srs_review" ? "🔁" : "🎧";
                title =
                    type === "srs_review"
                        ? "Ôn tối thiểu 5 từ đến hạn SRS / Sổ từ sai"
                        : "Nghe phát âm / Podcast 5 từ vựng";
            }

            return {
                id: baseQuest.id,
                type,
                icon,
                title,
                target,
                progress,
                rewardXp: baseQuest.rewardXp,
                claimed
            };
        });

        return {
            date: today,
            quests: mergedQuests,
            updatedAt: Math.max(0, Number(raw.updatedAt) || 0)
        };
    }

    function ensureTodayMissions() {
        const today = getLocalDateStr();
        if (!missionsState || missionsState.date !== today) {
            const ctx = readHooksContext();
            missionsState = createDailyMissions(today, planState, ctx.dueSrsCount);
            writeStorageJson(DAILY_MISSIONS_KEY, missionsState);
        }
        return missionsState;
    }

    function persistPlan() {
        writeStorageJson(STUDY_PLAN_KEY, planState);
    }

    function persistMissions() {
        writeStorageJson(DAILY_MISSIONS_KEY, missionsState);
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

    function refreshPlanMetrics(preserveUpdatedAt) {
        const ctx = readHooksContext();
        const prevUpdatedAt = planState.updatedAt || 0;
        const recalculated = calculateStudyPlan({
            examDate: planState.examDate,
            targetScore: planState.targetScore,
            allVocab: ctx.allVocab,
            progress: ctx.progress,
            dueSrsCount: ctx.dueSrsCount
        });
        recalculated.updatedAt = preserveUpdatedAt ? prevUpdatedAt : Date.now();
        planState = recalculated;
    }

    function syncCardQuestTargetWithPlan() {
        ensureTodayMissions();
        const cardQuest = missionsState.quests.find((q) => q.id === "cards");
        if (!cardQuest || cardQuest.claimed) return;
        const nextTarget = clamp(planState.dailyNewWords || 20, MIN_DAILY_NEW_WORDS, MAX_DAILY_NEW_WORDS);
        if (cardQuest.target !== nextTarget) {
            cardQuest.target = nextTarget;
            cardQuest.progress = Math.min(cardQuest.progress, nextTarget);
            cardQuest.title = `Học / đánh giá ${nextTarget} thẻ Flashcard`;
            missionsState.updatedAt = Date.now();
            persistMissions();
        }
    }

    function countMissionProgress() {
        const state = ensureTodayMissions();
        let completed = 0;
        let claimable = 0;
        for (let i = 0; i < state.quests.length; i++) {
            const q = state.quests[i];
            const isDone = (Number(q.progress) || 0) >= (Number(q.target) || 1);
            if (isDone) {
                completed += 1;
                if (!q.claimed) claimable += 1;
            }
        }
        return { completed, total: state.quests.length, claimable };
    }

    function openStudyPlanModal() {
        if (typeof hooks.onOpenModal === "function") {
            hooks.onOpenModal();
            return;
        }
        if (typeof document !== "undefined") {
            const modal = document.getElementById("studyPlanModal");
            if (modal) {
                modal.classList.remove("hidden");
                renderModal();
            }
        }
    }

    function handleClaimClick(questId) {
        ensureTodayMissions();
        const result = claimMissionReward(missionsState, questId);
        if (!result.claimed) return result;

        missionsState = result.nextState;
        persistMissions();

        if (typeof hooks.onAddXp === "function" && result.rewardXp > 0) {
            hooks.onAddXp(result.rewardXp, "daily_mission");
        }
        if (typeof hooks.onLaunchConfetti === "function") {
            hooks.onLaunchConfetti(35);
        }
        notifyToast(`🎉 Đã nhận +${result.rewardXp} XP từ nhiệm vụ hằng ngày!`);
        notifySync();
        renderBanner();
        renderModal();
        return result;
    }

    function setStudyPlan(examDate, targetScore) {
        if (!isValidDateStr(examDate)) {
            notifyToast("Vui lòng chọn ngày thi hợp lệ.");
            return null;
        }
        const ctx = readHooksContext();
        planState = calculateStudyPlan({
            examDate,
            targetScore,
            allVocab: ctx.allVocab,
            progress: ctx.progress,
            dueSrsCount: ctx.dueSrsCount
        });
        draftExamDate = planState.examDate || "";
        draftTargetScore = planState.targetScore;
        persistPlan();
        syncCardQuestTargetWithPlan();
        notifySync();
        notifyToast(
            `📅 Đã lưu lộ trình mục tiêu ${planState.targetScore}+ (${planState.dailyNewWords} từ mới/ngày)!`
        );
        renderBanner();
        renderModal();
        return cloneObject(planState);
    }

    function clearStudyPlan() {
        const ctx = readHooksContext();
        const cleared = calculateStudyPlan({
            examDate: null,
            targetScore: planState.targetScore || DEFAULT_TARGET_SCORE,
            allVocab: ctx.allVocab,
            progress: ctx.progress,
            dueSrsCount: ctx.dueSrsCount
        });
        cleared.examDate = null;
        cleared.dailyNewWords = 20;
        cleared.updatedAt = Date.now();
        planState = cleared;
        draftExamDate = "";
        draftTargetScore = planState.targetScore;
        persistPlan();
        syncCardQuestTargetWithPlan();
        notifySync();
        notifyToast("🗑️ Đã xóa lộ trình ngày thi.");
        renderBanner();
        renderModal();
        return cloneObject(planState);
    }

    function init(userHooks) {
        hooks = userHooks && typeof userHooks === "object" ? Object.assign({}, userHooks) : {};
        const storedPlan = readStorageJson(STUDY_PLAN_KEY);
        planState = sanitizeStoredPlan(storedPlan);
        draftExamDate = planState.examDate || "";
        draftTargetScore = planState.targetScore || DEFAULT_TARGET_SCORE;

        const storedMissions = readStorageJson(DAILY_MISSIONS_KEY);
        missionsState = sanitizeStoredMissions(storedMissions, getLocalDateStr());
        if (!storedMissions || storedMissions.date !== missionsState.date) {
            persistMissions();
        }

        renderBanner();
        if (hooks.modalBodyEl) {
            renderModal();
        }
    }

    function trackEvent(type, amount) {
        const state = ensureTodayMissions();
        const delta = Math.max(1, Math.floor(Number(amount) || 1));
        let changed = false;
        let justCompletedQuest = null;

        for (let i = 0; i < state.quests.length; i++) {
            const q = state.quests[i];
            if (!q) continue;

            const prevProgress = Math.max(0, Number(q.progress) || 0);
            const target = Math.max(1, Number(q.target) || 1);
            let nextProgress = prevProgress;

            if (type === "card" && q.id === "cards") {
                nextProgress = Math.min(target, prevProgress + delta);
            } else if (type === "quiz_correct" && q.id === "quiz") {
                nextProgress = Math.min(target, prevProgress + delta);
            } else if (type === "quiz_complete" && q.id === "quiz") {
                nextProgress = target;
            } else if (type === "srs_review" && q.id === "review_or_audio") {
                nextProgress = Math.min(target, prevProgress + delta);
            } else if (type === "audio" && q.id === "review_or_audio" && q.type === "audio") {
                nextProgress = Math.min(target, prevProgress + delta);
            }

            if (nextProgress !== prevProgress) {
                q.progress = nextProgress;
                changed = true;
                if (prevProgress < target && nextProgress >= target && !q.claimed) {
                    justCompletedQuest = q;
                }
            }
        }

        if (type === "card" && planState.examDate) {
            refreshPlanMetrics(true);
            persistPlan();
        }

        if (changed) {
            state.updatedAt = Date.now();
            persistMissions();
            notifySync();
            renderBanner();
            renderModal();
            if (justCompletedQuest) {
                notifyToast(
                    `🎯 Hoàn thành nhiệm vụ! Mở Lộ trình để nhận +${justCompletedQuest.rewardXp} XP.`
                );
            }
        }

        return changed;
    }

    function getStateForSync() {
        ensureTodayMissions();
        return {
            study_plan: {
                examDate: planState.examDate,
                targetScore: planState.targetScore,
                dailyNewWords: planState.dailyNewWords,
                dailyReviewWords: planState.dailyReviewWords,
                updatedAt: planState.updatedAt || 0
            },
            daily_missions: cloneObject(missionsState)
        };
    }

    function applyCloudState(cloudPlan, cloudMissions) {
        let updated = false;

        if (cloudPlan && typeof cloudPlan === "object" && Object.keys(cloudPlan).length > 0) {
            const cloudTs = Math.max(0, Number(cloudPlan.updatedAt) || 0);
            const localTs = Math.max(0, Number(planState.updatedAt) || 0);

            if (cloudTs > localTs) {
                const hasExamDateProp = Object.prototype.hasOwnProperty.call(cloudPlan, "examDate");
                const incomingExamDate =
                    hasExamDateProp && cloudPlan.examDate === null
                        ? null
                        : isValidDateStr(cloudPlan.examDate)
                            ? cloudPlan.examDate
                            : null;

                const sanitized = sanitizeStoredPlan({
                    examDate: incomingExamDate,
                    targetScore: cloudPlan.targetScore || planState.targetScore,
                    dailyNewWords: cloudPlan.dailyNewWords,
                    dailyReviewWords: cloudPlan.dailyReviewWords,
                    updatedAt: cloudTs
                });
                planState = sanitized;
                draftExamDate = planState.examDate || "";
                draftTargetScore = planState.targetScore;
                persistPlan();
                updated = true;
            }
        }

        const today = getLocalDateStr();
        ensureTodayMissions();

        if (
            cloudMissions &&
            typeof cloudMissions === "object" &&
            cloudMissions.date === today &&
            Array.isArray(cloudMissions.quests)
        ) {
            const cloudTs = Math.max(0, Number(cloudMissions.updatedAt) || 0);
            const localTs = Math.max(0, Number(missionsState.updatedAt) || 0);

            if (cloudTs > localTs || localTs === 0) {
                const cloudNormalized = sanitizeStoredMissions(cloudMissions, today);
                const localById = new Map(missionsState.quests.map((q) => [q.id, q]));

                const mergedQuests = cloudNormalized.quests.map((cq) => {
                    const lq = localById.get(cq.id);
                    if (!lq) return cq;
                    const target = cq.target;
                    return Object.assign({}, cq, {
                        progress: Math.min(target, Math.max(Number(lq.progress) || 0, Number(cq.progress) || 0)),
                        claimed: Boolean(lq.claimed || cq.claimed)
                    });
                });

                missionsState = {
                    date: today,
                    quests: mergedQuests,
                    updatedAt: Math.max(cloudTs, localTs)
                };
                persistMissions();
                updated = true;
            }
        }

        if (updated) {
            renderBanner();
            renderModal();
        }
        return updated;
    }

    function clearLocalState() {
        removeStorageKey(STUDY_PLAN_KEY);
        removeStorageKey(DAILY_MISSIONS_KEY);
        planState = createEmptyPlan(DEFAULT_TARGET_SCORE);
        draftExamDate = "";
        draftTargetScore = DEFAULT_TARGET_SCORE;
        const ctx = readHooksContext();
        missionsState = createDailyMissions(getLocalDateStr(), planState, ctx.dueSrsCount);
        missionsState.updatedAt = 0;
        renderBanner();
        renderModal();
    }

    function renderBanner(targetEl) {
        if (typeof document === "undefined") return;
        const container = targetEl || hooks.bannerEl;
        if (!container) return;

        ensureTodayMissions();
        if (planState.examDate) {
            refreshPlanMetrics(true);
        }

        const missionStats = countMissionProgress();
        const frag = document.createDocumentFragment();

        const bar = document.createElement("div");
        bar.className = "study-plan-banner";

        const left = document.createElement("div");
        left.className = "sp-banner-left";

        const countdownPill = document.createElement("span");
        countdownPill.className = "sp-banner-countdown";
        if (planState.examDate) {
            countdownPill.textContent = `📅 Còn ${planState.daysLeft} ngày · Mục tiêu ${planState.targetScore}+`;
        } else {
            countdownPill.textContent = "📅 Chưa đặt ngày thi TOEIC";
        }
        left.appendChild(countdownPill);

        const meta = document.createElement("span");
        meta.className = "sp-banner-meta";
        if (planState.examDate) {
            meta.textContent = `KPI: ${planState.dailyNewWords} từ mới / ${planState.dailyReviewWords} từ ôn`;
        } else {
            meta.textContent = "Đặt lịch để tự tính KPI mỗi ngày";
        }
        left.appendChild(meta);

        bar.appendChild(left);

        const right = document.createElement("div");
        right.className = "sp-banner-right";

        const missionPill = document.createElement("span");
        missionPill.className =
            missionStats.claimable > 0
                ? "sp-banner-missions has-reward"
                : "sp-banner-missions";
        missionPill.textContent =
            missionStats.claimable > 0
                ? `🎁 Nhiệm vụ ${missionStats.completed}/${missionStats.total} (+XP)`
                : `🎯 Nhiệm vụ ${missionStats.completed}/${missionStats.total}`;
        right.appendChild(missionPill);

        const actionBtn = document.createElement("button");
        actionBtn.type = "button";
        actionBtn.className = "sp-banner-btn";
        actionBtn.textContent = planState.examDate ? "Chi tiết" : "Thiết lập";
        actionBtn.setAttribute("aria-label", "Mở lộ trình thi và nhiệm vụ hằng ngày");
        actionBtn.addEventListener("click", openStudyPlanModal);
        right.appendChild(actionBtn);

        bar.appendChild(right);
        frag.appendChild(bar);

        container.textContent = "";
        container.appendChild(frag);
    }

    function createKpiCard(label, valueText, accentClass) {
        const card = document.createElement("div");
        card.className = accentClass ? `sp-kpi-card ${accentClass}` : "sp-kpi-card";

        const valEl = document.createElement("div");
        valEl.className = "sp-kpi-value";
        valEl.textContent = valueText;
        card.appendChild(valEl);

        const lblEl = document.createElement("div");
        lblEl.className = "sp-kpi-label";
        lblEl.textContent = label;
        card.appendChild(lblEl);

        return card;
    }

    function renderModal(targetEl) {
        if (typeof document === "undefined") return;
        const container = targetEl || hooks.modalBodyEl;
        if (!container) return;

        ensureTodayMissions();
        const ctx = readHooksContext();
        const today = getLocalDateStr();
        const defaultSuggestedDate = shiftDateStr(today, 30);

        if (!draftExamDate && planState.examDate) {
            draftExamDate = planState.examDate;
        }
        const effectiveDate = isValidDateStr(draftExamDate)
            ? draftExamDate
            : planState.examDate || defaultSuggestedDate;
        const effectiveTarget = normalizeTargetScore(draftTargetScore || planState.targetScore);

        const preview = calculateStudyPlan({
            examDate: effectiveDate,
            targetScore: effectiveTarget,
            allVocab: ctx.allVocab,
            progress: ctx.progress,
            dueSrsCount: ctx.dueSrsCount,
            todayStr: today
        });

        const frag = document.createDocumentFragment();

        // --- Section 1: Exam-Date Study Plan ---
        const planSection = document.createElement("section");
        planSection.className = "sp-modal-section";

        const planTitle = document.createElement("h3");
        planTitle.className = "sp-section-title";
        planTitle.textContent = "📅 Lộ trình theo ngày thi TOEIC";
        planSection.appendChild(planTitle);

        const formGrid = document.createElement("div");
        formGrid.className = "sp-form-grid";

        // Date field
        const dateField = document.createElement("div");
        dateField.className = "sp-field";
        const dateLabel = document.createElement("label");
        dateLabel.setAttribute("for", "spExamDateInput");
        dateLabel.textContent = "Ngày thi dự kiến";
        dateField.appendChild(dateLabel);

        const dateInput = document.createElement("input");
        dateInput.id = "spExamDateInput";
        dateInput.type = "date";
        dateInput.className = "sp-date-input";
        dateInput.min = today;
        dateInput.value = effectiveDate;
        dateField.appendChild(dateInput);
        formGrid.appendChild(dateField);

        // Target score picker (600 | 700 | 800 | 900)
        const scoreField = document.createElement("div");
        scoreField.className = "sp-field";
        const scoreLabel = document.createElement("span");
        scoreLabel.className = "sp-field-label";
        scoreLabel.textContent = "Điểm mục tiêu";
        scoreField.appendChild(scoreLabel);

        const scoreGroup = document.createElement("div");
        scoreGroup.className = "sp-score-group";
        scoreGroup.setAttribute("role", "radiogroup");
        scoreGroup.setAttribute("aria-label", "Chọn điểm mục tiêu TOEIC");

        const scoreButtons = [];
        for (let i = 0; i < TARGET_SCORES.length; i++) {
            const score = TARGET_SCORES[i];
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = score === effectiveTarget ? "sp-score-btn active" : "sp-score-btn";
            btn.textContent = `${score}+`;
            btn.setAttribute("role", "radio");
            btn.setAttribute("aria-checked", String(score === effectiveTarget));
            btn.dataset.score = String(score);
            scoreButtons.push(btn);
            scoreGroup.appendChild(btn);
        }
        scoreField.appendChild(scoreGroup);
        formGrid.appendChild(scoreField);
        planSection.appendChild(formGrid);

        // Live KPI Preview Grid
        const kpiGrid = document.createElement("div");
        kpiGrid.className = "sp-kpi-grid";

        function populateKpiPreview(kpiData) {
            kpiGrid.textContent = "";
            kpiGrid.appendChild(
                createKpiCard("Số ngày còn lại", `${kpiData.daysLeft} ngày`, "sp-kpi-days")
            );
            kpiGrid.appendChild(
                createKpiCard("Từ cần chinh phục", `${kpiData.remainingWords} từ`, "sp-kpi-remaining")
            );
            kpiGrid.appendChild(
                createKpiCard("Từ mới / ngày", `${kpiData.dailyNewWords} từ`, "sp-kpi-new")
            );
            kpiGrid.appendChild(
                createKpiCard("Từ ôn tập / ngày", `${kpiData.dailyReviewWords} từ`, "sp-kpi-review")
            );
        }

        populateKpiPreview(preview);
        planSection.appendChild(kpiGrid);

        const updateLivePreview = () => {
            const nextDate = dateInput.value;
            draftExamDate = nextDate;
            const liveCtx = readHooksContext();
            const nextPreview = calculateStudyPlan({
                examDate: nextDate,
                targetScore: draftTargetScore,
                allVocab: liveCtx.allVocab,
                progress: liveCtx.progress,
                dueSrsCount: liveCtx.dueSrsCount
            });
            populateKpiPreview(nextPreview);
        };

        dateInput.addEventListener("change", updateLivePreview);
        dateInput.addEventListener("input", updateLivePreview);

        for (let i = 0; i < scoreButtons.length; i++) {
            const btn = scoreButtons[i];
            btn.addEventListener("click", () => {
                draftTargetScore = Number(btn.dataset.score) || DEFAULT_TARGET_SCORE;
                for (let j = 0; j < scoreButtons.length; j++) {
                    const isActive = scoreButtons[j] === btn;
                    scoreButtons[j].classList.toggle("active", isActive);
                    scoreButtons[j].setAttribute("aria-checked", String(isActive));
                }
                updateLivePreview();
            });
        }

        // Action buttons
        const actionsRow = document.createElement("div");
        actionsRow.className = "sp-form-actions";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn-primary sp-save-btn";
        saveBtn.textContent = planState.examDate ? "Cập nhật lộ trình" : "Lưu lộ trình";
        saveBtn.addEventListener("click", () => {
            setStudyPlan(dateInput.value, draftTargetScore);
        });
        actionsRow.appendChild(saveBtn);

        if (planState.examDate) {
            const clearBtn = document.createElement("button");
            clearBtn.type = "button";
            clearBtn.className = "btn-secondary sp-clear-btn";
            clearBtn.textContent = "Xóa lộ trình";
            clearBtn.addEventListener("click", () => {
                clearStudyPlan();
            });
            actionsRow.appendChild(clearBtn);
        }

        planSection.appendChild(actionsRow);

        if (planState.examDate) {
            const statusNote = document.createElement("p");
            statusNote.className = "sp-plan-note";
            statusNote.textContent = `Đang áp dụng lộ trình thi ngày ${formatDisplayDate(planState.examDate)} · Mục tiêu ${planState.targetScore}+ TOEIC.`;
            planSection.appendChild(statusNote);
        }

        frag.appendChild(planSection);

        // --- Section 2: 3 Daily Missions ---
        const missionsSection = document.createElement("section");
        missionsSection.className = "sp-modal-section";

        const missionHeader = document.createElement("div");
        missionHeader.className = "sp-section-header";

        const missionsTitle = document.createElement("h3");
        missionsTitle.className = "sp-section-title";
        missionsTitle.textContent = "🎯 Nhiệm vụ hằng ngày";
        missionHeader.appendChild(missionsTitle);

        const dateBadge = document.createElement("span");
        dateBadge.className = "sp-date-badge";
        dateBadge.textContent = formatDisplayDate(missionsState.date);
        missionHeader.appendChild(dateBadge);

        missionsSection.appendChild(missionHeader);

        const missionsList = document.createElement("div");
        missionsList.className = "sp-missions-list";

        for (let i = 0; i < missionsState.quests.length; i++) {
            const q = missionsState.quests[i];
            const progress = Math.max(0, Number(q.progress) || 0);
            const target = Math.max(1, Number(q.target) || 1);
            const pct = Math.min(100, Math.round((progress / target) * 100));
            const isCompleted = progress >= target;
            const isClaimed = q.claimed === true;

            const card = document.createElement("div");
            card.className = "sp-mission-card";
            if (isCompleted) card.classList.add("completed");
            if (isClaimed) card.classList.add("claimed");

            const topRow = document.createElement("div");
            topRow.className = "sp-mission-top";

            const info = document.createElement("div");
            info.className = "sp-mission-info";

            const iconEl = document.createElement("span");
            iconEl.className = "sp-mission-icon";
            iconEl.setAttribute("aria-hidden", "true");
            iconEl.textContent = q.icon || "🎯";
            info.appendChild(iconEl);

            const textWrap = document.createElement("div");
            textWrap.className = "sp-mission-text";

            const titleEl = document.createElement("div");
            titleEl.className = "sp-mission-title";
            titleEl.textContent = q.title;
            textWrap.appendChild(titleEl);

            const progressText = document.createElement("div");
            progressText.className = "sp-mission-counter";
            progressText.textContent = `Tiến độ: ${Math.min(progress, target)}/${target}`;
            textWrap.appendChild(progressText);

            info.appendChild(textWrap);
            topRow.appendChild(info);

            const claimBtn = document.createElement("button");
            claimBtn.type = "button";
            claimBtn.className = "sp-claim-btn";
            if (isClaimed) {
                claimBtn.textContent = "✓ Đã nhận";
                claimBtn.disabled = true;
                claimBtn.classList.add("is-claimed");
            } else if (isCompleted) {
                claimBtn.textContent = `Nhận +${q.rewardXp} XP`;
                claimBtn.disabled = false;
                claimBtn.classList.add("is-ready");
                claimBtn.addEventListener("click", () => handleClaimClick(q.id));
            } else {
                claimBtn.textContent = `+${q.rewardXp} XP`;
                claimBtn.disabled = true;
            }
            topRow.appendChild(claimBtn);
            card.appendChild(topRow);

            const barTrack = document.createElement("div");
            barTrack.className = "sp-mission-progress-bar";
            barTrack.setAttribute("role", "progressbar");
            barTrack.setAttribute("aria-valuenow", String(Math.min(progress, target)));
            barTrack.setAttribute("aria-valuemin", "0");
            barTrack.setAttribute("aria-valuemax", String(target));

            const barFill = document.createElement("div");
            barFill.className = "sp-mission-progress-fill";
            barFill.style.width = `${pct}%`;
            barTrack.appendChild(barFill);

            card.appendChild(barTrack);
            missionsList.appendChild(card);
        }

        missionsSection.appendChild(missionsList);
        frag.appendChild(missionsSection);

        container.textContent = "";
        container.appendChild(frag);
    }

    function getPlan() {
        return cloneObject(planState);
    }

    function getMissions() {
        ensureTodayMissions();
        return cloneObject(missionsState);
    }

    return {
        STUDY_PLAN_KEY,
        DAILY_MISSIONS_KEY,
        TARGET_SCORES,
        getLocalDateStr,
        calculateStudyPlan,
        createDailyMissions,
        claimMissionReward,
        init,
        trackEvent,
        claimQuest: handleClaimClick,
        setStudyPlan,
        clearStudyPlan,
        getPlan,
        getMissions,
        getStateForSync,
        applyCloudState,
        clearLocalState,
        renderBanner,
        renderModal
    };
});
