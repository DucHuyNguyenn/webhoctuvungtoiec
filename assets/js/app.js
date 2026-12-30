const SESSION_SIZE = 40;
const BANDS = ["500-600", "600-700", "700-800", "800-900"];

const STORAGE_KEY = "toeic_progress_v1";
const THEME_KEY = "toeic_theme_v1";
const SESSIONS_KEY = "toeic_sessions_v2";
const WRONG_KEY = "toeic_wrong_words_v1";
const CUSTOM_WORDS_KEY = "toeic_custom_words_v1";
const HISTORY_KEY = "toeic_session_history_v1";
const AUTH_TOKEN_KEY = "toeic_auth_token_v1";
const ACCENT_KEY = "toeic_accent_v1";
const STREAK_KEY = "toeic_streak_v1";
const SKIPPED_KEY = "toeic_skipped_v1";
const DAILY_LOG_KEY = "toeic_daily_log_v1";
const XP_KEY = "toeic_xp_v1";
const STARRED_KEY = "toeic_starred_v1";
const NOTES_KEY = "toeic_notes_v1";
const BLITZ_BEST_KEY = "toeic_blitz_best_v1";
const SRS_KEY = "toeic_srs_v1";
const SYNC_OWNER_KEY = "toeic_sync_owner_v1";
const SYNC_TS_KEY = "toeic_sync_ts_v1";
const DAILY_GOAL_KEY = "toeic_daily_goal_v1";
const HAPTICS_KEY = "toeic_haptics_v1";

const VALID_DAILY_GOALS = [10, 20, 30, 50];
let dailyGoal = (() => {
    try {
        const saved = Number(localStorage.getItem(DAILY_GOAL_KEY) || 20);
        return VALID_DAILY_GOALS.includes(saved) ? saved : 20;
    } catch {
        return 20;
    }
})();
let hapticsEnabled = (() => {
    try {
        return localStorage.getItem(HAPTICS_KEY) !== "0";
    } catch {
        return true;
    }
})();

// --- MOBILE-NATIVE PWA HELPERS (Haptics, Wake Lock, MediaSession) ---
let activeWakeLock = null;
let hasLocalDirtySync = false;

function hapticFeedback(pattern = 10, kind = "light") {
    if (!hapticsEnabled) return;
    const inferredKind =
        kind !== "light"
            ? kind
            : Array.isArray(pattern)
                ? (pattern.length >= 3 && pattern[0] >= 25 ? "error" : "success")
                : (Number(pattern) >= 16 ? "medium" : "light");

    if (window.TOEICNative && typeof window.TOEICNative.haptic === "function") {
        window.TOEICNative.haptic(inferredKind, pattern);
        return;
    }
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    try {
        navigator.vibrate(pattern);
    } catch {}
}

function shouldKeepScreenAwake() {
    return Boolean(isAutoPlaying || isPodcastPlaying || isBlitzActive);
}

async function syncWakeLockState() {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator) || !navigator.wakeLock) return;
    if (shouldKeepScreenAwake() && document.visibilityState === "visible") {
        if (activeWakeLock && !activeWakeLock.released) return;
        try {
            const sentinel = await navigator.wakeLock.request("screen");
            activeWakeLock = sentinel;
            sentinel.addEventListener("release", () => {
                if (activeWakeLock === sentinel) activeWakeLock = null;
            });
        } catch {}
    } else if (activeWakeLock) {
        try {
            await activeWakeLock.release();
        } catch {}
        activeWakeLock = null;
    }
}

document.addEventListener("visibilitychange", () => {
    syncWakeLockState();
});

function updatePodcastMediaSession(wordObj, playing = true) {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !navigator.mediaSession) return;
    try {
        if (wordObj && typeof MediaMetadata === "function") {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: wordObj.word || "TOEIC Master",
                artist: wordObj.meaning || "TOEIC Podcast",
                album: `TOEIC ${wordObj.level || currentBand}${wordObj.ipa ? " · " + wordObj.ipa : ""}`,
                artwork: [
                    { src: "assets/icons/icon-192.png", sizes: "192x192", type: "image/png" },
                    { src: "assets/icons/icon-512.png", sizes: "512x512", type: "image/png" }
                ]
            });
        }
        navigator.mediaSession.playbackState = playing ? "playing" : "paused";
        navigator.mediaSession.setActionHandler("play", () => {
            if (!isPodcastPlaying) startPodcast();
        });
        navigator.mediaSession.setActionHandler("pause", () => {
            pausePodcast();
        });
        navigator.mediaSession.setActionHandler("previoustrack", () => {
            if (podcastPrevBtn) podcastPrevBtn.click();
        });
        navigator.mediaSession.setActionHandler("nexttrack", () => {
            if (podcastNextBtn) podcastNextBtn.click();
        });
    } catch {}
}

function clearPodcastMediaSession() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !navigator.mediaSession) return;
    try {
        navigator.mediaSession.playbackState = "none";
        navigator.mediaSession.metadata = null;
    } catch {}
}

function applyPwaShortcutAction() {
    try {
        const params = new URLSearchParams(window.location.search);
        const action = (params.get("action") || "").toLowerCase();
        if (!action) return;

        if (action === "srs_due") {
            switchTab("study");
            if (getDueSrsWords().length > 0) startSrsDueReview();
        } else if (action === "blitz") {
            switchTab("test");
            setQuizMode("blitz");
        } else if (action === "wrong") {
            switchTab("wrong");
        } else if (action === "podcast") {
            switchTab("study");
            if (openPodcastBtn) openPodcastBtn.click();
        } else if (action === "test") {
            switchTab("test");
        } else if (action === "profile") {
            switchTab("profile");
        }

        // Dọn query param sau khi điều hướng để reload không lặp lại hành động
        params.delete("action");
        const nextQuery = params.toString();
        const nextUrl = window.location.pathname + (nextQuery ? `?${nextQuery}` : "") + window.location.hash;
        window.history.replaceState({}, "", nextUrl);
    } catch {}
}

const XP_LEVELS = [
    { level: 1, title: "Tân binh", minXp: 0 },
    { level: 2, title: "Thực tập sinh", minXp: 100 },
    { level: 3, title: "Nhân viên", minXp: 300 },
    { level: 4, title: "Trưởng phòng", minXp: 700 },
    { level: 5, title: "Giám đốc", minXp: 1400 },
    { level: 6, title: "TOEIC Master 900+", minXp: 2500 }
];

let allVocab = [];
let vocabById = new Map();
let dbMode = "loading"; // "postgresql" | "local"
let currentUser = null;
let presenceTimer = null;
const presenceSessionKey = (() => {
    try {
        let key = sessionStorage.getItem("toeic_presence_key");
        if (!key) {
            key = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
            sessionStorage.setItem("toeic_presence_key", key);
        }
        return key;
    } catch {
        return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
})();
let currentBand = "500-600";
let activeTab = "study"; // "study" | "test" | "wrong" | "history"
let practiceSource = "session"; // "session" | "wrong" | "history" | "starred" | "srs_due"

// Phiên 40 từ đồng bộ cho từng level: { [band]: number[] }
let sessionsByBand = safeLoadJSON(SESSIONS_KEY, {});
let progress = safeLoadJSON(STORAGE_KEY, {});
let srsSchedule = (() => {
    const raw = safeLoadJSON(SRS_KEY, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
})();
// Danh sách từ làm sai: { [wordId]: { id, wrongCount, addedAt } }
let wrongWords = safeLoadJSON(WRONG_KEY, {});
let wrongFilter = "all";

// Lịch sử phiên học: [{ id, title, band, word_ids, word_count, best_score, created_at }]
let sessionHistory = safeLoadJSON(HISTORY_KEY, []);
let historyFilter = "all";
let activeHistorySession = null;
let currentSessionRecordIdByBand = {};

// Biến cho Flashcard
let currentSessionWords = [];
let studyQueue = [];
let currentIndex = 0;

// Biến cho bài Test
let quizList = [];
let quizIndex = 0;
let quizScore = 0;
let isAnswering = false;
let quizAutoTimer = null;
let sessionMissedWords = [];
let quizMode = "mcq"; // "mcq" | "dictation" | "cloze" | "matching"
let dictationRevealCount = 1;

// Trạng thái Matching mode
let matchingPool = [];
let matchingOffset = 0;
let matchingPairs = [];
let matchingSelectedLeft = null;
let matchingSelectedRight = null;
let matchingMatchedCount = 0;
let matchingMistakes = 0;
let matchingSeconds = 0;
let matchingTimerInterval = null;
let matchingLocked = false;

// Phát âm, bỏ qua từ, auto-play, nhật ký học & chuỗi ngày học
let currentAccent = localStorage.getItem(ACCENT_KEY) === "uk" ? "uk" : "us";
let streakData = loadStreakData();
let skippedIds = new Set(
    safeLoadJSON(SKIPPED_KEY, [])
        .map(Number)
        .filter(id => !Number.isNaN(id))
);
let dailyLog = safeLoadJSON(DAILY_LOG_KEY, {});
let isAutoPlaying = false;
let autoPlayTimer = null;
let autoPlayToken = 0;
let activeDictTab = "search";

// XP, Leaderboard, Starred, Notes, Podcast & Blitz State
let userXp = Math.max(0, Number(safeLoadJSON(XP_KEY, 0)) || 0);
let pendingXpDelta = 0;
let xpSyncTimer = null;

let starredIds = new Set(
    safeLoadJSON(STARRED_KEY, [])
        .map(Number)
        .filter(id => !Number.isNaN(id))
);
let wordNotes = (() => {
    const raw = safeLoadJSON(NOTES_KEY, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
})();

let isPodcastPlaying = false;
let podcastIndex = 0;
let podcastSpeed = 1.0;
let podcastRepeat = 1;
let podcastTimer = null;
let podcastToken = 0;

let blitzBest = Math.max(0, Number(safeLoadJSON(BLITZ_BEST_KEY, 0)) || 0);
let blitzSecondsLeft = 60;
let blitzTimerInterval = null;
let blitzCombo = 0;
let blitzCorrectCount = 0;
let blitzAnsweredCount = 0;
let isBlitzActive = false;

// DOM Elements
const bandBtns = document.querySelectorAll(".band-btn");
const tabStudy = document.getElementById("tabStudy");
const tabTest = document.getElementById("tabTest");
const tabWrong = document.getElementById("tabWrong");
const tabHistory = document.getElementById("tabHistory");
const tabProfile = document.getElementById("tabProfile");
const wrongTabBadge = document.getElementById("wrongTabBadge");
const historyTabBadge = document.getElementById("historyTabBadge");

const studyView = document.getElementById("studyView");
const testView = document.getElementById("testView");
const wrongView = document.getElementById("wrongView");
const historyView = document.getElementById("historyView");
const profileView = document.getElementById("profileView");

// Auth Header DOM
const openLoginLink = document.getElementById("openLoginLink");
const adminPortalLink = document.getElementById("adminPortalLink");
const userChip = document.getElementById("userChip");
const userAvatar = document.getElementById("userAvatar");
const userChipName = document.getElementById("userChipName");
const userRoleTag = document.getElementById("userRoleTag");
const logoutBtn = document.getElementById("logoutBtn");

const historyListEl = document.getElementById("historyList");
const historyEmptyEl = document.getElementById("historyEmpty");
const historyCountPill = document.getElementById("historyCountPill");
const historyCoverageText = document.getElementById("historyCoverageText");
const historyCoveragePct = document.getElementById("historyCoveragePct");
const historyCoverageBar = document.getElementById("historyCoverageBar");

const sessionBar = document.getElementById("sessionBar");
const sessionLabel = document.getElementById("sessionLabel");
const newSessionBtn = document.getElementById("newSessionBtn");
const exitWrongPracticeBtn = document.getElementById("exitWrongPracticeBtn");

const cardContainer = document.getElementById("cardContainer");
const flashcard = document.getElementById("flashcard");
const cardPos = document.getElementById("cardPos");
const cardLevelTag = document.getElementById("cardLevelTag");
const wordStatus = document.getElementById("wordStatus");
const cardWord = document.getElementById("cardWord");
const cardBackWord = document.getElementById("cardBackWord");
const cardIpa = document.getElementById("cardIpa");
const cardMeaning = document.getElementById("cardMeaning");
const cardExample = document.getElementById("cardExample");
const cardImageWrap = document.getElementById("cardImageWrap");
const cardImage = document.getElementById("cardImage");
const studyCounter = document.getElementById("studyCounter");
const masteredCount = document.getElementById("masteredCount");
const studyProgressBar = document.getElementById("studyProgressBar");
const streakBadge = document.getElementById("streakBadge");
const accentToggleBtn = document.getElementById("accentToggleBtn");
const slowAudioBtn = document.getElementById("slowAudioBtn");
const skipWordBtn = document.getElementById("skipWordBtn");
const autoPlayBtn = document.getElementById("autoPlayBtn");
const autoPlayDefaultHTML = autoPlayBtn ? autoPlayBtn.innerHTML : "▶ Tự động phát";
const totalMasteredText = document.getElementById("totalMasteredText");
const dbStatusBadge = document.getElementById("dbStatusBadge");
const cloudSyncPill = document.getElementById("cloudSyncPill");

// Real SM-2 SRS Due Banner & Interval Preview DOM
const srsDueBanner = document.getElementById("srsDueBanner");
const srsDueCountText = document.getElementById("srsDueCountText");
const startSrsDueBtn = document.getElementById("startSrsDueBtn");
const srsSubForget = document.getElementById("srsSubForget");
const srsSubHard = document.getElementById("srsSubHard");
const srsSubEasy = document.getElementById("srsSubEasy");

// Quick Search Dictionary & Skipped Manager Modal DOM
const quickDictBtn = document.getElementById("quickDictBtn");
const quickDictModal = document.getElementById("quickDictModal");
const closeQuickDictBtn = document.getElementById("closeQuickDictBtn");
const dictTabSearch = document.getElementById("dictTabSearch");
const dictTabSkipped = document.getElementById("dictTabSkipped");
const dictPanelSearch = document.getElementById("dictPanelSearch");
const dictPanelSkipped = document.getElementById("dictPanelSkipped");
const quickDictInput = document.getElementById("quickDictInput");
const quickDictList = document.getElementById("quickDictList");
const skippedWordsList = document.getElementById("skippedWordsList");
const skippedCountBadge = document.getElementById("skippedCountBadge");
const restoreAllSkippedBtn = document.getElementById("restoreAllSkippedBtn");

// XP & Leaderboard Modal DOM
const headerXpText = document.getElementById("headerXpText");
const openLeaderboardBtn = document.getElementById("openLeaderboardBtn");
const leaderboardModal = document.getElementById("leaderboardModal");
const closeLeaderboardBtn = document.getElementById("closeLeaderboardBtn");
const lbMyLevel = document.getElementById("lbMyLevel");
const lbMyXp = document.getElementById("lbMyXp");
const lbMyRank = document.getElementById("lbMyRank");
const lbMyXpBar = document.getElementById("lbMyXpBar");
const lbNextLevelText = document.getElementById("lbNextLevelText");
const leaderboardList = document.getElementById("leaderboardList");

// Starred Words & Card Notes DOM
const starWordBtn = document.getElementById("starWordBtn");
const cardNoteToggleBtn = document.getElementById("cardNoteToggleBtn");
const cardNoteBox = document.getElementById("cardNoteBox");
const cardNoteInput = document.getElementById("cardNoteInput");
const dictTabStarred = document.getElementById("dictTabStarred");
const dictPanelStarred = document.getElementById("dictPanelStarred");
const starredCountBadge = document.getElementById("starredCountBadge");
const starredWordsList = document.getElementById("starredWordsList");
const studyStarredBtn = document.getElementById("studyStarredBtn");
const testStarredBtn = document.getElementById("testStarredBtn");

// TOEIC Audio Podcast Mini-Player DOM
const openPodcastBtn = document.getElementById("openPodcastBtn");
const podcastBar = document.getElementById("podcastBar");
const podcastWord = document.getElementById("podcastWord");
const podcastMeaning = document.getElementById("podcastMeaning");
const podcastPrevBtn = document.getElementById("podcastPrevBtn");
const podcastPlayPauseBtn = document.getElementById("podcastPlayPauseBtn");
const podcastNextBtn = document.getElementById("podcastNextBtn");
const podcastSpeedBtn = document.getElementById("podcastSpeedBtn");
const podcastRepeatBtn = document.getElementById("podcastRepeatBtn");
const podcastCloseBtn = document.getElementById("podcastCloseBtn");

// Speed Run Blitz DOM
const quizModeBlitz = document.getElementById("quizModeBlitz");
const blitzBar = document.getElementById("blitzBar");
const blitzTimerEl = document.getElementById("blitzTimer");
const blitzComboEl = document.getElementById("blitzCombo");
const blitzBestEl = document.getElementById("blitzBest");

// SRS Summary & 28-Day Activity Heatmap DOM
const srsStatTotal = document.getElementById("srsStatTotal");
const srsStatStudied = document.getElementById("srsStatStudied");
const srsStatMastered = document.getElementById("srsStatMastered");
const srsStatDue = document.getElementById("srsStatDue");
const heatmapTotalPill = document.getElementById("heatmapTotalPill");
const activityHeatmap = document.getElementById("activityHeatmap");

// Add Word Modal DOM
const openAddWordBtn = document.getElementById("openAddWordBtn");
const addWordModal = document.getElementById("addWordModal");
const addWordModalSub = document.getElementById("addWordModalSub");
const closeAddWordBtn = document.getElementById("closeAddWordBtn");
const cancelAddWordBtn = document.getElementById("cancelAddWordBtn");
const addWordForm = document.getElementById("addWordForm");
const inputWord = document.getElementById("inputWord");
const inputPos = document.getElementById("inputPos");
const inputIpa = document.getElementById("inputIpa");
const inputLevel = document.getElementById("inputLevel");
const inputMeaning = document.getElementById("inputMeaning");
const inputExample = document.getElementById("inputExample");
const inputImageUrl = document.getElementById("inputImageUrl");
const inputImageFile = document.getElementById("inputImageFile");
const imagePreviewBox = document.getElementById("imagePreviewBox");
const imagePreviewImg = document.getElementById("imagePreviewImg");
const imagePreviewStatus = document.getElementById("imagePreviewStatus");
const clearImageBtn = document.getElementById("clearImageBtn");
const addWordError = document.getElementById("addWordError");
const submitAddWordBtn = document.getElementById("submitAddWordBtn");
let uploadedImageDataUrl = "";

const quizProgressBar = document.getElementById("quizProgressBar");
const quizBox = document.getElementById("quizBox");
const quizResult = document.getElementById("quizResult");
const quizModeMcq = document.getElementById("quizModeMcq");
const quizModeDictation = document.getElementById("quizModeDictation");
const quizModeCloze = document.getElementById("quizModeCloze");
const quizModeMatching = document.getElementById("quizModeMatching");
const matchingBox = document.getElementById("matchingBox");
const matchingGrid = document.getElementById("matchingGrid");
const matchingProgress = document.getElementById("matchingProgress");
const matchingTimer = document.getElementById("matchingTimer");
const matchingMistakesEl = document.getElementById("matchingMistakes");
const matchingNextBtn = document.getElementById("matchingNextBtn");
const matchingRestartBtn = document.getElementById("matchingRestartBtn");
const quizPromptLabel = document.getElementById("quizPromptLabel");
const quizPos = document.getElementById("quizPos");
const quizLevel = document.getElementById("quizLevel");
const quizWord = document.getElementById("quizWord");
const quizIpa = document.getElementById("quizIpa");
const quizSlowAudioBtn = document.getElementById("quizSlowAudioBtn");
const quizOptions = document.getElementById("quizOptions");
const dictationForm = document.getElementById("dictationForm");
const dictationHint = document.getElementById("dictationHint");
const dictationInput = document.getElementById("dictationInput");
const dictationSubmitBtn = document.getElementById("dictationSubmitBtn");
const dictationRevealBtn = document.getElementById("dictationRevealBtn");
const quizFeedback = document.getElementById("quizFeedback");
const feedbackBadge = document.getElementById("feedbackBadge");
const feedbackMeaning = document.getElementById("feedbackMeaning");
const feedbackExample = document.getElementById("feedbackExample");
const nextQuestionBtn = document.getElementById("nextQuestionBtn");

// Feedback Modal DOM
const openFeedbackBtn = document.getElementById("openFeedbackBtn");
const feedbackModal = document.getElementById("feedbackModal");
const closeFeedbackBtn = document.getElementById("closeFeedbackBtn");
const cancelFeedbackBtn = document.getElementById("cancelFeedbackBtn");
const feedbackStars = document.getElementById("feedbackStars");
const feedbackCategory = document.getElementById("feedbackCategory");
const feedbackMessage = document.getElementById("feedbackMessage");
const feedbackError = document.getElementById("feedbackError");
const feedbackForm = document.getElementById("feedbackForm");
const submitFeedbackBtn = document.getElementById("submitFeedbackBtn");
let feedbackRating = 5;

const wrongListEl = document.getElementById("wrongList");
const wrongEmptyEl = document.getElementById("wrongEmpty");
const wrongCountPill = document.getElementById("wrongCountPill");
const wrongToolbar = document.getElementById("wrongToolbar");
const autoRemoveWrongCheck = document.getElementById("autoRemoveWrongCheck");

const themeToggle = document.getElementById("themeToggle");
const metaThemeColor = document.getElementById("metaThemeColor");
const toastEl = document.getElementById("toast");
let toastTimer = null;

function safeLoadJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toastEl.classList.add("hidden");
    }, 2200);
}

// --- THEME ---
initTheme();

function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
}

function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    if (metaThemeColor) {
        metaThemeColor.setAttribute("content", theme === "dark" ? "#0b1120" : "#4f46e5");
    }
    if (window.TOEICNative && typeof window.TOEICNative.syncStatusBar === "function") {
        window.TOEICNative.syncStatusBar(theme);
    }
    if (typeof updateProfileSettingsUI === "function") {
        updateProfileSettingsUI();
    }
}

themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark");
    themeToggle.classList.remove("theme-spinning");
    void themeToggle.offsetWidth;
    themeToggle.classList.add("theme-spinning");
});

// --- KHỞI TẠO ỨNG DỤNG ---
function updateDbBadge(mode) {
    dbMode = mode;
    if (!dbStatusBadge) return;
    dbStatusBadge.classList.remove("is-pg", "is-local");
    if (mode === "postgresql") {
        dbStatusBadge.textContent = "PostgreSQL";
        dbStatusBadge.classList.add("is-pg");
        dbStatusBadge.title = "Đang kết nối trực tiếp PostgreSQL API";
        if (addWordModalSub) {
            addWordModalSub.textContent = "Lưu trực tiếp vào cơ sở dữ liệu PostgreSQL";
        }
        if (submitAddWordBtn) {
            submitAddWordBtn.textContent = "Lưu vào PostgreSQL";
        }
    } else {
        dbStatusBadge.textContent = "Offline / Local";
        dbStatusBadge.classList.add("is-local");
        dbStatusBadge.title = "Không tìm thấy API PostgreSQL — đang dùng vocab.json + localStorage";
        if (addWordModalSub) {
            addWordModalSub.textContent = "Đang chạy chế độ tĩnh — từ mới sẽ lưu vào trình duyệt (kết nối API để lưu PostgreSQL)";
        }
        if (submitAddWordBtn) {
            submitAddWordBtn.textContent = "Lưu từ mới";
        }
    }
}

async function fetchVocabFromApi() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
        const res = await fetch("/api/vocab", { signal: controller.signal, cache: "no-store" });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && Array.isArray(data.words)) {
            return data.words;
        }
        return null;
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function init() {
    try {
        const apiWords = await fetchVocabFromApi();
        if (apiWords) {
            allVocab = apiWords;
            updateDbBadge("postgresql");
        } else {
            const res = await fetch("data/vocab.json");
            const baseWords = await res.json();
            const customWords = safeLoadJSON(CUSTOM_WORDS_KEY, []);
            allVocab = [...baseWords, ...customWords];
            updateDbBadge("local");
        }

        vocabById = new Map(allVocab.map(item => [item.id, item]));

        // Dọn dẹp ID từ sai không còn tồn tại (nếu có)
        let cleaned = false;
        Object.keys(wrongWords).forEach(idStr => {
            if (!vocabById.has(Number(idStr))) {
                delete wrongWords[idStr];
                cleaned = true;
            }
        });
        if (cleaned) saveWrongWords();

        let starredCleaned = false;
        [...starredIds].forEach(id => {
            if (!vocabById.has(Number(id))) {
                starredIds.delete(id);
                starredCleaned = true;
            }
        });
        if (starredCleaned) saveStarredIds();

        let srsCleaned = false;
        Object.keys(srsSchedule).forEach(idStr => {
            if (!vocabById.has(Number(idStr))) {
                delete srsSchedule[idStr];
                srsCleaned = true;
            }
        });
        if (srsCleaned) saveSrsSchedule();

        updateAllBandStats();
        updateWrongBadges();
        updateStreakBadge();
        updateAccentButtonUI();
        updateSkippedBadge();
        updateStarredBadge();
        updateHeaderXpUI();
        updateBlitzUI();
        renderStudyHeatmap();
        const shouldContinue = await loadCurrentUser();
        if (!shouldContinue) return;
        if (dbMode === "postgresql" && currentUser) {
            await pullCloudLearningState();
        } else {
            setCloudSyncPill("hidden");
        }
        updateSrsDueBanner();
        await loadSessionHistory();
        loadBand(currentBand);
        initWave1Enhancements();
        startPresenceHeartbeat();
        registerSW();
    } catch (err) {
        cardWord.textContent = "Không tải được dữ liệu";
        cardIpa.textContent = "Vui lòng tải lại trang";
        quizWord.textContent = "Không tải được dữ liệu";
        console.error(err);
    }
}

function updateAllBandStats() {
    let totalMastered = 0;

    BANDS.forEach(band => {
        const words = allVocab.filter(item => item.level === band);
        const mastered = words.filter(w => progress[w.id] === "easy").length;
        totalMastered += mastered;

        const metaEl = document.querySelector(`[data-band-meta="${band}"]`);
        if (metaEl) {
            metaEl.textContent = `${mastered}/${words.length}`;
        }
    });

    totalMasteredText.textContent = `${totalMastered}/${allVocab.length}`;
}

// --- QUẢN LÝ LỊCH SỬ PHIÊN HỌC & PHIÊN 40 TỪ KHÔNG TRÙNG ---
function saveLocalHistory() {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(sessionHistory));
}

function updateHistoryBadges() {
    const total = sessionHistory.length;
    if (historyTabBadge) {
        historyTabBadge.textContent = total;
        historyTabBadge.classList.toggle("hidden", total === 0);
    }
    if (historyCountPill) {
        historyCountPill.textContent = `${total} phiên`;
    }
}

function findMatchingHistorySession(band, wordIds) {
    const key = [...wordIds].sort((a, b) => a - b).join(",");
    return sessionHistory.find(
        s => s.band === band && Array.isArray(s.word_ids) && [...s.word_ids].sort((a, b) => a - b).join(",") === key
    );
}

async function loadSessionHistory() {
    if (dbMode === "postgresql" && currentUser) {
        try {
            const res = await fetch("/api/sessions", {
                headers: getAuthHeaders(),
                cache: "no-store"
            });
            if (res.ok) {
                const data = await res.json();
                if (data && Array.isArray(data.sessions)) {
                    sessionHistory = data.sessions;
                    saveLocalHistory();
                    updateHistoryBadges();
                    return;
                }
            }
        } catch {
            // Fallback sang localStorage nếu không gọi được /api/sessions
        }
    }
    sessionHistory = safeLoadJSON(HISTORY_KEY, []);
    updateHistoryBadges();
}

async function persistStudySession(band, words) {
    const wordIds = words.map(w => w.id);
    if (wordIds.length === 0) return null;

    const existing = findMatchingHistorySession(band, wordIds);
    if (existing) {
        currentSessionRecordIdByBand[band] = existing.id;
        return existing;
    }

    const nextNum = sessionHistory.filter(s => s.band === band).length + 1;
    const title = `Phiên #${nextNum} · ${band}`;

    if (dbMode === "postgresql" && currentUser) {
        try {
            const res = await fetch("/api/sessions", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({ title, band, word_ids: wordIds })
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.session) {
                    sessionHistory.unshift(data.session);
                    saveLocalHistory();
                    currentSessionRecordIdByBand[band] = data.session.id;
                    updateHistoryBadges();
                    if (activeTab === "history") renderHistoryList();
                    return data.session;
                }
            }
        } catch {
            // Fallback lưu local
        }
    }

    const localSession = {
        id: Date.now(),
        title,
        band,
        word_ids: wordIds,
        word_count: wordIds.length,
        best_score: null,
        created_at: new Date().toISOString()
    };
    sessionHistory.unshift(localSession);
    saveLocalHistory();
    currentSessionRecordIdByBand[band] = localSession.id;
    updateHistoryBadges();
    if (activeTab === "history") renderHistoryList();
    return localSession;
}

async function recordSessionQuizScore(sessionId, score) {
    if (!sessionId) return;
    const target = sessionHistory.find(s => Number(s.id) === Number(sessionId));
    if (target) {
        target.best_score = Math.max(Number(target.best_score) || 0, score);
        saveLocalHistory();
    }

    if (dbMode === "postgresql" && currentUser) {
        try {
            const res = await fetch(`/api/sessions?id=${encodeURIComponent(sessionId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({ best_score: score })
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.session && target) {
                    target.best_score = data.session.best_score;
                    saveLocalHistory();
                }
            }
        } catch {
            // Đã cập nhật local
        }
    }

    if (activeTab === "history") renderHistoryList();
}

async function deleteHistorySession(sessionId) {
    if (dbMode === "postgresql" && currentUser) {
        try {
            await fetch(`/api/sessions?id=${encodeURIComponent(sessionId)}`, {
                method: "DELETE",
                headers: getAuthHeaders()
            });
        } catch {
            // Xóa local
        }
    }

    sessionHistory = sessionHistory.filter(s => Number(s.id) !== Number(sessionId));
    saveLocalHistory();
    updateHistoryBadges();

    if (activeHistorySession && Number(activeHistorySession.id) === Number(sessionId)) {
        activeHistorySession = null;
        practiceSource = "session";
    }

    renderHistoryList();
    showToast("Đã xóa phiên khỏi Lịch sử");
}

function getSeenWordIdsInHistory(band) {
    const seen = new Set();
    sessionHistory
        .filter(s => s.band === band)
        .forEach(s => {
            if (Array.isArray(s.word_ids)) {
                s.word_ids.forEach(id => seen.add(Number(id)));
            }
        });
    if (Array.isArray(sessionsByBand[band])) {
        sessionsByBand[band].forEach(id => seen.add(Number(id)));
    }
    return seen;
}

function generateSessionForBand(band, showNotice = false) {
    const bandWords = allVocab.filter(item => item.level === band);
    const targetSize = Math.min(SESSION_SIZE, bandWords.length);
    const seenIds = getSeenWordIdsInHistory(band);

    // Ưu tiên từ CHƯA TỪNG xuất hiện trong lịch sử phiên trước để không bị trùng
    const freshUnmastered = shuffleArray(bandWords.filter(w => !seenIds.has(w.id) && progress[w.id] !== "easy"));
    const freshMastered = shuffleArray(bandWords.filter(w => !seenIds.has(w.id) && progress[w.id] === "easy"));
    const olderUnmastered = shuffleArray(bandWords.filter(w => seenIds.has(w.id) && progress[w.id] !== "easy"));
    const olderMastered = shuffleArray(bandWords.filter(w => seenIds.has(w.id) && progress[w.id] === "easy"));

    const chosen = [...freshUnmastered, ...freshMastered, ...olderUnmastered, ...olderMastered].slice(0, targetSize);
    const freshCount = chosen.filter(w => !seenIds.has(w.id)).length;

    sessionsByBand[band] = chosen.map(w => w.id);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessionsByBand));

    const nextNum = sessionHistory.filter(s => s.band === band).length + 1;
    persistStudySession(band, chosen);

    if (showNotice) {
        if (freshCount === chosen.length) {
            showToast(`Đã tạo Phiên #${nextNum}: ${chosen.length} từ mới hoàn toàn (không trùng phiên cũ)!`);
        } else if (freshCount > 0) {
            showToast(`Đã tạo Phiên #${nextNum}: ${freshCount} từ mới + ${chosen.length - freshCount} từ ôn lại`);
        } else {
            showToast(`Đã phủ hết ${bandWords.length} từ mốc ${band}! Tạo Phiên #${nextNum} để ôn vòng mới`);
        }
    }

    return chosen;
}

function getOrCreateSessionForBand(band) {
    const bandWords = allVocab.filter(item => item.level === band);
    const targetSize = Math.min(SESSION_SIZE, bandWords.length);
    const savedIds = Array.isArray(sessionsByBand[band]) ? sessionsByBand[band] : [];

    const validWords = savedIds
        .map(id => vocabById.get(id))
        .filter(w => w && w.level === band);

    if (validWords.length === targetSize && targetSize > 0) {
        // Đảm bảo phiên đầu tiên cũng được lưu vào lịch sử
        persistStudySession(band, validWords);
        return validWords;
    }
    return generateSessionForBand(band, false);
}

function getActiveWordsPool() {
    if (practiceSource === "wrong") {
        const list = getFilteredWrongWordObjects();
        return list.slice(0, SESSION_SIZE);
    }
    if (practiceSource === "starred") {
        return getStarredWordObjects();
    }
    if (practiceSource === "srs_due") {
        return getDueSrsWords();
    }
    if (practiceSource === "history" && activeHistorySession) {
        return (activeHistorySession.word_ids || [])
            .map(id => vocabById.get(Number(id)))
            .filter(Boolean);
    }
    if (practiceSource === "topic" && activeTopicSlug && window.ToeicTopics) {
        return window.ToeicTopics.filterVocabByTopic(allVocab, activeTopicSlug, "all");
    }
    if (practiceSource === "custom_deck" && activeCustomDeckId && window.ToeicCustomDecks) {
        return window.ToeicCustomDecks.getDeckWords(activeCustomDeckId);
    }
    return currentSessionWords;
}

function updateSessionBar() {
    if (activeTab === "wrong" || activeTab === "history" || activeTab === "profile") {
        sessionBar.classList.add("hidden");
        return;
    }
    sessionBar.classList.remove("hidden");
    sessionBar.classList.remove("wrong-mode", "history-mode", "starred-mode", "srs-mode");

    if (practiceSource === "wrong") {
        const count = getActiveWordsPool().length;
        sessionBar.classList.add("wrong-mode");
        sessionLabel.textContent = `Đang ôn từ làm sai (${count} từ)`;
        exitWrongPracticeBtn.textContent = "Quay về phiên 40 từ";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else if (practiceSource === "starred") {
        const count = getActiveWordsPool().length;
        sessionBar.classList.add("starred-mode");
        sessionLabel.textContent = `Đang ôn từ gắn sao ⭐ (${count} từ)`;
        exitWrongPracticeBtn.textContent = "Quay về phiên 40 từ";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else if (practiceSource === "srs_due") {
        const count = getActiveWordsPool().length;
        sessionBar.classList.add("srs-mode");
        sessionLabel.textContent = `Đang ôn ${count} từ đến hạn SRS · Thời điểm vàng`;
        exitWrongPracticeBtn.textContent = "Quay về phiên 40 từ";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else if (practiceSource === "history" && activeHistorySession) {
        const count = getActiveWordsPool().length;
        sessionBar.classList.add("history-mode");
        sessionLabel.textContent = `Đang ôn lại: ${activeHistorySession.title} (${count} từ)`;
        exitWrongPracticeBtn.textContent = "Quay về phiên hiện tại";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else if (practiceSource === "topic" && activeTopicSlug && window.ToeicTopics) {
        const count = getActiveWordsPool().length;
        const meta = window.ToeicTopics.getTopicMeta(activeTopicSlug);
        sessionBar.classList.add("history-mode");
        sessionLabel.textContent = `Chủ đề: ${meta.icon} ${meta.label} (${count} từ)`;
        exitWrongPracticeBtn.textContent = "Quay về phiên 40 từ";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else if (practiceSource === "custom_deck" && activeCustomDeckId && window.ToeicCustomDecks) {
        const count = getActiveWordsPool().length;
        const deck = window.ToeicCustomDecks.getDeckById(activeCustomDeckId);
        sessionBar.classList.add("starred-mode");
        sessionLabel.textContent = `Bộ cá nhân: 📁 ${(deck && deck.name) || "Bộ của tôi"} (${count} từ)`;
        exitWrongPracticeBtn.textContent = "Quay về phiên 40 từ";
        exitWrongPracticeBtn.classList.remove("hidden");
        newSessionBtn.classList.add("hidden");
    } else {
        sessionLabel.textContent = `Phiên ${currentSessionWords.length} từ đồng bộ · Mốc ${currentBand}`;
        exitWrongPracticeBtn.classList.add("hidden");
        newSessionBtn.classList.remove("hidden");
    }
    updateSrsDueBanner();
}

function loadBand(band, forceNewSession = false) {
    stopAutoPlay();
    currentBand = band;
    practiceSource = "session";
    activeHistorySession = null;
    currentSessionWords = forceNewSession
        ? generateSessionForBand(band, true)
        : getOrCreateSessionForBand(band);

    studyQueue = buildStudyQueue(currentSessionWords);
    currentIndex = 0;

    updateSessionBar();
    renderCard(false);

    if (activeTab === "test") {
        startQuiz();
    }
}

newSessionBtn.addEventListener("click", () => {
    if (allVocab.length === 0) return;
    loadBand(currentBand, true);
});

exitWrongPracticeBtn.addEventListener("click", () => {
    loadBand(currentBand, false);
    showToast(`Đã quay lại phiên ${currentSessionWords.length} từ mốc ${currentBand}`);
});

// --- PHẦN FLASHCARD ---
function getWordExamples(wordObj) {
    if (!wordObj) return [];
    if (Array.isArray(wordObj.examples) && wordObj.examples.length > 0) {
        const cleaned = wordObj.examples
            .map((ex) => {
                if (!ex) return null;
                if (typeof ex === "string") {
                    const en = ex.trim();
                    return en ? { en, vi: "" } : null;
                }
                const en = String(ex.en || "").trim();
                const vi = String(ex.vi || "").trim();
                return en ? { en, vi } : null;
            })
            .filter(Boolean);
        if (cleaned.length > 0) return cleaned;
    }
    const single = String(wordObj.example || "").trim();
    return single ? [{ en: single, vi: "" }] : [];
}

function renderCardExamples(container, wordObj) {
    if (!container) return;
    container.textContent = "";
    const examples = getWordExamples(wordObj);
    if (examples.length === 0) {
        const empty = document.createElement("span");
        empty.className = "example-empty";
        empty.textContent = "Chưa có câu ví dụ.";
        container.appendChild(empty);
        return;
    }

    const list = document.createElement("div");
    list.className = "example-item-list";

    examples.forEach((ex, idx) => {
        const row = document.createElement("div");
        row.className = "example-row";

        const num = document.createElement("span");
        num.className = "example-num";
        num.textContent = String(idx + 1);

        const body = document.createElement("div");
        body.className = "example-row-body";

        const enLine = document.createElement("div");
        enLine.className = "example-en-line";

        const enText = document.createElement("span");
        enText.className = "example-en-text";
        renderHighlightedExample(enText, ex.en, wordObj.word);

        const speakBtn = document.createElement("button");
        speakBtn.type = "button";
        speakBtn.className = "example-mini-speak";
        speakBtn.setAttribute("aria-label", `Nghe câu ví dụ ${idx + 1}`);
        speakBtn.title = `Nghe câu ví dụ ${idx + 1}`;
        speakBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
        speakBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            speakWord(ex.en, speakBtn);
        });

        enLine.appendChild(enText);
        enLine.appendChild(speakBtn);
        body.appendChild(enLine);

        if (ex.vi) {
            const viEl = document.createElement("div");
            viEl.className = "example-vi";
            viEl.textContent = ex.vi;
            body.appendChild(viEl);
        }

        row.appendChild(num);
        row.appendChild(body);
        list.appendChild(row);
    });

    container.appendChild(list);
}

let cardEnterCleanupTimer = null;

function clearCardEnterAnimation() {
    if (cardEnterCleanupTimer) {
        clearTimeout(cardEnterCleanupTimer);
        cardEnterCleanupTimer = null;
    }
    if (flashcard) {
        flashcard.classList.remove("card-swap", "card-enter-spring");
    }
}

if (flashcard) {
    flashcard.addEventListener("animationend", (e) => {
        if (e.target === flashcard && e.animationName === "cardEnterSpring") {
            clearCardEnterAnimation();
        }
    });
}

function renderCard(animate = true) {
    if (studyQueue.length === 0) {
        cardWord.textContent = "Chưa có từ vựng";
        cardIpa.textContent = "";
        cardPos.textContent = "—";
        cardLevelTag.textContent = currentBand;
        cardMeaning.textContent = "—";
        cardExample.textContent = "";
        studyCounter.textContent = "Thẻ 0 / 0";
        masteredCount.textContent = "Đã thuộc: 0 / 0";
        studyProgressBar.style.width = "0%";
        if (srsSubForget) srsSubForget.textContent = "Ôn ngay";
        if (srsSubHard) srsSubHard.textContent = "1 ngày";
        if (srsSubEasy) srsSubEasy.textContent = "1 ngày";
        updateCardStarUI(null);
        updateCardNoteUI(null);
        return;
    }

    const wordObj = studyQueue[currentIndex];
    flashcard.classList.remove("flipped");
    clearCardEnterAnimation();
    flashcard.classList.remove("card-exit-right", "card-exit-left", "card-exit-up");

    if (animate) {
        void flashcard.offsetWidth;
        flashcard.classList.add("card-enter-spring");
        cardEnterCleanupTimer = setTimeout(clearCardEnterAnimation, 420);
    }

    cardPos.textContent = wordObj.pos;
    cardLevelTag.textContent = wordObj.level;
    cardWord.textContent = wordObj.word;
    cardBackWord.textContent = `${wordObj.word} (${wordObj.pos})`;
    cardIpa.textContent = wordObj.ipa || "";
    cardMeaning.textContent = wordObj.meaning;
    renderCardExamples(cardExample, wordObj);

    const imgUrl = wordObj.image_url || wordObj.imageUrl || "";
    if (cardImageWrap && cardImage) {
        if (imgUrl) {
            cardImage.onerror = () => {
                cardImageWrap.classList.add("hidden");
            };
            cardImage.onload = () => {
                cardImageWrap.classList.remove("hidden");
            };
            cardImage.src = imgUrl;
            cardImage.alt = `Minh họa cho ${wordObj.word}`;
            cardImageWrap.classList.remove("hidden");
        } else {
            cardImage.removeAttribute("src");
            cardImageWrap.classList.add("hidden");
        }
    }

    const rate = progress[wordObj.id];
    wordStatus.className = "word-status";
    if (rate === "easy") {
        wordStatus.textContent = "Đã thuộc";
        wordStatus.classList.add("status-easy");
    } else if (rate === "hard") {
        wordStatus.textContent = "Hơi nhớ";
        wordStatus.classList.add("status-hard");
    } else if (rate === "forget") {
        wordStatus.textContent = "Cần ôn lại";
        wordStatus.classList.add("status-forget");
    } else {
        wordStatus.textContent = "Từ mới";
    }

    studyCounter.textContent = `Thẻ ${currentIndex + 1}/${studyQueue.length}`;

    const pool = getActiveWordsPool();
    const masteredInPool = pool.filter(w => progress[w.id] === "easy").length;
    masteredCount.textContent = `Thuộc: ${masteredInPool}/${pool.length}`;

    const percent = Math.round(((currentIndex + 1) / studyQueue.length) * 100);
    studyProgressBar.style.width = `${percent}%`;

    const previewEasy = computeSm2(srsSchedule[wordObj.id], "easy");
    if (srsSubForget) srsSubForget.textContent = "Ôn ngay";
    if (srsSubHard) srsSubHard.textContent = "1 ngày";
    if (srsSubEasy) srsSubEasy.textContent = `${previewEasy.intervalDays} ngày`;

    updateCardStarUI(wordObj);
    updateCardNoteUI(wordObj);
    updateAllBandStats();
    if (window.ToeicMicShadowing) {
        window.ToeicMicShadowing.stop();
        window.ToeicMicShadowing.clearResult(document.getElementById("micResultBox"));
    }
    refreshTopicBarUI();
}

function toggleFlip() {
    clearCardEnterAnimation();
    if (window.ToeicMicShadowing) {
        window.ToeicMicShadowing.stop();
    }
    if (cardContainer) {
        cardContainer.style.setProperty("--tilt-x", "0deg");
        cardContainer.style.setProperty("--tilt-y", "0deg");
        cardContainer.style.setProperty("--glare-opacity", "0");
    }
    flashcard.classList.remove("is-tilting");
    flashcard.classList.toggle("flipped");
    hapticFeedback(10);
}

cardContainer.addEventListener("click", (e) => {
    if (
        e.target.closest(".audio-btn") ||
        e.target.closest(".mini-audio-btn") ||
        e.target.closest(".example-mini-speak") ||
        e.target.closest(".audio-controls-row") ||
        e.target.closest(".accent-pill-btn") ||
        e.target.closest(".slow-audio-btn") ||
        e.target.closest(".back-top-actions") ||
        e.target.closest(".star-card-btn") ||
        e.target.closest(".note-toggle-btn") ||
        e.target.closest(".mic-speak-btn") ||
        e.target.closest(".mic-result-box") ||
        e.target.closest(".card-note-box") ||
        e.target.closest("#cardNoteInput") ||
        e.target.closest("#starWordBtn") ||
        e.target.closest("#saveToDeckBtn") ||
        e.target.closest("#cardNoteToggleBtn")
    ) return;
    toggleFlip();
});

document.getElementById("audioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        speakWord(studyQueue[currentIndex].word, e.currentTarget);
    }
});

if (accentToggleBtn) {
    accentToggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        currentAccent = currentAccent === "us" ? "uk" : "us";
        localStorage.setItem(ACCENT_KEY, currentAccent);
        updateAccentButtonUI();
        showToast(currentAccent === "uk" ? "Đã chọn giọng Anh-Anh (UK)" : "Đã chọn giọng Anh-Mỹ (US)");
    });
}

if (slowAudioBtn) {
    slowAudioBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (studyQueue[currentIndex]) {
            speakWord(studyQueue[currentIndex].word, e.currentTarget, { slow: true });
        }
    });
}

document.getElementById("backAudioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        speakWord(studyQueue[currentIndex].word, e.currentTarget);
    }
});

document.getElementById("exampleAudioBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (studyQueue[currentIndex]) {
        const firstEx = getWordExamples(studyQueue[currentIndex])[0];
        speakWord((firstEx && firstEx.en) || studyQueue[currentIndex].example, e.currentTarget);
    }
});

function saveSrsSchedule() {
    try {
        localStorage.setItem(SRS_KEY, JSON.stringify(srsSchedule));
    } catch {}
}

function computeSm2(prev, rate) {
    const prevEase = Number(prev && prev.ease) || 2.5;
    const prevReps = Number(prev && prev.reps) || 0;
    const prevInterval = Number(prev && prev.intervalDays) || 0;
    const now = Date.now();

    if (rate === "forget") {
        return {
            reps: 0,
            ease: Math.max(1.3, +(prevEase - 0.2).toFixed(2)),
            intervalDays: 0,
            nextReviewAt: now
        };
    }
    if (rate === "hard") {
        return {
            reps: Math.max(1, prevReps),
            ease: Math.max(1.3, +(prevEase - 0.1).toFixed(2)),
            intervalDays: 1,
            nextReviewAt: now + 86400000
        };
    }
    const nextReps = prevReps + 1;
    const intervalDays = nextReps === 1
        ? 1
        : nextReps === 2
            ? 3
            : nextReps === 3
                ? 7
                : Math.min(180, Math.round(Math.max(7, prevInterval) * prevEase));
    return {
        reps: nextReps,
        ease: Math.min(2.8, +(prevEase + 0.1).toFixed(2)),
        intervalDays,
        nextReviewAt: now + intervalDays * 86400000
    };
}

function getDueSrsWords() {
    const now = Date.now();
    return allVocab
        .filter(w => {
            if (skippedIds.has(Number(w.id))) return false;
            const entry = srsSchedule[w.id];
            if (!entry || typeof entry !== "object") return false;
            const nextAt = Number(entry.nextReviewAt);
            return Number.isFinite(nextAt) && nextAt <= now;
        })
        .sort((a, b) => {
            const aAt = Number(srsSchedule[a.id].nextReviewAt) || 0;
            const bAt = Number(srsSchedule[b.id].nextReviewAt) || 0;
            return aAt - bAt;
        });
}

function updateSrsDueBanner() {
    if (!srsDueBanner) return;
    const due = getDueSrsWords();
    if (due.length === 0 || practiceSource === "srs_due") {
        srsDueBanner.classList.add("hidden");
        return;
    }
    if (srsDueCountText) {
        srsDueCountText.textContent = `Có ${due.length} từ đến hạn ôn hôm nay (Thời điểm vàng)`;
    }
    srsDueBanner.classList.remove("hidden");
}

function startSrsDueReview() {
    const due = getDueSrsWords();
    if (due.length === 0) {
        updateSrsDueBanner();
        showToast("Hiện không có từ nào đến hạn ôn SRS!");
        return;
    }
    stopAutoPlay();
    practiceSource = "srs_due";
    activeHistorySession = null;
    studyQueue = [...due];
    currentIndex = 0;
    updateSessionBar();
    updateSrsDueBanner();
    renderCard(false);
    showToast(`Bắt đầu ôn ${due.length} từ đến hạn SRS (Thời điểm vàng)`);
}

if (startSrsDueBtn) {
    startSrsDueBtn.addEventListener("click", startSrsDueReview);
}

let isRatingAnimating = false;

function rateCurrentCard(rate) {
    if (studyQueue.length === 0 || isRatingAnimating) return;
    isRatingAnimating = true;

    const currentWord = studyQueue[currentIndex];
    progress[currentWord.id] = rate;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {}
    srsSchedule[currentWord.id] = computeSm2(srsSchedule[currentWord.id], rate);
    saveSrsSchedule();
    updateSrsDueBanner();
    recordDailyActivity();
    scheduleCloudSync();
    addXp(5);
    hapticFeedback(rate === "easy" ? 18 : rate === "forget" ? [15, 35, 15] : 12);

    if (rate === "forget") {
        studyQueue.push(currentWord);
    }

    const exitClass = rate === "easy" ? "card-exit-right" : rate === "forget" ? "card-exit-left" : "card-exit-up";
    const rateStampClass = rate === "easy" ? "is-rating-easy" : rate === "forget" ? "is-rating-forget" : "is-rating-hard";
    const activeRateBtn = document.querySelector(`.btn-srs[data-rate="${rate}"]`);
    if (rate === "easy") {
        spawnSparkleBurst(activeRateBtn || cardContainer, "easy");
        spawnFloatingFx("✓ Thuộc lòng +5 XP", "fx-easy", cardContainer);
    } else if (rate === "hard") {
        spawnFloatingFx("+5 XP", "fx-xp", activeRateBtn || cardContainer);
    } else {
        spawnFloatingFx("+5 XP", "fx-xp", activeRateBtn || cardContainer);
    }

    if (cardContainer) {
        cardContainer.classList.remove("is-rating-easy", "is-rating-forget", "is-rating-hard");
        cardContainer.classList.add(rateStampClass);
    }
    flashcard.classList.remove("card-enter-spring", "card-exit-right", "card-exit-left", "card-exit-up", "is-tilting");
    flashcard.classList.add(exitClass);

    setTimeout(() => {
        flashcard.classList.remove(exitClass);
        if (cardContainer) {
            cardContainer.classList.remove("is-rating-easy", "is-rating-forget", "is-rating-hard");
        }
        currentIndex = (currentIndex + 1) % studyQueue.length;
        renderCard(true);
        isRatingAnimating = false;
    }, 220);
}

// --- TOUCH SWIPE GESTURES CHO FLASHCARD TRÊN ĐIỆN THOẠI ---
(() => {
    if (!cardContainer || !flashcard) return;
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let isHorizontalSwipe = false;
    let swipeLocked = false;
    let suppressNextClick = false;

    cardContainer.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1 || isRatingAnimating) return;
        if (
            e.target.closest(".card-note-box") ||
            e.target.closest("#cardNoteInput") ||
            e.target.closest(".star-card-btn") ||
            e.target.closest(".note-toggle-btn")
        ) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        dx = 0;
        isHorizontalSwipe = false;
        swipeLocked = false;
    }, { passive: true });

    cardContainer.addEventListener("touchmove", (e) => {
        if (e.touches.length !== 1 || isRatingAnimating) return;
        const moveX = e.touches[0].clientX - startX;
        const moveY = e.touches[0].clientY - startY;

        if (!swipeLocked && (Math.abs(moveX) > 12 || Math.abs(moveY) > 12)) {
            swipeLocked = true;
            isHorizontalSwipe = Math.abs(moveX) > Math.abs(moveY) * 1.25;
            if (isHorizontalSwipe) {
                clearCardEnterAnimation();
                flashcard.classList.add("is-dragging");
            }
        }
        if (!isHorizontalSwipe) return;

        dx = moveX;
        const rot = Math.max(-12, Math.min(12, dx * 0.065));
        const flippedBase = flashcard.classList.contains("flipped") ? "rotateY(180deg) " : "";
        flashcard.style.transform = `${flippedBase}translate3d(${dx}px, ${Math.abs(dx) * -0.05}px, 0) rotate(${rot}deg)`;
        cardContainer.classList.toggle("is-swiping-right", dx > 42);
        cardContainer.classList.toggle("is-swiping-left", dx < -42);
    }, { passive: true });

    const finishSwipe = () => {
        if (!isHorizontalSwipe) return;
        flashcard.classList.remove("is-dragging");
        flashcard.style.transform = "";
        cardContainer.classList.remove("is-swiping-right", "is-swiping-left");

        if (dx > 85) {
            suppressNextClick = true;
            setTimeout(() => { suppressNextClick = false; }, 350);
            rateCurrentCard("easy");
        } else if (dx < -85) {
            suppressNextClick = true;
            setTimeout(() => { suppressNextClick = false; }, 350);
            rateCurrentCard("forget");
        }
        dx = 0;
        isHorizontalSwipe = false;
    };

    cardContainer.addEventListener("touchend", finishSwipe, { passive: true });
    cardContainer.addEventListener("touchcancel", finishSwipe, { passive: true });
    cardContainer.addEventListener("click", (e) => {
        if (suppressNextClick) {
            suppressNextClick = false;
            e.stopImmediatePropagation();
        }
    }, true);
})();

document.querySelectorAll(".btn-srs").forEach(btn => {
    btn.addEventListener("click", () => {
        rateCurrentCard(btn.dataset.rate);
    });
});

// --- BỎ QUA TỪ ĐÃ BIẾT & TỰ ĐỘNG PHÁT (HANDS-FREE AUTO-PLAY) ---
function saveSkippedIds() {
    try {
        localStorage.setItem(SKIPPED_KEY, JSON.stringify([...skippedIds]));
    } catch {}
}

function buildStudyQueue(words) {
    if (!Array.isArray(words) || words.length === 0) return [];
    const filtered = words.filter(w => !skippedIds.has(Number(w.id)));
    return filtered.length > 0 ? [...filtered] : [...words];
}

function updateSkippedBadge() {
    if (skippedCountBadge) {
        skippedCountBadge.textContent = String(skippedIds.size);
    }
}

function skipCurrentWord() {
    if (studyQueue.length === 0) return;
    const currentWord = studyQueue[currentIndex];
    if (!currentWord) return;

    progress[currentWord.id] = "easy";
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {}

    skippedIds.add(Number(currentWord.id));
    saveSkippedIds();
    updateSkippedBadge();
    updateSrsDueBanner();
    scheduleCloudSync();

    studyQueue.splice(currentIndex, 1);
    if (studyQueue.length === 0) {
        stopAutoPlay();
        currentIndex = 0;
    } else if (currentIndex >= studyQueue.length) {
        currentIndex = 0;
    }

    showToast(`Đã bỏ qua "${currentWord.word}" khỏi danh sách ôn`);
    renderCard(true);
    if (activeTab === "history") renderStudyHeatmap();
}

function stopAutoPlay() {
    if (!isAutoPlaying && !autoPlayTimer) return;
    isAutoPlaying = false;
    autoPlayToken++;
    clearTimeout(autoPlayTimer);
    autoPlayTimer = null;
    if (autoPlayBtn) {
        autoPlayBtn.classList.remove("is-active");
        autoPlayBtn.innerHTML = autoPlayDefaultHTML;
    }
    syncWakeLockState();
}

function runAutoPlayStep(token) {
    if (!isAutoPlaying || token !== autoPlayToken || activeTab !== "study" || studyQueue.length === 0) {
        stopAutoPlay();
        return;
    }

    const wordObj = studyQueue[currentIndex];
    if (!wordObj) {
        stopAutoPlay();
        return;
    }

    if (flashcard) flashcard.classList.remove("flipped");
    speakWord(wordObj.word, document.getElementById("audioBtn"));

    autoPlayTimer = setTimeout(() => {
        if (!isAutoPlaying || token !== autoPlayToken || activeTab !== "study") return;
        if (flashcard) flashcard.classList.add("flipped");
        const firstEx = getWordExamples(wordObj)[0];
        if (firstEx && firstEx.en) {
            speakWord(firstEx.en, document.getElementById("exampleAudioBtn"));
        }

        autoPlayTimer = setTimeout(() => {
            if (!isAutoPlaying || token !== autoPlayToken || activeTab !== "study" || studyQueue.length === 0) return;
            currentIndex = (currentIndex + 1) % studyQueue.length;
            renderCard(true);
            runAutoPlayStep(token);
        }, 3000);
    }, 2400);
}

function toggleAutoPlay() {
    if (isAutoPlaying) {
        stopAutoPlay();
        return;
    }
    if (studyQueue.length === 0) {
        showToast("Chưa có từ vựng để tự động phát");
        return;
    }
    pausePodcast();
    isAutoPlaying = true;
    autoPlayToken++;
    const token = autoPlayToken;
    if (autoPlayBtn) {
        autoPlayBtn.classList.add("is-active");
        autoPlayBtn.textContent = "⏹ Dừng";
    }
    syncWakeLockState();
    runAutoPlayStep(token);
}

if (skipWordBtn) {
    skipWordBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        skipCurrentWord();
    });
}

if (autoPlayBtn) {
    autoPlayBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleAutoPlay();
    });
}

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && leaderboardModal && !leaderboardModal.classList.contains("hidden")) {
        closeLeaderboardModal();
        return;
    }
    if (e.key === "Escape" && quickDictModal && !quickDictModal.classList.contains("hidden")) {
        closeQuickDictModal();
        return;
    }
    if (e.key === "Escape" && feedbackModal && !feedbackModal.classList.contains("hidden")) {
        closeFeedbackModal();
        return;
    }
    if (e.key === "Escape" && addWordModal && !addWordModal.classList.contains("hidden")) {
        closeAddWordModal();
        return;
    }
    if (activeTab !== "study") return;
    if (leaderboardModal && !leaderboardModal.classList.contains("hidden")) return;
    if (quickDictModal && !quickDictModal.classList.contains("hidden")) return;
    if (feedbackModal && !feedbackModal.classList.contains("hidden")) return;
    if (addWordModal && !addWordModal.classList.contains("hidden")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT" || e.target.isContentEditable) return;

    if (e.code === "Space") {
        e.preventDefault();
        toggleFlip();
    } else if (e.key === "1") {
        rateCurrentCard("forget");
    } else if (e.key === "2") {
        rateCurrentCard("hard");
    } else if (e.key === "3") {
        rateCurrentCard("easy");
    } else if (e.key.toLowerCase() === "s") {
        if (studyQueue[currentIndex]) {
            speakWord(studyQueue[currentIndex].word, document.getElementById("audioBtn"));
        }
    }
});

// --- PHẦN BÀI TEST 4 CHẾ ĐỘ (MCQ / DICTATION / CLOZE / MATCHING) ---
function stopMatchingTimer() {
    clearInterval(matchingTimerInterval);
    matchingTimerInterval = null;
}

function formatMatchingTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function startMatchingTimer() {
    stopMatchingTimer();
    matchingSeconds = 0;
    if (matchingTimer) matchingTimer.textContent = "00:00";
    matchingTimerInterval = setInterval(() => {
        matchingSeconds++;
        if (matchingTimer) matchingTimer.textContent = formatMatchingTime(matchingSeconds);
    }, 1000);
}

function renderClozeSentence(el, example, word) {
    if (!el) return;
    el.textContent = "";
    const text = String(example || "").trim();
    const target = String(word || "").trim();

    const appendBlank = () => {
        const blank = document.createElement("span");
        blank.className = "cloze-blank";
        blank.textContent = "______";
        el.appendChild(blank);
    };

    if (!text) {
        appendBlank();
        return;
    }
    if (!target) {
        el.appendChild(document.createTextNode(text));
        return;
    }

    const variants = [`${escapeRegExp(target)}(?:s|es|ed|ing)?`];
    if (target.length > 2 && /e$/i.test(target)) {
        variants.push(`${escapeRegExp(target.slice(0, -1))}(?:ed|ing|es|s)`);
    } else if (target.length > 2 && /[^aeiou]y$/i.test(target)) {
        variants.push(`${escapeRegExp(target.slice(0, -1))}(?:ies|ied|ying)`);
    }
    const regex = new RegExp(`\\b(${variants.join("|")})\\b`, "gi");

    let lastIndex = 0;
    let matched = false;
    let match;
    while ((match = regex.exec(text)) !== null) {
        matched = true;
        if (match.index > lastIndex) {
            el.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        appendBlank();
        lastIndex = regex.lastIndex;
        if (match[0].length === 0) regex.lastIndex++;
    }
    if (lastIndex < text.length) {
        el.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    if (!matched) {
        el.appendChild(document.createTextNode(" ("));
        appendBlank();
        el.appendChild(document.createTextNode(")"));
    }
}

function updateMatchingProgressUI() {
    const total = matchingPairs.length;
    const roundNum = Math.floor(matchingOffset / 6) + 1;
    const progressEl = document.getElementById("testProgress");
    const scoreEl = document.getElementById("testScore");
    if (progressEl) progressEl.textContent = `Ghép cặp ${matchingMatchedCount} / ${total}`;
    if (scoreEl) scoreEl.textContent = `Lỗi: ${matchingMistakes}`;
    if (matchingProgress) matchingProgress.textContent = `Vòng ${roundNum} · ${matchingMatchedCount}/${total} cặp`;
    if (matchingMistakesEl) matchingMistakesEl.textContent = `Sai: ${matchingMistakes}`;
    if (quizProgressBar) {
        const pct = total > 0 ? Math.round((matchingMatchedCount / total) * 100) : 0;
        quizProgressBar.style.width = `${pct}%`;
    }
}

function handleMatchCardClick(side, item, btnEl) {
    if (matchingLocked || btnEl.classList.contains("is-matched")) return;

    if (side === "left") {
        if (matchingSelectedLeft && matchingSelectedLeft.el === btnEl) {
            btnEl.classList.remove("is-selected");
            matchingSelectedLeft = null;
            return;
        }
        if (matchingSelectedLeft && matchingSelectedLeft.el) {
            matchingSelectedLeft.el.classList.remove("is-selected");
        }
        matchingSelectedLeft = { id: item.id, word: item, el: btnEl };
        btnEl.classList.add("is-selected");
    } else {
        if (matchingSelectedRight && matchingSelectedRight.el === btnEl) {
            btnEl.classList.remove("is-selected");
            matchingSelectedRight = null;
            return;
        }
        if (matchingSelectedRight && matchingSelectedRight.el) {
            matchingSelectedRight.el.classList.remove("is-selected");
        }
        matchingSelectedRight = { id: item.id, el: btnEl };
        btnEl.classList.add("is-selected");
    }

    if (!matchingSelectedLeft || !matchingSelectedRight) return;

    const leftSel = matchingSelectedLeft;
    const rightSel = matchingSelectedRight;

    if (leftSel.id === rightSel.id) {
        leftSel.el.classList.remove("is-selected");
        rightSel.el.classList.remove("is-selected");
        leftSel.el.classList.add("is-matched");
        rightSel.el.classList.add("is-matched");
        leftSel.el.disabled = true;
        rightSel.el.disabled = true;

        speakWord(leftSel.word.word, null);
        recordDailyActivity();
        addXp(8);
        hapticFeedback(16);
        spawnSparkleBurst(rightSel.el, "easy");
        spawnFloatingFx("+8 XP", "fx-easy", rightSel.el);

        matchingMatchedCount++;
        matchingSelectedLeft = null;
        matchingSelectedRight = null;
        updateMatchingProgressUI();

        if (matchingMatchedCount >= matchingPairs.length) {
            hapticFeedback([20, 40, 20]);
            launchConfetti(55);
            stopMatchingTimer();
            if (matchingNextBtn) matchingNextBtn.classList.remove("hidden");
            showToast(`Hoàn thành ghép cặp trong ${formatMatchingTime(matchingSeconds)}!`);
        }
    } else {
        matchingLocked = true;
        matchingMistakes++;
        hapticFeedback([25, 40, 25]);
        addWrongWord(leftSel.id);
        updateMatchingProgressUI();

        leftSel.el.classList.remove("is-selected");
        rightSel.el.classList.remove("is-selected");
        leftSel.el.classList.add("is-wrong");
        rightSel.el.classList.add("is-wrong");

        setTimeout(() => {
            leftSel.el.classList.remove("is-wrong");
            rightSel.el.classList.remove("is-wrong");
            matchingSelectedLeft = null;
            matchingSelectedRight = null;
            matchingLocked = false;
        }, 450);
    }
}

function renderMatchingRound() {
    if (!matchingGrid) return;
    if (matchingOffset >= matchingPool.length) {
        matchingOffset = 0;
        matchingPool = shuffleArray(matchingPool);
    }

    matchingPairs = matchingPool.slice(matchingOffset, matchingOffset + 6);
    matchingSelectedLeft = null;
    matchingSelectedRight = null;
    matchingMatchedCount = 0;
    matchingMistakes = 0;
    matchingLocked = false;

    if (matchingNextBtn) matchingNextBtn.classList.add("hidden");
    matchingGrid.textContent = "";

    const leftCol = document.createElement("div");
    leftCol.className = "match-col";
    const rightCol = document.createElement("div");
    rightCol.className = "match-col";

    const leftItems = shuffleArray(matchingPairs);
    const rightItems = shuffleArray(matchingPairs);

    leftItems.forEach(item => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "match-card match-card-en";
        btn.textContent = item.word;
        btn.addEventListener("click", () => handleMatchCardClick("left", item, btn));
        leftCol.appendChild(btn);
    });

    rightItems.forEach(item => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "match-card match-card-vi";
        btn.textContent = item.meaning;
        btn.addEventListener("click", () => handleMatchCardClick("right", item, btn));
        rightCol.appendChild(btn);
    });

    matchingGrid.appendChild(leftCol);
    matchingGrid.appendChild(rightCol);
    updateMatchingProgressUI();
    startMatchingTimer();
}

function startQuiz() {
    clearTimeout(quizAutoTimer);
    stopMatchingTimer();
    stopBlitzTimer();
    const pool = getActiveWordsPool();
    if (pool.length === 0) {
        if (practiceSource === "wrong") {
            showToast("Sổ từ sai đang trống!");
            switchTab("wrong");
        } else if (practiceSource === "starred") {
            showToast("Chưa có từ nào được đánh dấu sao!");
            loadBand(currentBand, false);
        } else if (practiceSource === "srs_due") {
            showToast("Không còn từ nào đến hạn ôn SRS!");
            loadBand(currentBand, false);
        }
        return;
    }

    if (quizMode === "part5") {
        if (blitzBar) blitzBar.classList.add("hidden");
        if (quizBox) quizBox.classList.add("hidden");
        if (quizResult) quizResult.classList.add("hidden");
        if (matchingBox) matchingBox.classList.add("hidden");
        const p5 = document.getElementById("part5Box");
        if (p5) p5.classList.remove("hidden");
        if (window.ToeicPart5) window.ToeicPart5.open();
        return;
    }

    const p5Box = document.getElementById("part5Box");
    if (p5Box) p5Box.classList.add("hidden");
    if (window.ToeicPart5) window.ToeicPart5.stop();

    if (quizMode === "matching") {
        if (blitzBar) blitzBar.classList.add("hidden");
        if (quizBox) quizBox.classList.add("hidden");
        if (quizResult) quizResult.classList.add("hidden");
        if (matchingBox) matchingBox.classList.remove("hidden");
        matchingPool = shuffleArray(pool);
        matchingOffset = 0;
        renderMatchingRound();
        return;
    }

    if (matchingBox) matchingBox.classList.add("hidden");

    // Dùng đúng bộ từ của phiên hiện tại (trùng khớp 100% với Flashcard), chỉ xáo trộn thứ tự câu hỏi
    quizList = shuffleArray(pool);
    quizIndex = 0;
    quizScore = 0;
    sessionMissedWords = [];

    if (quizMode === "blitz") {
        blitzCombo = 0;
        blitzCorrectCount = 0;
        blitzAnsweredCount = 0;
        blitzSecondsLeft = 60;
        isBlitzActive = true;
        syncWakeLockState();
        if (blitzBar) blitzBar.classList.remove("hidden");
        updateBlitzUI();
        blitzTimerInterval = setInterval(() => {
            blitzSecondsLeft--;
            updateBlitzUI();
            if (blitzSecondsLeft <= 0) {
                finishBlitzQuiz();
            }
        }, 1000);
    } else if (blitzBar) {
        blitzBar.classList.add("hidden");
    }

    if (quizBox) quizBox.classList.remove("hidden");
    if (quizResult) quizResult.classList.add("hidden");
    renderQuestion();
}

function buildDistractors(current) {
    const usedMeanings = new Set([current.meaning.trim().toLowerCase()]);
    const distractors = [];

    // Ưu tiên chọn đáp án nhiễu cùng mốc điểm để bài test sát thực tế
    const sameBand = shuffleArray(allVocab.filter(w => w.id !== current.id && w.level === current.level));
    const otherBand = shuffleArray(allVocab.filter(w => w.id !== current.id && w.level !== current.level));

    for (const candidate of [...sameBand, ...otherBand]) {
        const norm = candidate.meaning.trim().toLowerCase();
        if (!usedMeanings.has(norm)) {
            usedMeanings.add(norm);
            distractors.push(candidate);
            if (distractors.length === 3) break;
        }
    }

    return distractors;
}

function formatDictationHint(word, revealedCount) {
    const clean = String(word || "").trim();
    if (!clean) return "";
    let letterIndex = 0;
    const parts = Array.from(clean).map(ch => {
        if (/\s/.test(ch)) return "/";
        if (!/[a-zA-Z0-9]/.test(ch)) return ch;
        const out = letterIndex < revealedCount ? ch : "_";
        letterIndex++;
        return out;
    });
    return `${parts.join(" ")} (${letterIndex} chữ)`;
}

function renderQuestion() {
    if (quizList.length === 0) return;
    clearTimeout(quizAutoTimer);
    isAnswering = true;

    const current = quizList[quizIndex];
    const progressEl = document.getElementById("testProgress");
    const scoreEl = document.getElementById("testScore");
    if (quizMode === "blitz") {
        if (progressEl) progressEl.textContent = `Câu ${blitzAnsweredCount + 1} · Blitz`;
        if (scoreEl) scoreEl.textContent = `Điểm: ${quizScore}`;
    } else {
        if (progressEl) progressEl.textContent = `Câu ${quizIndex + 1} / ${quizList.length}`;
        if (scoreEl) scoreEl.textContent = `Điểm: ${quizScore}`;
    }

    quizPos.textContent = current.pos || "n";
    quizLevel.textContent = current.level || currentBand;
    quizFeedback.classList.add("hidden");
    quizFeedback.classList.remove("is-correct", "is-wrong");

    const percent = quizMode === "blitz"
        ? Math.max(0, Math.min(100, Math.round((blitzSecondsLeft / 60) * 100)))
        : Math.round(((quizIndex + 1) / quizList.length) * 100);
    if (quizProgressBar) quizProgressBar.style.width = `${percent}%`;
    if (quizWord) quizWord.classList.remove("quiz-word-cloze");

    if (quizMode === "dictation" || quizMode === "cloze") {
        quizOptions.classList.add("hidden");
        quizOptions.innerHTML = "";
        if (dictationForm) dictationForm.classList.remove("hidden");

        if (quizMode === "cloze") {
            if (quizPromptLabel) quizPromptLabel.textContent = `Điền từ còn thiếu: "${current.meaning}"`;
            if (quizWord) {
                const clozeEx = (getWordExamples(current)[0] || {}).en || current.example;
                renderClozeSentence(quizWord, clozeEx, current.word);
                quizWord.classList.add("quiz-word-cloze");
            }
        } else {
            if (quizPromptLabel) quizPromptLabel.textContent = "Nghe phát âm và gõ lại từ tiếng Anh";
            if (quizWord) quizWord.textContent = current.meaning;
        }

        if (quizIpa) {
            quizIpa.textContent = current.ipa || "";
            quizIpa.classList.add("hidden");
        }

        dictationRevealCount = 1;
        if (dictationHint) dictationHint.textContent = formatDictationHint(current.word, dictationRevealCount);
        if (dictationInput) {
            dictationInput.value = "";
            dictationInput.disabled = false;
            dictationInput.placeholder = quizMode === "cloze" ? "Gõ từ còn thiếu..." : "Nghe và gõ từ tiếng Anh...";
            dictationInput.classList.remove("is-correct", "is-wrong");
            setTimeout(() => dictationInput.focus(), 40);
        }
        if (dictationSubmitBtn) dictationSubmitBtn.disabled = false;
        if (dictationRevealBtn) {
            const letterTotal = String(current.word || "").replace(/[^a-zA-Z0-9]/g, "").length;
            dictationRevealBtn.disabled = dictationRevealCount >= letterTotal;
        }
        return;
    }

    quizOptions.classList.remove("hidden");
    if (dictationForm) dictationForm.classList.add("hidden");
    if (quizPromptLabel) {
        quizPromptLabel.textContent = quizMode === "blitz"
            ? "⚡ Speed Run: Chọn nhanh nghĩa đúng!"
            : "Chọn nghĩa đúng của từ sau";
    }

    quizWord.textContent = current.word;
    quizIpa.textContent = current.ipa || "";
    quizIpa.classList.remove("hidden");

    const distractors = buildDistractors(current);
    const options = shuffleArray([current, ...distractors]);
    quizOptions.innerHTML = "";

    const letters = ["A", "B", "C", "D"];

    options.forEach((opt, idx) => {
        const btn = document.createElement("button");
        btn.className = "option-btn";
        btn.type = "button";
        btn.dataset.correct = opt.id === current.id ? "true" : "false";

        const letterSpan = document.createElement("span");
        letterSpan.className = "option-letter";
        letterSpan.textContent = letters[idx];

        const textSpan = document.createElement("span");
        textSpan.className = "option-text";
        textSpan.textContent = opt.meaning;

        btn.appendChild(letterSpan);
        btn.appendChild(textSpan);

        btn.addEventListener("click", () => handleAnswer(btn, opt.id === current.id, current));
        quizOptions.appendChild(btn);
    });
}

function finalizeQuizAnswer(isCorrect, currentWord) {
    recordDailyActivity();
    const scoreEl = document.getElementById("testScore");

    if (quizMode === "blitz") {
        blitzAnsweredCount++;
        if (isCorrect) {
            blitzCorrectCount++;
            blitzCombo++;
            hapticFeedback(blitzCombo >= 5 ? [14, 24, 14] : 14);
            const mult = getBlitzMultiplier(blitzCombo);
            quizScore += 1 * mult;
            addXp(10);
            if (scoreEl) scoreEl.textContent = `Điểm: ${quizScore}`;
            if (practiceSource === "wrong" && autoRemoveWrongCheck && autoRemoveWrongCheck.checked && wrongWords[currentWord.id]) {
                removeWrongWord(currentWord.id, false);
            }
        } else {
            blitzCombo = 0;
            hapticFeedback([25, 35, 25]);
            addWrongWord(currentWord.id);
            if (!sessionMissedWords.some(w => w.id === currentWord.id)) {
                sessionMissedWords.push(currentWord);
            }
        }
        updateBlitzUI();
        if (isBlitzActive && blitzSecondsLeft > 0) {
            const delay = isCorrect ? 280 : 650;
            quizAutoTimer = setTimeout(advanceQuiz, delay);
        }
        return;
    }

    quizFeedback.classList.remove("hidden", "is-correct", "is-wrong");

    if (isCorrect) {
        quizScore++;
        addXp(10);
        hapticFeedback(15);
        if (scoreEl) scoreEl.textContent = `Điểm: ${quizScore}`;
        quizFeedback.classList.add("is-correct");

        if (practiceSource === "wrong" && autoRemoveWrongCheck.checked && wrongWords[currentWord.id]) {
            removeWrongWord(currentWord.id, false);
            feedbackBadge.textContent = "Chính xác! Đã xóa khỏi Sổ từ sai";
        } else {
            feedbackBadge.textContent = "Chính xác!";
        }
    } else {
        hapticFeedback([25, 40, 25]);
        addWrongWord(currentWord.id);
        if (!sessionMissedWords.some(w => w.id === currentWord.id)) {
            sessionMissedWords.push(currentWord);
        }

        quizFeedback.classList.add("is-wrong");
        feedbackBadge.textContent = "Chưa đúng · Đã thêm vào Sổ từ sai";
    }

    feedbackMeaning.textContent = `${currentWord.word} (${currentWord.pos}): ${currentWord.meaning}`;
    if (feedbackExample) {
        feedbackExample.textContent = "";
        const primaryEx = getWordExamples(currentWord)[0];
        if (primaryEx && primaryEx.en) {
            const enSpan = document.createElement("span");
            enSpan.className = "feedback-example-en";
            renderHighlightedExample(enSpan, primaryEx.en, currentWord.word);
            feedbackExample.appendChild(enSpan);
            if (primaryEx.vi) {
                const viSpan = document.createElement("span");
                viSpan.className = "feedback-example-vi";
                viSpan.textContent = primaryEx.vi;
                feedbackExample.appendChild(viSpan);
            }
        }
    }

    const delay = isCorrect ? 1050 : 2100;
    quizAutoTimer = setTimeout(advanceQuiz, delay);
}

function handleAnswer(clickedBtn, isCorrect, currentWord) {
    if (!isAnswering) return;
    isAnswering = false;

    const allOptionBtns = document.querySelectorAll("#quizOptions .option-btn");
    allOptionBtns.forEach(b => (b.disabled = true));

    if (isCorrect) {
        clickedBtn.classList.add("correct");
        spawnSparkleBurst(clickedBtn, "easy");
        spawnFloatingFx("+10 XP", "fx-easy", clickedBtn);
    } else {
        clickedBtn.classList.add("wrong");
        allOptionBtns.forEach(b => {
            if (b.dataset.correct === "true") {
                b.classList.add("correct");
            }
        });
    }

    finalizeQuizAnswer(isCorrect, currentWord);
}

const quizModeButtons = [
    { mode: "mcq", btn: quizModeMcq },
    { mode: "dictation", btn: quizModeDictation },
    { mode: "cloze", btn: quizModeCloze },
    { mode: "matching", btn: quizModeMatching },
    { mode: "blitz", btn: quizModeBlitz },
    { mode: "part5", btn: document.getElementById("quizModePart5") }
];

function setQuizMode(mode) {
    if (quizMode === mode) return;
    stopBlitzTimer();
    quizMode = mode;
    quizModeButtons.forEach(({ mode: m, btn }) => {
        if (btn) btn.classList.toggle("active", m === mode);
    });
    startQuiz();
}

quizModeButtons.forEach(({ mode, btn }) => {
    if (btn) {
        btn.addEventListener("click", () => setQuizMode(mode));
    }
});

if (matchingNextBtn) {
    matchingNextBtn.addEventListener("click", () => {
        matchingOffset += 6;
        renderMatchingRound();
    });
}

if (matchingRestartBtn) {
    matchingRestartBtn.addEventListener("click", () => {
        renderMatchingRound();
    });
}

if (dictationRevealBtn) {
    dictationRevealBtn.addEventListener("click", () => {
        if (!isAnswering || (quizMode !== "dictation" && quizMode !== "cloze") || !quizList[quizIndex]) return;
        const target = quizList[quizIndex].word || "";
        const letterTotal = target.replace(/[^a-zA-Z0-9]/g, "").length;
        if (dictationRevealCount < letterTotal) {
            dictationRevealCount++;
            if (dictationHint) dictationHint.textContent = formatDictationHint(target, dictationRevealCount);
        }
        dictationRevealBtn.disabled = dictationRevealCount >= letterTotal;
        if (dictationInput) dictationInput.focus();
    });
}

if (dictationForm) {
    dictationForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!isAnswering || (quizMode !== "dictation" && quizMode !== "cloze") || !quizList[quizIndex]) return;

        const currentWord = quizList[quizIndex];
        const typed = dictationInput ? dictationInput.value.trim().toLowerCase() : "";
        if (!typed) {
            if (dictationInput) dictationInput.focus();
            return;
        }

        isAnswering = false;
        const isCorrect = typed === currentWord.word.trim().toLowerCase();

        quizIpa.textContent = currentWord.ipa || "";
        quizIpa.classList.remove("hidden");

        if (dictationInput) {
            dictationInput.disabled = true;
            dictationInput.classList.add(isCorrect ? "is-correct" : "is-wrong");
        }
        if (dictationSubmitBtn) dictationSubmitBtn.disabled = true;
        if (dictationRevealBtn) dictationRevealBtn.disabled = true;

        finalizeQuizAnswer(isCorrect, currentWord);
    });
}

function advanceQuiz() {
    clearTimeout(quizAutoTimer);
    if (quizMode === "blitz") {
        if (!isBlitzActive || blitzSecondsLeft <= 0) return;
        quizIndex++;
        if (quizIndex >= quizList.length) {
            const pool = getActiveWordsPool();
            if (pool.length === 0) {
                finishBlitzQuiz();
                return;
            }
            quizList = shuffleArray(pool);
            quizIndex = 0;
        }
        renderQuestion();
        return;
    }
    quizIndex++;
    if (quizIndex < quizList.length) {
        renderQuestion();
    } else {
        showQuizResult();
    }
}

nextQuestionBtn.addEventListener("click", advanceQuiz);

function showQuizResult() {
    stopBlitzTimer();
    if (blitzBar) blitzBar.classList.add("hidden");
    document.getElementById("quizBox").classList.add("hidden");
    document.getElementById("quizResult").classList.remove("hidden");

    const total = quizList.length;
    const wrong = total - quizScore;
    const pct = total > 0 ? Math.round((quizScore / total) * 100) : 0;

    const resultPercentEl = document.getElementById("resultPercent");
    animatePercentCountUp(resultPercentEl, pct);
    document.getElementById("resultCorrectNum").textContent = quizScore;
    document.getElementById("resultWrongNum").textContent = wrong;

    const scopeText = practiceSource === "wrong"
        ? "trong Sổ từ sai"
        : practiceSource === "starred"
            ? "trong danh sách từ gắn sao ⭐"
            : practiceSource === "srs_due"
                ? "trong danh sách từ đến hạn SRS"
                : practiceSource === "history" && activeHistorySession
                    ? `ở ${activeHistorySession.title}`
                    : `ở phiên ${total} từ mốc ${currentBand}`;
    document.getElementById("finalScoreText").textContent = `Bạn trả lời đúng ${quizScore} / ${total} câu ${scopeText}`;

    // Lưu điểm cao nhất vào lịch sử phiên học
    if (practiceSource === "history" && activeHistorySession) {
        recordSessionQuizScore(activeHistorySession.id, quizScore);
    } else if (practiceSource === "session" && currentSessionRecordIdByBand[currentBand]) {
        recordSessionQuizScore(currentSessionRecordIdByBand[currentBand], quizScore);
    }

    const titleEl = document.getElementById("resultTitle");
    const ringEl = document.getElementById("resultRingCircle");

    if (pct >= 80) {
        titleEl.textContent = "Xuất sắc!";
        ringEl.style.stroke = "#10b981";
        launchConfetti(80);
    } else if (pct >= 70) {
        titleEl.textContent = "Rất tốt, tiếp tục phát huy!";
        ringEl.style.stroke = "#4f46e5";
        launchConfetti(45);
    } else if (pct >= 50) {
        titleEl.textContent = "Khá tốt, tiếp tục nhé!";
        ringEl.style.stroke = "#4f46e5";
    } else {
        titleEl.textContent = "Cần ôn thêm một chút!";
        ringEl.style.stroke = "#f59e0b";
    }

    const circumference = 2 * Math.PI * 50;
    ringEl.style.strokeDashoffset = circumference;
    requestAnimationFrame(() => {
        ringEl.style.strokeDashoffset = circumference * (1 - pct / 100);
    });

    // Hiển thị các từ sai vừa được lưu vào Sổ từ sai
    const missedBox = document.getElementById("resultMissedBox");
    const missedList = document.getElementById("resultMissedList");
    missedList.innerHTML = "";

    if (sessionMissedWords.length > 0) {
        missedBox.classList.remove("hidden");
        sessionMissedWords.forEach(w => {
            const chip = document.createElement("span");
            chip.className = "missed-chip";
            chip.textContent = `${w.word} — ${w.meaning}`;
            missedList.appendChild(chip);
        });
    } else {
        missedBox.classList.add("hidden");
    }
}

document.getElementById("quizAudioBtn").addEventListener("click", (e) => {
    if (quizList[quizIndex]) {
        speakWord(quizList[quizIndex].word, e.currentTarget);
    }
});

if (quizSlowAudioBtn) {
    quizSlowAudioBtn.addEventListener("click", (e) => {
        if (quizList[quizIndex]) {
            speakWord(quizList[quizIndex].word, e.currentTarget, { slow: true });
        }
    });
}

document.getElementById("retryTestBtn").addEventListener("click", startQuiz);

document.getElementById("newSetFromResultBtn").addEventListener("click", () => {
    loadBand(currentBand, true);
});

document.getElementById("backToStudyBtn").addEventListener("click", () => {
    switchTab("study");
});

document.getElementById("goToWrongListBtn").addEventListener("click", () => {
    switchTab("wrong");
});

// --- QUẢN LÝ SỔ TỪ LÀM SAI ---
function saveWrongWords() {
    localStorage.setItem(WRONG_KEY, JSON.stringify(wrongWords));
}

function addWrongWord(wordId) {
    const existing = wrongWords[wordId];
    wrongWords[wordId] = {
        id: wordId,
        wrongCount: existing ? existing.wrongCount + 1 : 1,
        addedAt: Date.now()
    };
    saveWrongWords();
    updateWrongBadges();
    scheduleCloudSync();
}

function removeWrongWord(wordId, showFeedback = true) {
    delete wrongWords[wordId];
    saveWrongWords();
    updateWrongBadges();
    scheduleCloudSync();
    if (activeTab === "wrong") {
        renderWrongList();
    }
    if (showFeedback) {
        showToast("Đã xóa từ khỏi Sổ từ sai");
    }
}

function getAllWrongWordObjects() {
    return Object.values(wrongWords)
        .sort((a, b) => b.addedAt - a.addedAt)
        .map(entry => {
            const wordObj = vocabById.get(entry.id);
            return wordObj ? { ...wordObj, wrongCount: entry.wrongCount, addedAt: entry.addedAt } : null;
        })
        .filter(Boolean);
}

function getFilteredWrongWordObjects() {
    const list = getAllWrongWordObjects();
    if (wrongFilter === "all") return list;
    return list.filter(w => w.level === wrongFilter);
}

function updateWrongBadges() {
    const total = Object.keys(wrongWords).length;
    wrongTabBadge.textContent = total;
    if (total > 0) {
        wrongTabBadge.classList.remove("hidden");
    } else {
        wrongTabBadge.classList.add("hidden");
    }
    wrongCountPill.textContent = `${total} từ`;
}

function renderWrongList() {
    const allWrong = getAllWrongWordObjects();
    const filtered = getFilteredWrongWordObjects();

    wrongCountPill.textContent = wrongFilter === "all"
        ? `${allWrong.length} từ`
        : `${filtered.length} / ${allWrong.length} từ`;

    wrongListEl.innerHTML = "";

    if (allWrong.length === 0) {
        wrongEmptyEl.classList.remove("hidden");
        wrongToolbar.classList.add("hidden");
        return;
    }

    wrongEmptyEl.classList.add("hidden");
    wrongToolbar.classList.remove("hidden");

    if (filtered.length === 0) {
        const note = document.createElement("div");
        note.className = "wrong-empty";
        note.innerHTML = `<h3>Không có từ sai ở mốc ${wrongFilter}</h3><p>Hãy chọn "Tất cả" hoặc mốc điểm khác để xem các từ đã lưu.</p>`;
        wrongListEl.appendChild(note);
        return;
    }

    filtered.forEach(item => {
        const card = document.createElement("article");
        card.className = "wrong-item";

        card.innerHTML = `
            <div class="wrong-item-top">
                <div>
                    <div class="wrong-word-head">
                        <span class="wrong-word-title"></span>
                        <span class="pos-tag"></span>
                        <span class="level-tag"></span>
                    </div>
                    <div class="wrong-word-ipa"></div>
                </div>
                <div class="wrong-item-actions">
                    <span class="wrong-times-badge"></span>
                    <button class="audio-btn icon-only" type="button" aria-label="Nghe phát âm" title="Nghe phát âm">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        </svg>
                    </button>
                    <button class="remove-wrong-btn" type="button" title="Xóa khỏi sổ từ sai">Đã thuộc ✓</button>
                </div>
            </div>
            <div class="wrong-item-meaning"></div>
            <div class="wrong-item-example"></div>
        `;

        card.querySelector(".wrong-word-title").textContent = item.word;
        card.querySelector(".pos-tag").textContent = item.pos;
        card.querySelector(".level-tag").textContent = item.level;
        card.querySelector(".wrong-word-ipa").textContent = item.ipa;
        card.querySelector(".wrong-times-badge").textContent = `Sai ${item.wrongCount} lần`;
        card.querySelector(".wrong-item-meaning").textContent = item.meaning;
        card.querySelector(".wrong-item-example").textContent = item.example || (getWordExamples(item)[0] || {}).en || "";

        const itemImgUrl = item.image_url || item.imageUrl;
        if (itemImgUrl) {
            const img = document.createElement("img");
            img.className = "wrong-item-img";
            img.src = itemImgUrl;
            img.alt = `Minh họa ${item.word}`;
            img.loading = "lazy";
            img.onerror = () => img.remove();
            card.appendChild(img);
        }

        card.querySelector(".audio-btn").addEventListener("click", (e) => {
            speakWord(item.word, e.currentTarget);
        });

        card.querySelector(".remove-wrong-btn").addEventListener("click", () => {
            removeWrongWord(item.id, true);
        });

        wrongListEl.appendChild(card);
    });
}

document.querySelectorAll("#wrongFilters .filter-chip").forEach(chip => {
    chip.addEventListener("click", () => {
        document.querySelectorAll("#wrongFilters .filter-chip").forEach(c => c.classList.remove("active"));
        chip.classList.add("active");
        wrongFilter = chip.dataset.filter;
        renderWrongList();
    });
});

document.getElementById("studyWrongBtn").addEventListener("click", () => {
    const list = getFilteredWrongWordObjects();
    if (list.length === 0) {
        showToast("Không có từ sai nào trong bộ lọc hiện tại");
        return;
    }
    practiceSource = "wrong";
    studyQueue = buildStudyQueue(list.slice(0, SESSION_SIZE));
    currentIndex = 0;
    switchTab("study");
    renderCard(false);
});

document.getElementById("testWrongBtn").addEventListener("click", () => {
    const list = getFilteredWrongWordObjects();
    if (list.length === 0) {
        showToast("Không có từ sai nào trong bộ lọc hiện tại");
        return;
    }
    practiceSource = "wrong";
    switchTab("test");
});

document.getElementById("clearWrongBtn").addEventListener("click", () => {
    if (Object.keys(wrongWords).length === 0) return;
    if (confirm("Bạn có chắc muốn xóa toàn bộ danh sách từ làm sai không?")) {
        wrongWords = {};
        saveWrongWords();
        updateWrongBadges();
        scheduleCloudSync();
        renderWrongList();
        if (practiceSource === "wrong") {
            loadBand(currentBand, false);
        }
        showToast("Đã xóa toàn bộ Sổ từ sai");
    }
});

document.getElementById("emptyGoTestBtn").addEventListener("click", () => {
    practiceSource = "session";
    switchTab("test");
});

// --- HIỂN THỊ TAB LỊCH SỬ PHIÊN HỌC ---
function formatSessionDate(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfToday - startOfDate) / 86400000);

    const timeStr = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    const dateStr = d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });

    if (diffDays === 0) return `Hôm nay · ${timeStr}`;
    if (diffDays === 1) return `Hôm qua · ${timeStr} (${dateStr})`;
    return `${dateStr} · ${timeStr}`;
}

function updateHistoryCoverage() {
    if (!historyCoverageText || !historyCoveragePct || !historyCoverageBar) return;
    const targetBand = historyFilter === "all" ? currentBand : historyFilter;
    const bandWords = allVocab.filter(w => w.level === targetBand);
    const seen = new Set();

    sessionHistory
        .filter(s => s.band === targetBand)
        .forEach(s => {
            if (Array.isArray(s.word_ids)) {
                s.word_ids.forEach(id => {
                    if (vocabById.has(Number(id))) seen.add(Number(id));
                });
            }
        });

    const total = bandWords.length;
    const covered = Math.min(seen.size, total);
    const pct = total > 0 ? Math.round((covered / total) * 100) : 0;

    historyCoverageText.textContent = `Mốc ${targetBand}: đã phủ ${covered} / ${total} từ (không trùng lặp)`;
    historyCoveragePct.textContent = `${pct}%`;
    historyCoverageBar.style.width = `${pct}%`;
}

function startHistoryReview(sessionObj, mode) {
    const words = (sessionObj.word_ids || [])
        .map(id => vocabById.get(Number(id)))
        .filter(Boolean);

    if (words.length === 0) {
        showToast("Phiên này không còn từ hợp lệ");
        return;
    }

    activeHistorySession = sessionObj;
    practiceSource = "history";
    studyQueue = buildStudyQueue(words);
    currentIndex = 0;

    if (mode === "test") {
        switchTab("test");
    } else {
        switchTab("study");
        renderCard(false);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast(`Đang mở lại ${sessionObj.title}`);
}

function renderHistoryList() {
    if (!historyListEl) return;
    updateHistoryBadges();
    updateHistoryCoverage();

    const filtered = historyFilter === "all"
        ? sessionHistory
        : sessionHistory.filter(s => s.band === historyFilter);

    if (historyCountPill) {
        historyCountPill.textContent = historyFilter === "all"
            ? `${sessionHistory.length} phiên`
            : `${filtered.length} / ${sessionHistory.length} phiên`;
    }

    historyListEl.innerHTML = "";

    if (sessionHistory.length === 0) {
        if (historyEmptyEl) historyEmptyEl.classList.remove("hidden");
        return;
    }

    if (historyEmptyEl) historyEmptyEl.classList.add("hidden");

    if (filtered.length === 0) {
        const note = document.createElement("div");
        note.className = "wrong-empty";
        note.innerHTML = `<h3>Chưa có phiên nào ở mốc ${historyFilter}</h3><p>Hãy chuyển sang mốc ${historyFilter} hoặc bấm "Tạo phiên 40 từ mới" để bắt đầu lưu lịch sử.</p>`;
        historyListEl.appendChild(note);
        return;
    }

    filtered.forEach(sess => {
        const words = (sess.word_ids || [])
            .map(id => vocabById.get(Number(id)))
            .filter(Boolean);
        const masteredInSess = words.filter(w => progress[w.id] === "easy").length;
        const isCurrentReview =
            practiceSource === "history" &&
            activeHistorySession &&
            Number(activeHistorySession.id) === Number(sess.id);

        const card = document.createElement("article");
        card.className = `history-card${isCurrentReview ? " is-active-review" : ""}`;

        card.innerHTML = `
            <div class="history-card-top">
                <div>
                    <div class="history-title-row">
                        <span class="history-title"></span>
                        <span class="level-tag"></span>
                    </div>
                    <div class="history-date"></div>
                </div>
                <button class="history-delete-btn" type="button" title="Xóa phiên này khỏi lịch sử" aria-label="Xóa phiên">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6M14 11v6" />
                    </svg>
                </button>
            </div>
            <div class="history-stats-row">
                <span class="history-pill">${words.length} từ</span>
                <span class="history-pill is-mastered">Đã thuộc: ${masteredInSess}/${words.length}</span>
                ${sess.best_score !== null && sess.best_score !== undefined ? `<span class="history-pill is-score">Test cao nhất: ${sess.best_score}/${words.length}</span>` : ""}
            </div>
            <div class="history-actions">
                <button class="btn-primary btn-sm history-study-btn" type="button">Ôn Flashcard</button>
                <button class="btn-secondary btn-sm history-test-btn" type="button">Làm Test</button>
                <button class="history-toggle-words-btn" type="button">Xem ${words.length} từ</button>
            </div>
            <div class="history-words-panel hidden"></div>
        `;

        card.querySelector(".history-title").textContent = sess.title;
        card.querySelector(".level-tag").textContent = sess.band;
        card.querySelector(".history-date").textContent = formatSessionDate(sess.created_at);

        const wordsPanel = card.querySelector(".history-words-panel");
        const toggleBtn = card.querySelector(".history-toggle-words-btn");

        toggleBtn.addEventListener("click", () => {
            const willShow = wordsPanel.classList.contains("hidden");
            if (willShow && wordsPanel.childElementCount === 0) {
                words.forEach(w => {
                    const chip = document.createElement("span");
                    const isKnown = progress[w.id] === "easy";
                    chip.className = `history-word-chip${isKnown ? " is-known" : ""}`;
                    const strong = document.createElement("strong");
                    strong.textContent = w.word;
                    const mean = document.createElement("span");
                    mean.textContent = `— ${w.meaning}${isKnown ? " ✓" : ""}`;
                    chip.appendChild(strong);
                    chip.appendChild(mean);
                    wordsPanel.appendChild(chip);
                });
            }
            wordsPanel.classList.toggle("hidden", !willShow);
            toggleBtn.textContent = willShow ? "Ẩn danh sách từ" : `Xem ${words.length} từ`;
        });

        card.querySelector(".history-study-btn").addEventListener("click", () => {
            startHistoryReview(sess, "study");
        });

        card.querySelector(".history-test-btn").addEventListener("click", () => {
            startHistoryReview(sess, "test");
        });

        card.querySelector(".history-delete-btn").addEventListener("click", () => {
            if (confirm(`Xóa "${sess.title}" khỏi lịch sử phiên học?`)) {
                deleteHistorySession(sess.id);
            }
        });

        historyListEl.appendChild(card);
    });
}

document.querySelectorAll("#historyFilters .filter-chip").forEach(chip => {
    chip.addEventListener("click", () => {
        document.querySelectorAll("#historyFilters .filter-chip").forEach(c => c.classList.remove("active"));
        chip.classList.add("active");
        historyFilter = chip.dataset.filter;
        renderHistoryList();
    });
});

const createNewHistorySessionBtn = document.getElementById("createNewHistorySessionBtn");
if (createNewHistorySessionBtn) {
    createNewHistorySessionBtn.addEventListener("click", () => {
        if (allVocab.length === 0) return;
        const targetBand = historyFilter === "all" ? currentBand : historyFilter;
        bandBtns.forEach(b => {
            const isTarget = b.dataset.band === targetBand;
            b.classList.toggle("active", isTarget);
            b.setAttribute("aria-selected", isTarget ? "true" : "false");
        });
        loadBand(targetBand, true);
        switchTab("study");
    });
}

// --- CHUYỂN MỐC ĐIỂM & TAB ---
bandBtns.forEach(btn => {
    btn.addEventListener("click", () => {
        bandBtns.forEach(b => {
            b.classList.remove("active");
            b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("active");
        btn.setAttribute("aria-selected", "true");
        loadBand(btn.dataset.band, false);
        sendPresenceHeartbeat();
        if (activeTab === "history") {
            renderHistoryList();
        }
    });
});

function switchTab(tabName) {
    clearTimeout(quizAutoTimer);
    if (tabName !== "study") {
        stopAutoPlay();
        if (window.ToeicMicShadowing) window.ToeicMicShadowing.stop();
    }
    if (tabName !== "test") {
        stopMatchingTimer();
        stopBlitzTimer();
        if (window.ToeicPart5) window.ToeicPart5.stop();
    }
    activeTab = tabName;

    const tabs = [
        { name: "study", btn: tabStudy, view: studyView },
        { name: "test", btn: tabTest, view: testView },
        { name: "wrong", btn: tabWrong, view: wrongView },
        { name: "history", btn: tabHistory, view: historyView },
        { name: "profile", btn: tabProfile, view: profileView }
    ];

    tabs.forEach(t => {
        if (!t.btn || !t.view) return;
        const isActive = t.name === tabName;
        t.btn.classList.toggle("active", isActive);
        t.btn.setAttribute("aria-selected", isActive ? "true" : "false");
        t.view.classList.toggle("hidden", !isActive);
    });

    updateSessionBar();
    sendPresenceHeartbeat();

    if (tabName === "study") {
        if (practiceSource === "session" && studyQueue.length === 0 && currentSessionWords.length > 0) {
            studyQueue = buildStudyQueue(currentSessionWords);
            currentIndex = 0;
        }
        renderCard(false);
    } else if (tabName === "test") {
        startQuiz();
    } else if (tabName === "wrong") {
        renderWrongList();
    } else if (tabName === "history") {
        renderStudyHeatmap();
        renderHistoryList();
    } else if (tabName === "profile") {
        renderProfileView();
    }
}

tabStudy.addEventListener("click", () => switchTab("study"));
tabTest.addEventListener("click", () => switchTab("test"));
tabWrong.addEventListener("click", () => switchTab("wrong"));
if (tabHistory) {
    tabHistory.addEventListener("click", () => switchTab("history"));
}
if (tabProfile) {
    tabProfile.addEventListener("click", () => switchTab("profile"));
}

// --- CHUỖI NGÀY HỌC LIÊN TIẾP (DAILY STREAK) ---
function getLocalDateStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function getYesterdayDateStr() {
    const now = new Date();
    return getLocalDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

function loadStreakData() {
    const raw = safeLoadJSON(STREAK_KEY, { streak: 0, lastDate: "", todayCount: 0 });
    const today = getLocalDateStr();
    const yesterday = getYesterdayDateStr();
    const streak = Number(raw.streak) || 0;
    const todayCount = Number(raw.todayCount) || 0;

    if (raw.lastDate === today) {
        return { streak, lastDate: today, todayCount };
    }
    if (raw.lastDate === yesterday) {
        return { streak, lastDate: yesterday, todayCount: 0 };
    }
    return { streak: 0, lastDate: "", todayCount: 0 };
}

function updateStreakBadge() {
    if (!streakBadge) return;
    streakBadge.textContent = `🔥 ${streakData.streak} ngày · ${streakData.todayCount}/${dailyGoal}`;
    streakBadge.title = `Chuỗi ngày học liên tiếp & mục tiêu ${dailyGoal} từ/ngày`;
    if (activeTab === "profile" && typeof renderProfileView === "function") {
        renderProfileView();
    }
}

function recordDailyActivity() {
    const today = getLocalDateStr();
    const yesterday = getYesterdayDateStr();

    if (streakData.lastDate === today) {
        streakData.todayCount += 1;
        if (streakData.streak < 1) streakData.streak = 1;
    } else {
        streakData.streak = streakData.lastDate === yesterday ? (streakData.streak || 0) + 1 : 1;
        streakData.lastDate = today;
        streakData.todayCount = 1;
    }

    try {
        localStorage.setItem(STREAK_KEY, JSON.stringify(streakData));
    } catch {}

    dailyLog[today] = (Number(dailyLog[today]) || 0) + 1;
    try {
        localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(dailyLog));
    } catch {}

    scheduleCloudSync();
    updateStreakBadge();
    if (streakBadge) {
        streakBadge.classList.remove("streak-pop");
        void streakBadge.offsetWidth;
        streakBadge.classList.add("streak-pop");
    }
    if (streakData.todayCount === dailyGoal) {
        hapticFeedback([25, 45, 25, 45, 40], "success");
        launchConfetti(70);
        showToast(`🎉 Xuất sắc! Bạn đã hoàn thành mục tiêu ${dailyGoal} từ hôm nay!`);
    }
    if (activeTab === "history") renderStudyHeatmap();
    if (activeTab === "profile") renderProfileView();
}

// --- PHÁO GIẤY CHÚC MỪNG (UPGRADED MULTI-SHAPE 60FPS CANVAS CONFETTI) ---
function launchConfetti(count = 65) {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:999;";
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    document.body.appendChild(canvas);

    const ctx = canvas.getContext("2d");
    const colors = ["#6366f1", "#10b981", "#f59e0b", "#0ea5e9", "#ec4899", "#8b5cf6", "#f43f5e", "#14b8a6"];
    const shapes = ["ribbon", "circle", "diamond"];
    const pieces = Array.from({ length: count }, (_, idx) => {
        const fromLeft = idx % 2 === 0;
        const spreadX = count >= 60 ? (fromLeft ? canvas.width * 0.16 : canvas.width * 0.84) : canvas.width * (0.25 + Math.random() * 0.5);
        return {
            x: spreadX + (Math.random() - 0.5) * 90,
            y: canvas.height * 0.42 + (Math.random() - 0.5) * 70,
            vx: count >= 60
                ? (fromLeft ? (2.5 + Math.random() * 8.5) : -(2.5 + Math.random() * 8.5))
                : (Math.random() - 0.5) * 12,
            vy: -Math.random() * 12 - 5,
            size: 5 + Math.random() * 6,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.28,
            tiltPhase: Math.random() * Math.PI * 2,
            tiltSpeed: 0.12 + Math.random() * 0.16,
            shape: shapes[idx % shapes.length],
            color: colors[Math.floor(Math.random() * colors.length)],
            life: 1
        };
    });

    const start = performance.now();
    function tick(now) {
        const elapsed = now - start;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        let alive = false;

        for (const p of pieces) {
            p.vx *= 0.992;
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.31;
            p.rot += p.vrot;
            p.tiltPhase += p.tiltSpeed;
            p.life = Math.max(0, 1 - elapsed / 2050);
            if (p.life > 0 && p.y < canvas.height + 24) {
                alive = true;
                ctx.save();
                ctx.globalAlpha = p.life;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.scale(1, Math.max(0.25, Math.abs(Math.cos(p.tiltPhase))));
                ctx.fillStyle = p.color;
                if (p.shape === "circle") {
                    ctx.beginPath();
                    ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
                    ctx.fill();
                } else if (p.shape === "diamond") {
                    ctx.beginPath();
                    ctx.moveTo(0, -p.size * 0.6);
                    ctx.lineTo(p.size * 0.48, 0);
                    ctx.lineTo(0, p.size * 0.6);
                    ctx.lineTo(-p.size * 0.48, 0);
                    ctx.closePath();
                    ctx.fill();
                } else {
                    ctx.fillRect(-p.size / 2, -p.size / 2, p.size * 1.15, p.size * 0.55);
                }
                ctx.restore();
            }
        }

        if (alive && elapsed < 2150) {
            requestAnimationFrame(tick);
        } else {
            canvas.remove();
        }
    }
    requestAnimationFrame(tick);
}

// --- KINETIC MOTION ENGINE v5 (FLOATING XP, SPARKLES, 3D TILT, RIPPLE, COUNT-UP) ---
const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

function spawnFloatingFx(text, variant = "fx-xp", anchorEl = null) {
    if (prefersReducedMotion()) return;
    const el = document.createElement("div");
    el.className = `floating-fx-pop ${variant}`;
    el.textContent = text;
    let x = window.innerWidth / 2;
    let y = Math.min(window.innerHeight * 0.42, 320);
    if (anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
        const rect = anchorEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            x = rect.left + rect.width / 2;
            y = rect.top + Math.min(rect.height * 0.35, 28);
        }
    }
    el.style.left = `${Math.max(56, Math.min(window.innerWidth - 56, x))}px`;
    el.style.top = `${Math.max(48, y)}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 960);
}

function spawnSparkleBurst(anchorEl = null, preset = "easy") {
    if (prefersReducedMotion()) return;
    let cx = window.innerWidth / 2;
    let cy = window.innerHeight * 0.45;
    if (anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
        const rect = anchorEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            cx = rect.left + rect.width / 2;
            cy = rect.top + rect.height / 2;
        }
    }
    const palette = preset === "easy"
        ? ["#10b981", "#34d399", "#0ea5e9", "#fbbf24", "#6366f1"]
        : ["#f59e0b", "#f97316", "#ec4899", "#6366f1", "#38bdf8"];

    const count = 10;
    for (let i = 0; i < count; i++) {
        const dot = document.createElement("span");
        dot.className = "fx-sparkle";
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const dist = 34 + Math.random() * 34;
        dot.style.left = `${cx}px`;
        dot.style.top = `${cy}px`;
        dot.style.background = palette[i % palette.length];
        dot.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
        dot.style.setProperty("--dy", `${Math.sin(angle) * dist}px`);
        document.body.appendChild(dot);
        setTimeout(() => dot.remove(), 660);
    }
}

function animatePercentCountUp(el, targetPct) {
    if (!el) return;
    const goal = Math.max(0, Math.min(100, Math.round(Number(targetPct) || 0)));
    if (prefersReducedMotion() || goal === 0) {
        el.textContent = `${goal}%`;
        return;
    }
    const start = performance.now();
    const duration = 680;
    function step(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = `${Math.round(goal * eased)}%`;
        if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
}

// Mount Swipe/Rate Stamp Badges + Interactive 3D Pointer Tilt & Specular Glare on Flashcard
(() => {
    if (!cardContainer || !flashcard) return;
    const stamps = [
        { cls: "stamp-easy", text: "THUỘC LÒNG ✓" },
        { cls: "stamp-forget", text: "ÔN LẠI ↺" },
        { cls: "stamp-hard", text: "HƠI NHỚ ~" }
    ];
    stamps.forEach(s => {
        if (!cardContainer.querySelector(`.${s.cls}`)) {
            const badge = document.createElement("div");
            badge.className = `card-swipe-stamp ${s.cls}`;
            badge.setAttribute("aria-hidden", "true");
            badge.textContent = s.text;
            cardContainer.appendChild(badge);
        }
    });

    const isFinePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!isFinePointer) return;

    let tiltRaf = null;
    cardContainer.addEventListener("pointermove", (e) => {
        if (prefersReducedMotion() || isRatingAnimating || flashcard.classList.contains("flipped") || flashcard.classList.contains("is-dragging")) {
            return;
        }
        const rect = cardContainer.getBoundingClientRect();
        const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const tiltY = (px - 0.5) * 11;
        const tiltX = (0.5 - py) * 9;

        if (tiltRaf) cancelAnimationFrame(tiltRaf);
        tiltRaf = requestAnimationFrame(() => {
            flashcard.classList.add("is-tilting");
            cardContainer.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
            cardContainer.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
            cardContainer.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
            cardContainer.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
            cardContainer.style.setProperty("--glare-opacity", "1");
        });
    });

    cardContainer.addEventListener("pointerleave", () => {
        if (tiltRaf) cancelAnimationFrame(tiltRaf);
        flashcard.classList.remove("is-tilting");
        cardContainer.style.setProperty("--tilt-x", "0deg");
        cardContainer.style.setProperty("--tilt-y", "0deg");
        cardContainer.style.setProperty("--glare-opacity", "0");
    });
})();

// Global Tactile Press Ripple on Interactive Buttons
document.addEventListener("pointerdown", (e) => {
    if (prefersReducedMotion()) return;
    const btn = e.target.closest(".btn-primary, .btn-srs, .band-btn, .option-btn, .tab-btn, .match-card");
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;
    btn.classList.add("ripple-host");
    const size = Math.max(rect.width, rect.height) * 0.9;
    const ripple = document.createElement("span");
    ripple.className = "tap-ripple";
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left}px`;
    ripple.style.top = `${e.clientY - rect.top}px`;
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 550);
});

// --- THỐNG KÊ SRS 4 CHỈ SỐ & BẢN ĐỒ NHIỆT 28 NGÀY ---
function getHeatmapLevelClass(count) {
    if (count >= 30) return "lvl-4";
    if (count >= 15) return "lvl-3";
    if (count >= 5) return "lvl-2";
    if (count >= 1) return "lvl-1";
    return "lvl-0";
}

function renderStudyHeatmap() {
    const totalCount = allVocab.length;
    let studiedCount = 0;
    let masteredCountVal = 0;
    let dueCount = 0;
    const nowTs = Date.now();

    allVocab.forEach(w => {
        const rate = progress[w.id];
        const isSkipped = skippedIds.has(Number(w.id));
        const srsEntry = srsSchedule[w.id];
        const isSrsDue = Boolean(srsEntry && Number.isFinite(Number(srsEntry.nextReviewAt)) && Number(srsEntry.nextReviewAt) <= nowTs);
        if (rate) studiedCount++;
        if (rate === "easy" || isSkipped) masteredCountVal++;
        if (isSrsDue || (!srsEntry && (rate === "forget" || rate === "hard")) || wrongWords[w.id]) dueCount++;
    });

    if (srsStatTotal) srsStatTotal.textContent = String(totalCount);
    if (srsStatStudied) srsStatStudied.textContent = String(studiedCount);
    if (srsStatMastered) srsStatMastered.textContent = String(masteredCountVal);
    if (srsStatDue) srsStatDue.textContent = String(dueCount);

    const now = new Date();
    let total28 = 0;

    if (activityHeatmap) {
        activityHeatmap.textContent = "";
    }

    for (let i = 27; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = getLocalDateStr(d);
        const count = Number(dailyLog[key]) || 0;
        total28 += count;

        if (activityHeatmap) {
            const cell = document.createElement("div");
            cell.className = `heatmap-cell ${getHeatmapLevelClass(count)}`;
            const dd = String(d.getDate()).padStart(2, "0");
            const mm = String(d.getMonth() + 1).padStart(2, "0");
            const label = `${dd}/${mm}: ${count} lượt học`;
            cell.title = label;
            cell.setAttribute("aria-label", label);
            activityHeatmap.appendChild(cell);
        }
    }

    if (heatmapTotalPill) {
        heatmapTotalPill.textContent = `${total28} lượt học`;
    }
}

// --- MODAL TRA TỪ NHANH & QUẢN LÝ TỪ ĐÃ BỎ QUA ---
function findExclusiveDictSection(elA, elB, excludedEl) {
    if (!elA || !quickDictModal) return null;
    let node = elA.parentElement;
    while (node && !node.classList.contains("modal-card") && node !== quickDictModal) {
        if ((!elB || node.contains(elB)) && (!excludedEl || !node.contains(excludedEl))) {
            return node;
        }
        node = node.parentElement;
    }
    return null;
}

function createQuickDictAudioBtn(word) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "audio-btn icon-only dict-audio-btn";
    btn.setAttribute("aria-label", `Nghe phát âm ${word}`);
    btn.title = "Nghe phát âm";
    btn.innerHTML = `
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        </svg>
    `;
    btn.addEventListener("click", () => speakWord(word, btn));
    return btn;
}

function renderQuickDictSearch() {
    if (!quickDictList) return;
    const query = quickDictInput ? quickDictInput.value.trim().toLowerCase() : "";
    const matches = (query
        ? allVocab.filter(item =>
            String(item.word || "").toLowerCase().includes(query) ||
            String(item.meaning || "").toLowerCase().includes(query)
        )
        : allVocab
    ).slice(0, 30);

    quickDictList.textContent = "";
    if (matches.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dict-empty";
        empty.textContent = "Không tìm thấy từ vựng phù hợp.";
        quickDictList.appendChild(empty);
        return;
    }

    matches.forEach(item => {
        const row = document.createElement("div");
        row.className = "quick-dict-item";

        const info = document.createElement("div");
        info.className = "quick-dict-main";

        const head = document.createElement("div");
        head.className = "quick-dict-head";

        const wordSpan = document.createElement("span");
        wordSpan.className = "quick-dict-word";
        wordSpan.textContent = item.word;

        const posSpan = document.createElement("span");
        posSpan.className = "pos-tag";
        posSpan.textContent = item.pos || "";

        const levelSpan = document.createElement("span");
        levelSpan.className = "level-tag";
        levelSpan.textContent = item.level || "";

        head.appendChild(wordSpan);
        if (item.pos) head.appendChild(posSpan);
        if (item.level) head.appendChild(levelSpan);

        const meaningDiv = document.createElement("div");
        meaningDiv.className = "quick-dict-meaning";
        meaningDiv.textContent = item.ipa ? `${item.ipa} · ${item.meaning}` : item.meaning;

        info.appendChild(head);
        info.appendChild(meaningDiv);

        const actions = document.createElement("div");
        actions.className = "quick-dict-actions";
        actions.appendChild(createQuickDictAudioBtn(item.word));

        row.appendChild(info);
        row.appendChild(actions);
        quickDictList.appendChild(row);
    });
}

function restoreSkippedWord(wordId) {
    const numId = Number(wordId);
    const wordObj = vocabById.get(numId);
    skippedIds.delete(numId);
    saveSkippedIds();
    updateSkippedBadge();

    if (progress[numId] === "easy") {
        delete progress[numId];
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
        } catch {}
    }

    const pool = getActiveWordsPool();
    if (wordObj && pool.some(w => Number(w.id) === numId) && !studyQueue.some(w => Number(w.id) === numId)) {
        studyQueue.push(wordObj);
    }

    updateAllBandStats();
    updateSrsDueBanner();
    scheduleCloudSync();
    if (activeTab === "study") renderCard(false);
    if (activeTab === "history") renderStudyHeatmap();
    renderSkippedWordsList();
    showToast(wordObj ? `Đã khôi phục "${wordObj.word}" vào danh sách ôn` : "Đã khôi phục từ vựng");
}

function renderSkippedWordsList() {
    updateSkippedBadge();
    if (!skippedWordsList) return;

    const skippedWords = [...skippedIds]
        .map(id => vocabById.get(Number(id)))
        .filter(Boolean);

    if (restoreAllSkippedBtn) {
        restoreAllSkippedBtn.disabled = skippedWords.length === 0;
    }

    skippedWordsList.textContent = "";
    if (skippedWords.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dict-empty";
        empty.textContent = "Chưa có từ nào được bỏ qua.";
        skippedWordsList.appendChild(empty);
        return;
    }

    skippedWords.forEach(item => {
        const row = document.createElement("div");
        row.className = "quick-dict-item";

        const info = document.createElement("div");
        info.className = "quick-dict-main";

        const head = document.createElement("div");
        head.className = "quick-dict-head";

        const wordSpan = document.createElement("span");
        wordSpan.className = "quick-dict-word";
        wordSpan.textContent = item.word;

        const levelSpan = document.createElement("span");
        levelSpan.className = "level-tag";
        levelSpan.textContent = item.level || "";

        head.appendChild(wordSpan);
        if (item.level) head.appendChild(levelSpan);

        const meaningDiv = document.createElement("div");
        meaningDiv.className = "quick-dict-meaning";
        meaningDiv.textContent = item.meaning;

        info.appendChild(head);
        info.appendChild(meaningDiv);

        const actions = document.createElement("div");
        actions.className = "quick-dict-actions";
        actions.appendChild(createQuickDictAudioBtn(item.word));

        const restoreBtn = document.createElement("button");
        restoreBtn.type = "button";
        restoreBtn.className = "btn-secondary btn-sm dict-restore-btn";
        restoreBtn.textContent = "Ôn lại";
        restoreBtn.addEventListener("click", () => restoreSkippedWord(item.id));
        actions.appendChild(restoreBtn);

        row.appendChild(info);
        row.appendChild(actions);
        skippedWordsList.appendChild(row);
    });
}

function switchDictTab(tab) {
    activeDictTab = tab === "skipped" ? "skipped" : tab === "starred" ? "starred" : tab === "decks" ? "decks" : "search";
    const isSearch = activeDictTab === "search";
    const isSkipped = activeDictTab === "skipped";
    const isStarred = activeDictTab === "starred";
    const isDecks = activeDictTab === "decks";
    const dictTabDecks = document.getElementById("dictTabDecks");
    const dictPanelDecks = document.getElementById("dictPanelDecks");

    if (dictTabSearch) {
        dictTabSearch.classList.toggle("active", isSearch);
        dictTabSearch.setAttribute("aria-selected", isSearch ? "true" : "false");
    }
    if (dictTabSkipped) {
        dictTabSkipped.classList.toggle("active", isSkipped);
        dictTabSkipped.setAttribute("aria-selected", isSkipped ? "true" : "false");
    }
    if (dictTabStarred) {
        dictTabStarred.classList.toggle("active", isStarred);
        dictTabStarred.setAttribute("aria-selected", isStarred ? "true" : "false");
    }
    if (dictTabDecks) {
        dictTabDecks.classList.toggle("active", isDecks);
        dictTabDecks.setAttribute("aria-selected", isDecks ? "true" : "false");
    }

    const searchSection = dictPanelSearch || findExclusiveDictSection(quickDictList, quickDictInput, skippedWordsList);
    const skippedSection = dictPanelSkipped || findExclusiveDictSection(skippedWordsList, restoreAllSkippedBtn, quickDictList);

    if (searchSection && skippedSection && searchSection !== skippedSection) {
        searchSection.classList.toggle("hidden", !isSearch);
        skippedSection.classList.toggle("hidden", !isSkipped);
    } else {
        if (quickDictInput) quickDictInput.classList.toggle("hidden", !isSearch);
        if (quickDictList) quickDictList.classList.toggle("hidden", !isSearch);
        if (skippedWordsList) skippedWordsList.classList.toggle("hidden", !isSkipped);
        if (restoreAllSkippedBtn) restoreAllSkippedBtn.classList.toggle("hidden", !isSkipped);
    }

    if (dictPanelStarred) {
        dictPanelStarred.classList.toggle("hidden", !isStarred);
    } else if (starredWordsList) {
        starredWordsList.classList.toggle("hidden", !isStarred);
    }
    if (dictPanelDecks) {
        dictPanelDecks.classList.toggle("hidden", !isDecks);
    }

    if (isSearch) {
        renderQuickDictSearch();
        if (quickDictInput) setTimeout(() => quickDictInput.focus(), 40);
    } else if (isSkipped) {
        renderSkippedWordsList();
    } else if (isDecks) {
        if (window.ToeicCustomDecks) {
            window.ToeicCustomDecks.renderDecksPanel(document.getElementById("customDecksPanel"));
        }
    } else {
        renderStarredWordsList();
    }
}

function openQuickDictModal(initialTab = "search") {
    if (!quickDictModal) return;
    stopAutoPlay();
    quickDictModal.classList.remove("hidden");
    updateSkippedBadge();
    updateStarredBadge();
    switchDictTab(initialTab);
}

function closeQuickDictModal() {
    if (!quickDictModal) return;
    quickDictModal.classList.add("hidden");
}

if (quickDictBtn) {
    quickDictBtn.addEventListener("click", () => openQuickDictModal("search"));
}
if (closeQuickDictBtn) {
    closeQuickDictBtn.addEventListener("click", closeQuickDictModal);
}
if (quickDictModal) {
    quickDictModal.addEventListener("click", (e) => {
        if (e.target === quickDictModal) closeQuickDictModal();
    });
}
if (dictTabSearch) {
    dictTabSearch.addEventListener("click", () => switchDictTab("search"));
}
if (dictTabSkipped) {
    dictTabSkipped.addEventListener("click", () => switchDictTab("skipped"));
}
if (dictTabStarred) {
    dictTabStarred.addEventListener("click", () => switchDictTab("starred"));
}
if (quickDictInput) {
    quickDictInput.addEventListener("input", renderQuickDictSearch);
}
if (restoreAllSkippedBtn) {
    restoreAllSkippedBtn.addEventListener("click", () => {
        if (skippedIds.size === 0) return;
        skippedIds.forEach(id => {
            if (progress[id] === "easy") {
                delete progress[id];
            }
        });
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
        } catch {}

        skippedIds.clear();
        saveSkippedIds();
        updateSkippedBadge();

        const pool = getActiveWordsPool();
        if (pool.length > 0) {
            studyQueue = buildStudyQueue(pool);
            if (currentIndex >= studyQueue.length) currentIndex = 0;
        }

        updateAllBandStats();
        updateSrsDueBanner();
        scheduleCloudSync();
        if (activeTab === "study") renderCard(false);
        if (activeTab === "history") renderStudyHeatmap();
        renderSkippedWordsList();
        showToast("Đã khôi phục toàn bộ từ đã bỏ qua");
    });
}

// --- HIGHLIGHT TỪ VỰNG TRONG CÂU VÍ DỤ (CHỐNG XSS) ---
function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderHighlightedExample(el, sentence, targetWord) {
    if (!el) return;
    el.textContent = "";
    const text = String(sentence || "");
    const target = String(targetWord || "").trim();
    if (!text) return;
    if (!target) {
        el.appendChild(document.createTextNode(text));
        return;
    }

    const variants = [`${escapeRegExp(target)}(?:s|es|ed|ing)?`];
    if (target.length > 2 && /e$/i.test(target)) {
        variants.push(`${escapeRegExp(target.slice(0, -1))}(?:ed|ing|es|s)`);
    } else if (target.length > 2 && /[^aeiou]y$/i.test(target)) {
        variants.push(`${escapeRegExp(target.slice(0, -1))}(?:ies|ied|ying)`);
    }
    const regex = new RegExp(`\\b(${variants.join("|")})\\b`, "gi");

    let lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            el.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        const mark = document.createElement("mark");
        mark.className = "vocab-highlight";
        mark.textContent = match[0];
        el.appendChild(mark);
        lastIndex = regex.lastIndex;
        if (match[0].length === 0) regex.lastIndex++;
    }
    if (lastIndex < text.length) {
        el.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
}

// --- PHÁT ÂM DUAL-ENGINE (MOBILE-PROOF /API/TTS + WEB SPEECH FALLBACK) ---
const ttsAudio = new Audio();
ttsAudio.preload = "auto";
let lastTtsUrl = "";
let activeSpeakingBtn = null;
let speechVoices = [];
let ttsCallToken = 0;

function updateAccentButtonUI() {
    if (accentToggleBtn) {
        accentToggleBtn.textContent = currentAccent === "uk" ? "🇬🇧 UK" : "🇺🇸 US";
    }
    if (typeof updateProfileSettingsUI === "function") {
        updateProfileSettingsUI();
    }
}

function loadSpeechVoices() {
    if (!("speechSynthesis" in window)) return;
    speechVoices = window.speechSynthesis.getVoices() || [];
}

if ("speechSynthesis" in window) {
    loadSpeechVoices();
    if ("onvoiceschanged" in window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = loadSpeechVoices;
    }
}

function setSpeakingBtn(btnEl, speaking) {
    if (activeSpeakingBtn && activeSpeakingBtn !== btnEl) {
        activeSpeakingBtn.classList.remove("speaking");
        activeSpeakingBtn = null;
    }
    if (!btnEl) return;
    if (speaking) {
        btnEl.classList.add("speaking");
        activeSpeakingBtn = btnEl;
    } else {
        btnEl.classList.remove("speaking");
        if (activeSpeakingBtn === btnEl) activeSpeakingBtn = null;
    }
}

function pickVoiceForAccent(accent) {
    if (!speechVoices.length) loadSpeechVoices();
    const targetLang = accent === "uk" ? "en-gb" : "en-us";
    const exact = speechVoices.find(v => (v.lang || "").toLowerCase().replace("_", "-") === targetLang);
    if (exact) return exact;
    const prefix = speechVoices.find(v => (v.lang || "").toLowerCase().replace("_", "-").startsWith(targetLang));
    if (prefix) return prefix;
    return speechVoices.find(v => (v.lang || "").toLowerCase().startsWith("en")) || null;
}

function speakWithWebSpeech(text, btnEl, opts = {}) {
    if (!("speechSynthesis" in window)) {
        setSpeakingBtn(btnEl, false);
        if (typeof opts.onEnd === "function") opts.onEnd();
        return;
    }
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
        synth.cancel();
    }
    if (synth.paused) {
        synth.resume();
    }

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = currentAccent === "uk" ? "en-GB" : "en-US";
    const voice = pickVoiceForAccent(currentAccent);
    if (voice) utter.voice = voice;
    utter.rate = typeof opts.rate === "number" ? opts.rate : (opts.slow ? 0.72 : 0.95);

    setSpeakingBtn(btnEl, true);
    let done = false;
    const clear = () => {
        if (done) return;
        done = true;
        setSpeakingBtn(btnEl, false);
        if (typeof opts.onEnd === "function") opts.onEnd();
    };
    utter.onend = clear;
    utter.onerror = clear;

    synth.speak(utter);
}

function speakWord(text, btnEl, opts = {}) {
    const cleanText = String(text || "").trim();
    const notifyEnd = typeof opts.onEnd === "function" ? opts.onEnd : null;
    if (!cleanText) {
        if (notifyEnd) notifyEnd();
        return;
    }

    const token = ++ttsCallToken;
    let fallbackTriggered = false;
    let endNotified = false;
    const callOnEnd = () => {
        if (endNotified) return;
        endNotified = true;
        if (notifyEnd) notifyEnd();
    };

    const triggerFallback = () => {
        if (token !== ttsCallToken || fallbackTriggered) return;
        fallbackTriggered = true;
        speakWithWebSpeech(cleanText, btnEl, { ...opts, onEnd: callOnEnd });
    };

    ttsAudio.onended = null;
    ttsAudio.onerror = null;
    ttsAudio.pause();

    const rate = typeof opts.rate === "number" ? opts.rate : (opts.slow ? 0.75 : 1.0);
    const url = `/api/tts?text=${encodeURIComponent(cleanText)}&accent=${currentAccent}`;

    setSpeakingBtn(btnEl, true);
    if (lastTtsUrl === url && ttsAudio.readyState >= 2) {
        ttsAudio.currentTime = 0;
    } else {
        lastTtsUrl = url;
        ttsAudio.src = url;
    }
    ttsAudio.playbackRate = rate;

    ttsAudio.onended = () => {
        if (token === ttsCallToken) {
            setSpeakingBtn(btnEl, false);
            callOnEnd();
        }
    };
    ttsAudio.onerror = triggerFallback;

    try {
        const playPromise = ttsAudio.play();
        if (playPromise && typeof playPromise.then === "function") {
            playPromise
                .then(() => {
                    if (token === ttsCallToken) {
                        ttsAudio.playbackRate = rate;
                    }
                })
                .catch(triggerFallback);
        }
    } catch {
        triggerFallback();
    }
}

// --- MODAL GỬI GÓP Ý / FEEDBACK CHO ADMIN ---
function setFeedbackRating(rating) {
    feedbackRating = Math.min(5, Math.max(1, Number(rating) || 5));
    if (!feedbackStars) return;
    feedbackStars.querySelectorAll(".star-btn").forEach(btn => {
        const starVal = Number(btn.dataset.star);
        btn.classList.toggle("active", starVal <= feedbackRating);
    });
}

function showFeedbackError(msg) {
    if (!feedbackError) return;
    if (msg) {
        feedbackError.textContent = msg;
        feedbackError.classList.remove("hidden");
    } else {
        feedbackError.textContent = "";
        feedbackError.classList.add("hidden");
    }
}

function openFeedbackModal() {
    if (!feedbackModal) return;
    stopAutoPlay();
    if (feedbackForm) feedbackForm.reset();
    setFeedbackRating(5);
    showFeedbackError("");
    feedbackModal.classList.remove("hidden");
    if (feedbackMessage) setTimeout(() => feedbackMessage.focus(), 50);
}

function closeFeedbackModal() {
    if (!feedbackModal) return;
    feedbackModal.classList.add("hidden");
}

if (openFeedbackBtn) {
    openFeedbackBtn.addEventListener("click", openFeedbackModal);
}
if (closeFeedbackBtn) {
    closeFeedbackBtn.addEventListener("click", closeFeedbackModal);
}
if (cancelFeedbackBtn) {
    cancelFeedbackBtn.addEventListener("click", closeFeedbackModal);
}
if (feedbackModal) {
    feedbackModal.addEventListener("click", (e) => {
        if (e.target === feedbackModal) closeFeedbackModal();
    });
}
if (feedbackStars) {
    feedbackStars.querySelectorAll(".star-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            setFeedbackRating(btn.dataset.star);
        });
    });
}
if (feedbackForm) {
    feedbackForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        showFeedbackError("");

        const message = feedbackMessage ? feedbackMessage.value.trim() : "";
        const category = feedbackCategory ? feedbackCategory.value : "other";
        if (!message) {
            showFeedbackError("Vui lòng nhập nội dung góp ý.");
            if (feedbackMessage) feedbackMessage.focus();
            return;
        }

        const prevText = submitFeedbackBtn ? submitFeedbackBtn.textContent : "Gửi góp ý";
        if (submitFeedbackBtn) {
            submitFeedbackBtn.disabled = true;
            submitFeedbackBtn.textContent = "Đang gửi...";
        }

        try {
            const res = await fetch("/api/feedback", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({
                    rating: feedbackRating,
                    category,
                    message
                })
            });

            if (res.status === 201 || res.ok) {
                closeFeedbackModal();
                showToast("Cảm ơn bạn! Góp ý đã được gửi tới Admin.");
                return;
            }

            const errData = await res.json().catch(() => ({}));
            showFeedbackError(errData.error || `Không thể gửi góp ý (mã ${res.status}). Vui lòng thử lại.`);
        } catch {
            showFeedbackError("Không thể kết nối máy chủ để gửi góp ý. Vui lòng thử lại sau.");
        } finally {
            if (submitFeedbackBtn) {
                submitFeedbackBtn.disabled = false;
                submitFeedbackBtn.textContent = prevText;
            }
        }
    });
}

// --- MODAL THÊM TỪ MỚI VÀO DATABASE ---
function showFormError(msg) {
    if (!addWordError) return;
    if (msg) {
        addWordError.textContent = msg;
        addWordError.classList.remove("hidden");
    } else {
        addWordError.textContent = "";
        addWordError.classList.add("hidden");
    }
}

function updateImagePreview(src) {
    if (!imagePreviewBox || !imagePreviewImg) return;
    if (!src) {
        imagePreviewBox.classList.add("hidden");
        imagePreviewImg.removeAttribute("src");
        return;
    }
    imagePreviewBox.classList.remove("hidden");
    imagePreviewStatus.textContent = "Đang tải ảnh xem trước...";
    imagePreviewImg.onload = () => {
        imagePreviewStatus.textContent = "Ảnh hợp lệ ✓";
    };
    imagePreviewImg.onerror = () => {
        imagePreviewStatus.textContent = "Không tải được ảnh từ đường dẫn này";
    };
    imagePreviewImg.src = src;
}

function openAddWordModal() {
    if (!addWordModal) return;
    stopAutoPlay();
    if (dbMode === "postgresql" && !currentUser) {
        window.location.href = "login.html";
        return;
    }
    addWordForm.reset();
    uploadedImageDataUrl = "";
    inputLevel.value = currentBand;
    showFormError("");
    updateImagePreview("");
    addWordModal.classList.remove("hidden");
    setTimeout(() => inputWord.focus(), 50);
}

function closeAddWordModal() {
    if (!addWordModal) return;
    addWordModal.classList.add("hidden");
}

function compressImageFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error("File không phải ảnh hợp lệ"));
            img.onload = () => {
                const maxWidth = 480;
                const scale = Math.min(1, maxWidth / img.width);
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL("image/jpeg", 0.78));
            };
            img.src = reader.result;
        };
        reader.readAsDataURL(file);
    });
}

if (openAddWordBtn) {
    openAddWordBtn.addEventListener("click", openAddWordModal);
}
if (closeAddWordBtn) {
    closeAddWordBtn.addEventListener("click", closeAddWordModal);
}
if (cancelAddWordBtn) {
    cancelAddWordBtn.addEventListener("click", closeAddWordModal);
}
if (addWordModal) {
    addWordModal.addEventListener("click", (e) => {
        if (e.target === addWordModal) closeAddWordModal();
    });
}
if (inputImageUrl) {
    inputImageUrl.addEventListener("input", () => {
        uploadedImageDataUrl = "";
        const val = inputImageUrl.value.trim();
        updateImagePreview(val);
    });
}
if (inputImageFile) {
    inputImageFile.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
            const dataUrl = await compressImageFile(file);
            uploadedImageDataUrl = dataUrl;
            inputImageUrl.value = "";
            updateImagePreview(dataUrl);
            showFormError("");
        } catch (err) {
            showFormError(err.message || "Không xử lý được ảnh");
        }
    });
}
if (clearImageBtn) {
    clearImageBtn.addEventListener("click", () => {
        uploadedImageDataUrl = "";
        inputImageUrl.value = "";
        inputImageFile.value = "";
        updateImagePreview("");
    });
}

function insertNewWordIntoApp(savedWord) {
    allVocab.push(savedWord);
    vocabById.set(savedWord.id, savedWord);

    // Chuyển sang mốc điểm của từ mới và đưa từ mới lên đầu để xem ngay
    currentBand = savedWord.level;
    bandBtns.forEach(b => {
        const isTarget = b.dataset.band === currentBand;
        b.classList.toggle("active", isTarget);
        b.setAttribute("aria-selected", isTarget ? "true" : "false");
    });

    practiceSource = "session";
    const existingSession = getOrCreateSessionForBand(currentBand).filter(w => w.id !== savedWord.id);
    currentSessionWords = [savedWord, ...existingSession].slice(0, SESSION_SIZE);
    sessionsByBand[currentBand] = currentSessionWords.map(w => w.id);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessionsByBand));

    studyQueue = buildStudyQueue(currentSessionWords);
    currentIndex = 0;

    updateAllBandStats();
    switchTab("study");
    renderCard(true);
}

function findDuplicateVocabWord(rawWord) {
    const normalized = String(rawWord || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!normalized) return null;
    return allVocab.find(
        w => String(w.word || "").replace(/\s+/g, " ").trim().toLowerCase() === normalized
    ) || null;
}

if (inputWord) {
    inputWord.addEventListener("input", () => {
        const dup = findDuplicateVocabWord(inputWord.value);
        if (dup) {
            showFormError(`Từ "${dup.word}" đã có sẵn trong kho (mốc ${dup.level}: ${dup.meaning}) — không thể thêm trùng!`);
            if (submitAddWordBtn) submitAddWordBtn.disabled = true;
        } else {
            showFormError("");
            if (submitAddWordBtn) submitAddWordBtn.disabled = false;
        }
    });
}

if (addWordForm) {
    addWordForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        showFormError("");

        const payload = {
            word: inputWord.value.replace(/\s+/g, " ").trim(),
            pos: inputPos.value.trim() || "n",
            ipa: inputIpa.value.trim(),
            meaning: inputMeaning.value.trim(),
            example: inputExample.value.trim(),
            level: inputLevel.value,
            image_url: uploadedImageDataUrl || inputImageUrl.value.trim() || null
        };

        if (!payload.word || !payload.meaning) {
            showFormError("Vui lòng nhập đầy đủ Từ tiếng Anh và Nghĩa tiếng Việt.");
            return;
        }

        const existingDup = findDuplicateVocabWord(payload.word);
        if (existingDup) {
            showFormError(`Từ "${existingDup.word}" đã có sẵn trong kho (mốc ${existingDup.level}: ${existingDup.meaning}) — không thể thêm trùng!`);
            return;
        }

        const prevBtnText = submitAddWordBtn.textContent;
        submitAddWordBtn.disabled = true;
        submitAddWordBtn.textContent = "Đang lưu...";

        try {
            const res = await fetch("/api/vocab", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                const data = await res.json();
                updateDbBadge("postgresql");
                insertNewWordIntoApp(data.word);
                addXp(25);
                closeAddWordModal();
                showToast(`Đã lưu "${data.word.word}" vào PostgreSQL!`);
                return;
            }

            if (res.status === 401) {
                localStorage.removeItem(AUTH_TOKEN_KEY);
                window.location.replace("login.html");
                return;
            }

            if (res.status === 400 || res.status === 409) {
                const errData = await res.json().catch(() => ({}));
                showFormError(errData.error || "Dữ liệu không hợp lệ hoặc từ đã tồn tại.");
                return;
            }

            throw new Error("API_UNAVAILABLE");
        } catch {
            // Fallback lưu vào localStorage khi đang chạy trên web tĩnh (GitHub Pages) hoặc chưa bật DB
            const dupLocal = findDuplicateVocabWord(payload.word);
            if (dupLocal) {
                showFormError(`Từ "${dupLocal.word}" đã có sẵn trong kho (mốc ${dupLocal.level}) — không thể thêm trùng!`);
                return;
            }

            const customWords = safeLoadJSON(CUSTOM_WORDS_KEY, []);
            const maxId = allVocab.reduce((m, w) => Math.max(m, Number(w.id) || 0), 0);
            const localWord = {
                id: maxId + 1,
                ...payload
            };
            customWords.push(localWord);
            localStorage.setItem(CUSTOM_WORDS_KEY, JSON.stringify(customWords));
            updateDbBadge("local");
            insertNewWordIntoApp(localWord);
            addXp(25);
            closeAddWordModal();
            showToast(`Đã thêm "${localWord.word}" (lưu tạm trình duyệt)`);
        } finally {
            submitAddWordBtn.disabled = false;
            submitAddWordBtn.textContent = prevBtnText;
        }
    });
}

// --- XÁC THỰC & CHUYỂN TRANG (LOGIN.HTML / ADMIN.HTML) ---
function getAuthToken() {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
}

function getAuthHeaders() {
    const token = getAuthToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
}

function updateAuthUI() {
    const isLoggedIn = Boolean(currentUser);
    const isAdmin = Boolean(currentUser && currentUser.role === "admin");
    const authSupported = dbMode === "postgresql";

    if (openLoginLink) openLoginLink.classList.toggle("hidden", isLoggedIn || !authSupported);
    if (adminPortalLink) adminPortalLink.classList.toggle("hidden", !isAdmin);
    if (userChip) userChip.classList.toggle("hidden", !isLoggedIn);

    if (isLoggedIn) {
        const display = currentUser.display_name || currentUser.username;
        if (userAvatar) userAvatar.textContent = display.charAt(0).toUpperCase();
        if (userChipName) userChipName.textContent = currentUser.username;
        if (userRoleTag) {
            userRoleTag.textContent = isAdmin ? "Admin" : "User";
            userRoleTag.classList.toggle("is-admin", isAdmin);
        }
    }
    if (typeof renderProfileView === "function") {
        renderProfileView();
    }
}

async function loadCurrentUser() {
    if (dbMode !== "postgresql") {
        currentUser = null;
        updateAuthUI();
        return true;
    }
    try {
        const res = await fetch("/api/auth", {
            headers: getAuthHeaders(),
            cache: "no-store"
        });
        if (res.ok) {
            const data = await res.json();
            currentUser = data.authenticated ? data.user : null;
            if (!currentUser) localStorage.removeItem(AUTH_TOKEN_KEY);
        } else {
            currentUser = null;
        }
    } catch {
        currentUser = null;
    }

    // Chưa đăng nhập trên PostgreSQL (trừ khi chọn học thử ?guest=1) -> sang trang đăng nhập riêng
    const isGuestPreview = new URLSearchParams(window.location.search).get("guest") === "1";
    if (!currentUser && !isGuestPreview) {
        window.location.replace("login.html");
        return false;
    }

    updateAuthUI();
    if (currentUser && typeof currentUser.xp === "number" && currentUser.xp > userXp) {
        userXp = currentUser.xp;
        try {
            localStorage.setItem(XP_KEY, String(userXp));
        } catch {}
        updateHeaderXpUI();
    }
    return true;
}

let cloudSyncTimer = null;
let isCloudSyncing = false;
let cloudSyncQueued = false;

function setCloudSyncPill(state) {
    if (!cloudSyncPill) return;
    if (dbMode !== "postgresql" || !currentUser || state === "hidden") {
        cloudSyncPill.classList.add("hidden");
        return;
    }
    cloudSyncPill.classList.remove("hidden");
    if (state === "syncing") {
        cloudSyncPill.textContent = "☁️ Đang lưu...";
        cloudSyncPill.title = "Đang đồng bộ dữ liệu học tập lên PostgreSQL...";
    } else if (state === "error") {
        cloudSyncPill.textContent = "☁️ Chưa đồng bộ";
        cloudSyncPill.title = "Không thể đồng bộ lúc này — dữ liệu vẫn được lưu tạm trên máy";
    } else {
        cloudSyncPill.textContent = "☁️ Đã đồng bộ";
        cloudSyncPill.title = "Tiến độ đã được đồng bộ đa thiết bị qua PostgreSQL";
    }
}

function normalizeSrsEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    const nextReviewAt = Number(entry.nextReviewAt);
    if (!Number.isFinite(nextReviewAt)) return null;
    const reps = Math.max(0, Math.round(Number(entry.reps) || 0));
    const easeRaw = Number(entry.ease);
    const ease = Number.isFinite(easeRaw) ? Math.min(2.8, Math.max(1.3, +easeRaw.toFixed(2))) : 2.5;
    const intervalDays = Math.max(0, Math.round(Number(entry.intervalDays) || 0));
    return { reps, ease, intervalDays, nextReviewAt };
}

async function pullCloudLearningState() {
    if (dbMode !== "postgresql" || !currentUser) return;
    try {
        const res = await fetch("/api/sync", {
            headers: getAuthHeaders(),
            cache: "no-store"
        });
        if (!res.ok) {
            setCloudSyncPill("error");
            return;
        }
        const data = await res.json();
        const state = data && data.state && typeof data.state === "object" ? data.state : null;
        if (!state) {
            setCloudSyncPill("synced");
            return;
        }

        const currentUserId = String(currentUser.id);
        let storedOwner = "";
        let lastSyncedTs = 0;
        try {
            storedOwner = localStorage.getItem(SYNC_OWNER_KEY) || "";
            lastSyncedTs = Number(localStorage.getItem(SYNC_TS_KEY) || 0) || 0;
        } catch {}
        const cloudUpdatedTs = state.updated_at ? Date.parse(state.updated_at) || 0 : 0;
        const isDifferentOwner = Boolean(storedOwner && storedOwner !== currentUserId);
        const cloudIsAuthoritative =
            Boolean(state.updated_at) &&
            (isDifferentOwner ||
                (!storedOwner && cloudUpdatedTs > 0) ||
                (!hasLocalDirtySync && cloudUpdatedTs > lastSyncedTs));

        if (cloudIsAuthoritative) {
            const nextProgress = {};
            const rankMap = { forget: 1, hard: 2, easy: 3 };
            const cloudProgress = state.progress && typeof state.progress === "object" && !Array.isArray(state.progress)
                ? state.progress
                : {};
            Object.entries(cloudProgress).forEach(([idStr, rate]) => {
                const numId = Number(idStr);
                if (vocabById.has(numId) && rankMap[rate]) nextProgress[numId] = rate;
            });
            progress = nextProgress;

            const nextSrs = {};
            const cloudSrs = state.srs_schedule && typeof state.srs_schedule === "object" && !Array.isArray(state.srs_schedule)
                ? state.srs_schedule
                : {};
            Object.entries(cloudSrs).forEach(([idStr, rawEntry]) => {
                const numId = Number(idStr);
                const cEntry = normalizeSrsEntry(rawEntry);
                if (vocabById.has(numId) && cEntry) nextSrs[numId] = cEntry;
            });
            srsSchedule = nextSrs;

            const nextWrong = {};
            const cloudWrong = state.wrong_words && typeof state.wrong_words === "object" && !Array.isArray(state.wrong_words)
                ? state.wrong_words
                : {};
            Object.entries(cloudWrong).forEach(([idStr, rawEntry]) => {
                const numId = Number(idStr);
                if (!vocabById.has(numId) || !rawEntry || typeof rawEntry !== "object") return;
                nextWrong[numId] = {
                    id: numId,
                    wrongCount: Math.max(1, Math.round(Number(rawEntry.wrongCount) || 1)),
                    addedAt: Math.max(0, Number(rawEntry.addedAt) || Date.now())
                };
            });
            wrongWords = nextWrong;

            starredIds = new Set(
                Array.isArray(state.starred_ids)
                    ? state.starred_ids.map(Number).filter(n => vocabById.has(n))
                    : []
            );
            skippedIds = new Set(
                Array.isArray(state.skipped_ids)
                    ? state.skipped_ids.map(Number).filter(n => vocabById.has(n))
                    : []
            );

            const nextNotes = {};
            const cloudNotes = state.notes && typeof state.notes === "object" && !Array.isArray(state.notes)
                ? state.notes
                : {};
            Object.entries(cloudNotes).forEach(([idStr, noteVal]) => {
                const numId = Number(idStr);
                if (vocabById.has(numId) && typeof noteVal === "string" && noteVal.trim()) {
                    nextNotes[numId] = noteVal.slice(0, 300);
                }
            });
            wordNotes = nextNotes;

            const nextDaily = {};
            const cloudDailyLog = state.daily_log && typeof state.daily_log === "object" && !Array.isArray(state.daily_log)
                ? state.daily_log
                : {};
            Object.entries(cloudDailyLog).forEach(([dateKey, countVal]) => {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
                const cNum = Math.max(0, Math.round(Number(countVal) || 0));
                if (cNum > 0) nextDaily[dateKey] = cNum;
            });
            dailyLog = nextDaily;
        } else {
            const cloudSrs = state.srs_schedule && typeof state.srs_schedule === "object" && !Array.isArray(state.srs_schedule)
                ? state.srs_schedule
                : {};
            const cloudWonSrsIds = new Set();

            Object.entries(cloudSrs).forEach(([idStr, rawEntry]) => {
                const numId = Number(idStr);
                if (!vocabById.has(numId)) return;
                const cEntry = normalizeSrsEntry(rawEntry);
                if (!cEntry) return;
                const lEntry = normalizeSrsEntry(srsSchedule[numId]);
                if (
                    !lEntry ||
                    cEntry.nextReviewAt > lEntry.nextReviewAt ||
                    (cEntry.nextReviewAt === lEntry.nextReviewAt && cEntry.reps > lEntry.reps)
                ) {
                    srsSchedule[numId] = cEntry;
                    cloudWonSrsIds.add(numId);
                }
            });

            const rankMap = { forget: 1, hard: 2, easy: 3 };
            const cloudProgress = state.progress && typeof state.progress === "object" && !Array.isArray(state.progress)
                ? state.progress
                : {};

            Object.entries(cloudProgress).forEach(([idStr, rate]) => {
                const numId = Number(idStr);
                if (!vocabById.has(numId) || !rankMap[rate]) return;
                const localRate = progress[numId];
                if (
                    !localRate ||
                    cloudWonSrsIds.has(numId) ||
                    (!srsSchedule[numId] && rankMap[rate] > (rankMap[localRate] || 0))
                ) {
                    progress[numId] = rate;
                }
            });

            const cloudWrong = state.wrong_words && typeof state.wrong_words === "object" && !Array.isArray(state.wrong_words)
                ? state.wrong_words
                : {};

            Object.entries(cloudWrong).forEach(([idStr, rawEntry]) => {
                const numId = Number(idStr);
                if (!vocabById.has(numId) || !rawEntry || typeof rawEntry !== "object") return;
                const cCount = Math.max(1, Math.round(Number(rawEntry.wrongCount) || 1));
                const cAt = Math.max(0, Number(rawEntry.addedAt) || Date.now());
                const lEntry = wrongWords[numId];
                if (!lEntry) {
                    wrongWords[numId] = { id: numId, wrongCount: cCount, addedAt: cAt };
                } else {
                    wrongWords[numId] = {
                        id: numId,
                        wrongCount: Math.max(Number(lEntry.wrongCount) || 1, cCount),
                        addedAt: Math.max(Number(lEntry.addedAt) || 0, cAt)
                    };
                }
            });

            if (Array.isArray(state.starred_ids)) {
                state.starred_ids.forEach(idVal => {
                    const numId = Number(idVal);
                    if (vocabById.has(numId)) starredIds.add(numId);
                });
            }

            if (Array.isArray(state.skipped_ids)) {
                state.skipped_ids.forEach(idVal => {
                    const numId = Number(idVal);
                    if (vocabById.has(numId)) skippedIds.add(numId);
                });
            }

            const cloudNotes = state.notes && typeof state.notes === "object" && !Array.isArray(state.notes)
                ? state.notes
                : {};

            Object.entries(cloudNotes).forEach(([idStr, noteVal]) => {
                const numId = Number(idStr);
                if (!vocabById.has(numId) || typeof noteVal !== "string" || !noteVal.trim()) return;
                if (!wordNotes[numId] || !String(wordNotes[numId]).trim()) {
                    wordNotes[numId] = noteVal.slice(0, 300);
                }
            });

            const cloudDailyLog = state.daily_log && typeof state.daily_log === "object" && !Array.isArray(state.daily_log)
                ? state.daily_log
                : {};

            Object.entries(cloudDailyLog).forEach(([dateKey, countVal]) => {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
                const cNum = Math.max(0, Math.round(Number(countVal) || 0));
                if (cNum > 0) {
                    dailyLog[dateKey] = Math.max(Number(dailyLog[dateKey]) || 0, cNum);
                }
            });
        }

        const today = getLocalDateStr();
        const todayLogged = Number(dailyLog[today]) || 0;
        if (todayLogged > (Number(streakData.todayCount) || 0) || cloudIsAuthoritative) {
            streakData.todayCount = todayLogged;
            streakData.lastDate = todayLogged > 0 ? today : streakData.lastDate;
            if (todayLogged > 0 && streakData.streak < 1) streakData.streak = 1;
            try {
                localStorage.setItem(STREAK_KEY, JSON.stringify(streakData));
            } catch {}
        }

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
            localStorage.setItem(SYNC_OWNER_KEY, currentUserId);
            if (cloudUpdatedTs > 0) {
                localStorage.setItem(SYNC_TS_KEY, String(cloudUpdatedTs));
            }
        } catch {}
        saveSrsSchedule();
        saveWrongWords();
        saveStarredIds();
        saveSkippedIds();
        saveWordNotes();
        try {
            localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(dailyLog));
        } catch {}

        hasLocalDirtySync = false;
        if (window.ToeicStudyPlan) {
            window.ToeicStudyPlan.applyCloudState(state.study_plan, state.daily_missions);
        }
        if (window.ToeicBadges) {
            window.ToeicBadges.applyCloudState(state.badges, state.streak_freeze);
        }
        if (window.ToeicCustomDecks) {
            window.ToeicCustomDecks.applyCloudState(state.custom_decks);
        }
        updateAllBandStats();
        updateWrongBadges();
        updateSkippedBadge();
        updateStarredBadge();
        updateStreakBadge();
        renderStudyHeatmap();
        updateSrsDueBanner();
        setCloudSyncPill("synced");

        const hasLocalData =
            Object.keys(progress).length > 0 ||
            Object.keys(srsSchedule).length > 0 ||
            Object.keys(wrongWords).length > 0 ||
            starredIds.size > 0 ||
            skippedIds.size > 0 ||
            Object.keys(wordNotes).length > 0 ||
            Object.keys(dailyLog).length > 0;

        if (!state.updated_at && hasLocalData) {
            scheduleCloudSync();
        }
    } catch {
        setCloudSyncPill("error");
    }
}

async function pushCloudLearningState() {
    if (dbMode !== "postgresql" || !currentUser) return;
    if (isCloudSyncing) {
        cloudSyncQueued = true;
        return;
    }
    isCloudSyncing = true;
    setCloudSyncPill("syncing");
    try {
            const spSync = window.ToeicStudyPlan ? window.ToeicStudyPlan.getStateForSync() : null;
            const bgSync = window.ToeicBadges ? window.ToeicBadges.getStateForSync() : null;
            const cdSync = window.ToeicCustomDecks ? window.ToeicCustomDecks.getStateForSync() : null;
            const res = await fetch("/api/sync", {
                method: "PUT",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({
                    progress,
                    srs_schedule: srsSchedule,
                    wrong_words: wrongWords,
                    starred_ids: [...starredIds],
                    skipped_ids: [...skippedIds],
                    notes: wordNotes,
                    daily_log: dailyLog,
                    ...(spSync ? { study_plan: spSync.study_plan, daily_missions: spSync.daily_missions } : {}),
                    ...(bgSync ? { badges: bgSync.badges, streak_freeze: bgSync.streak_freeze } : {}),
                    ...(cdSync ? { custom_decks: cdSync } : {})
                })
            });
        if (res.ok) {
            const data = await res.json().catch(() => ({}));
            hasLocalDirtySync = false;
            try {
                localStorage.setItem(SYNC_OWNER_KEY, String(currentUser.id));
                const syncedTs = data && data.updated_at ? Date.parse(data.updated_at) || Date.now() : Date.now();
                localStorage.setItem(SYNC_TS_KEY, String(syncedTs));
            } catch {}
            setCloudSyncPill("synced");
        } else {
            setCloudSyncPill("error");
        }
    } catch {
        setCloudSyncPill("error");
    } finally {
        isCloudSyncing = false;
        if (cloudSyncQueued) {
            cloudSyncQueued = false;
            scheduleCloudSync();
        }
    }
}

function scheduleCloudSync() {
    if (dbMode !== "postgresql" || !currentUser) return;
    hasLocalDirtySync = true;
    setCloudSyncPill("syncing");
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
        pushCloudLearningState();
    }, 1800);
}

if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
        clearTimeout(cloudSyncTimer);
        try {
            await fetch("/api/auth?action=logout", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({ session_key: presenceSessionKey })
            });
        } catch {}
        const userScopedKeys = [
            AUTH_TOKEN_KEY,
            STORAGE_KEY,
            SESSIONS_KEY,
            WRONG_KEY,
            HISTORY_KEY,
            STREAK_KEY,
            SKIPPED_KEY,
            DAILY_LOG_KEY,
            XP_KEY,
            STARRED_KEY,
            NOTES_KEY,
            BLITZ_BEST_KEY,
            SRS_KEY,
            SYNC_OWNER_KEY,
            SYNC_TS_KEY
        ];
        if (window.ToeicStudyPlan) window.ToeicStudyPlan.clearLocalState();
        if (window.ToeicBadges) window.ToeicBadges.clearLocalState();
        if (window.ToeicCustomDecks) window.ToeicCustomDecks.clearLocalState();
        userScopedKeys.forEach((k) => {
            try {
                localStorage.removeItem(k);
            } catch {}
        });
        window.location.replace("login.html");
    });
}

// --- THEO DÕI TRỰC TUYẾN REALTIME (PRESENCE HEARTBEAT) ---
async function sendPresenceHeartbeat() {
    if (dbMode !== "postgresql") return;
    try {
        await fetch("/api/presence", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({
                session_key: presenceSessionKey,
                current_view: activeTab,
                current_band: currentBand
            })
        });
    } catch {}
}

function startPresenceHeartbeat() {
    clearInterval(presenceTimer);
    if (dbMode !== "postgresql") return;
    sendPresenceHeartbeat();
    presenceTimer = setInterval(() => {
        if (document.visibilityState === "visible") {
            sendPresenceHeartbeat();
        }
    }, 10000);
}

function sendOfflineBeacon() {
    if (dbMode !== "postgresql" || !navigator.sendBeacon) return;
    const blob = new Blob(
        [JSON.stringify({ session_key: presenceSessionKey, offline: true })],
        { type: "application/json" }
    );
    navigator.sendBeacon("/api/presence", blob);
}

window.addEventListener("pagehide", sendOfflineBeacon);
window.addEventListener("beforeunload", sendOfflineBeacon);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        sendPresenceHeartbeat();
    }
});

// --- 1. XP, LEVEL & POSTGRESQL LEADERBOARD ---
function getLevelInfo(xpVal) {
    const xp = Math.max(0, Number(xpVal) || 0);
    let idx = 0;
    for (let i = 0; i < XP_LEVELS.length; i++) {
        if (xp >= XP_LEVELS[i].minXp) {
            idx = i;
        }
    }
    const current = XP_LEVELS[idx];
    const next = idx < XP_LEVELS.length - 1 ? XP_LEVELS[idx + 1] : null;
    const progressPct = next
        ? Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / (next.minXp - current.minXp)) * 100)))
        : 100;
    const xpToNext = next ? Math.max(0, next.minXp - xp) : 0;
    return { current, next, progressPct, xpToNext };
}

function updateHeaderXpUI() {
    if (headerXpText) {
        headerXpText.textContent = `${userXp} XP`;
    }
}

async function flushXpSync() {
    if (pendingXpDelta <= 0) return;
    if (dbMode !== "postgresql" || !currentUser) {
        pendingXpDelta = 0;
        return;
    }

    const xpDelta = pendingXpDelta;
    pendingXpDelta = 0;
    const wordsMastered = allVocab.filter(w => progress[w.id] === "easy").length;

    try {
        const res = await fetch("/api/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({
                xpDelta,
                streak: streakData.streak || 0,
                wordsMastered
            })
        });
        if (res.ok) {
            const data = await res.json().catch(() => null);
            const serverXp = data && (typeof data.xp === "number" ? data.xp : data.me && typeof data.me.xp === "number" ? data.me.xp : null);
            if (typeof serverXp === "number" && pendingXpDelta === 0 && serverXp > userXp) {
                userXp = serverXp;
                try {
                    localStorage.setItem(XP_KEY, String(userXp));
                } catch {}
                updateHeaderXpUI();
            }
        }
    } catch {
        // Silently ignore when offline or guest
    }
}

function addXp(delta) {
    const amount = Math.round(Number(delta) || 0);
    if (amount <= 0) return;

    const prevLvl = getLevelInfo(userXp);
    userXp += amount;
    try {
        localStorage.setItem(XP_KEY, String(userXp));
    } catch {}
    updateHeaderXpUI();
    if (openLeaderboardBtn) {
        openLeaderboardBtn.classList.remove("xp-glow-pop");
        void openLeaderboardBtn.offsetWidth;
        openLeaderboardBtn.classList.add("xp-glow-pop");
    }

    const nextLvl = getLevelInfo(userXp);
    if (nextLvl.current.level > prevLvl.current.level) {
        launchConfetti(65);
        showToast(`🎉 Lên cấp Lv.${nextLvl.current.level} — ${nextLvl.current.title}!`);
    }

    pendingXpDelta += amount;
    clearTimeout(xpSyncTimer);
    xpSyncTimer = setTimeout(flushXpSync, 2000);
}

function updateLeaderboardMySummary(rankNum = null) {
    const lvl = getLevelInfo(userXp);
    if (lbMyLevel) {
        lbMyLevel.textContent = `Lv.${lvl.current.level} · ${lvl.current.title}`;
    }
    if (lbMyXp) {
        lbMyXp.textContent = `${userXp} XP`;
    }
    if (lbMyRank) {
        lbMyRank.textContent = rankNum && rankNum > 0 ? `Hạng #${rankNum}` : "Hạng #--";
    }
    if (lbMyXpBar) {
        lbMyXpBar.style.width = `${lvl.progressPct}%`;
    }
    if (lbNextLevelText) {
        lbNextLevelText.textContent = lvl.next
            ? `Còn ${lvl.xpToNext} XP để lên Lv.${lvl.next.level} (${lvl.next.title})`
            : "Đã đạt cấp tối đa TOEIC Master 900+!";
    }
}

function renderLeaderboardRows(rows, emptyMessage = "Chưa có dữ liệu bảng xếp hạng.") {
    if (!leaderboardList) return;
    leaderboardList.classList.add("lb-list");
    leaderboardList.textContent = "";

    const list = Array.isArray(rows) ? rows.slice(0, 20) : [];
    if (list.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dict-empty";
        empty.textContent = emptyMessage;
        leaderboardList.appendChild(empty);
        return;
    }

    list.forEach((row, idx) => {
        const rank = Number(row.rank) || idx + 1;
        const rowXp = Math.max(0, Number(row.xp) || 0);
        const rowStreak = Math.max(0, Number(row.streak) || 0);
        const rowMastered = Math.max(0, Number(row.words_mastered ?? row.wordsMastered) || 0);
        const rowLvl = getLevelInfo(rowXp);
        const displayName = String(row.display_name || row.displayName || row.username || "Học viên");

        const isMe = Boolean(
            row.is_me ||
            row.isMe ||
            (currentUser && (
                (row.id !== undefined && Number(row.id) === Number(currentUser.id)) ||
                (row.user_id !== undefined && Number(row.user_id) === Number(currentUser.id)) ||
                (row.username && row.username === currentUser.username)
            ))
        );

        const item = document.createElement("div");
        item.className = `lb-row${isMe ? " is-me" : ""}`;

        const mainDiv = document.createElement("div");
        mainDiv.className = "lb-row-main";

        const rankSpan = document.createElement("span");
        rankSpan.className = `lb-rank-badge${rank <= 3 ? ` rank-${rank}` : ""}`;
        rankSpan.textContent = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;

        const metaDiv = document.createElement("div");
        metaDiv.className = "lb-user-meta";

        const nameSpan = document.createElement("div");
        nameSpan.className = "lb-user-name";
        nameSpan.textContent = isMe ? `${displayName} (Bạn)` : displayName;

        const subSpan = document.createElement("div");
        subSpan.className = "lb-user-sub";
        subSpan.textContent = `Lv.${rowLvl.current.level} ${rowLvl.current.title} · 🔥 ${rowStreak}d · ✓ ${rowMastered} từ`;

        metaDiv.appendChild(nameSpan);
        metaDiv.appendChild(subSpan);

        mainDiv.appendChild(rankSpan);
        mainDiv.appendChild(metaDiv);

        const xpSpan = document.createElement("span");
        xpSpan.className = "lb-row-xp";
        xpSpan.textContent = `${rowXp} XP`;

        item.appendChild(mainDiv);
        item.appendChild(xpSpan);
        leaderboardList.appendChild(item);
    });
}

async function openLeaderboardModal() {
    if (!leaderboardModal) return;
    stopAutoPlay();
    leaderboardModal.classList.remove("hidden");
    updateLeaderboardMySummary(null);
    if (window.ToeicBadges) {
        window.ToeicBadges.checkAndNotify();
        window.ToeicBadges.renderBadgesSection(document.getElementById("badgesSectionContainer"));
    }

    if (leaderboardList) {
        leaderboardList.textContent = "";
        const loading = document.createElement("div");
        loading.className = "dict-empty";
        loading.textContent = "Đang tải bảng xếp hạng...";
        leaderboardList.appendChild(loading);
    }

    try {
        if (pendingXpDelta > 0 && dbMode === "postgresql" && currentUser) {
            clearTimeout(xpSyncTimer);
            await flushXpSync();
        }
        const res = await fetch("/api/leaderboard", {
            headers: getAuthHeaders(),
            cache: "no-store"
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        const rows = Array.isArray(data)
            ? data
            : (data.leaderboard || data.leaders || data.users || data.entries || data.rows || []);

        const meObj = data && (data.me || data.currentUser || data.myEntry);
        if (meObj && typeof meObj.xp === "number" && meObj.xp > userXp) {
            userXp = meObj.xp;
            try {
                localStorage.setItem(XP_KEY, String(userXp));
            } catch {}
            updateHeaderXpUI();
        }

        let myRank = Number((data && (data.myRank ?? data.rank)) || (meObj && meObj.rank)) || 0;
        if (!myRank && currentUser && Array.isArray(rows)) {
            const foundIdx = rows.findIndex(r =>
                (r.id !== undefined && Number(r.id) === Number(currentUser.id)) ||
                (r.user_id !== undefined && Number(r.user_id) === Number(currentUser.id)) ||
                (r.username && r.username === currentUser.username)
            );
            if (foundIdx >= 0) myRank = Number(rows[foundIdx].rank) || foundIdx + 1;
        }

        updateLeaderboardMySummary(myRank > 0 ? myRank : null);
        renderLeaderboardRows(rows);
    } catch {
        updateLeaderboardMySummary(null);
        renderLeaderboardRows(
            [],
            dbMode === "postgresql"
                ? "Không tải được bảng xếp hạng. Vui lòng thử lại sau."
                : "Bảng xếp hạng chỉ khả dụng khi kết nối máy chủ PostgreSQL."
        );
    }
}

function closeLeaderboardModal() {
    if (!leaderboardModal) return;
    leaderboardModal.classList.add("hidden");
}

if (openLeaderboardBtn) {
    openLeaderboardBtn.addEventListener("click", openLeaderboardModal);
}
if (closeLeaderboardBtn) {
    closeLeaderboardBtn.addEventListener("click", closeLeaderboardModal);
}
if (leaderboardModal) {
    leaderboardModal.addEventListener("click", (e) => {
        if (e.target === leaderboardModal) closeLeaderboardModal();
    });
}

// --- 2. STARRED WORDS & PERSONAL NOTES ---
function saveStarredIds() {
    try {
        localStorage.setItem(STARRED_KEY, JSON.stringify([...starredIds]));
    } catch {}
}

function saveWordNotes() {
    try {
        localStorage.setItem(NOTES_KEY, JSON.stringify(wordNotes));
    } catch {}
}

function getStarredWordObjects() {
    return [...starredIds]
        .map(id => vocabById.get(Number(id)))
        .filter(Boolean);
}

function updateStarredBadge() {
    if (starredCountBadge) {
        starredCountBadge.textContent = String(getStarredWordObjects().length);
    }
}

function updateCardStarUI(wordObj) {
    if (!starWordBtn) return;
    if (!wordObj) {
        starWordBtn.textContent = "☆";
        starWordBtn.classList.remove("is-starred");
        starWordBtn.setAttribute("aria-pressed", "false");
        return;
    }
    const isStarred = starredIds.has(Number(wordObj.id));
    starWordBtn.textContent = isStarred ? "★" : "☆";
    starWordBtn.classList.toggle("is-starred", isStarred);
    starWordBtn.setAttribute("aria-pressed", isStarred ? "true" : "false");
    starWordBtn.title = isStarred ? "Bỏ đánh dấu sao" : "Đánh dấu từ quan trọng (⭐)";
}

function updateCardNoteUI(wordObj) {
    if (cardNoteBox) {
        cardNoteBox.classList.add("hidden");
    }
    if (!wordObj) {
        if (cardNoteInput) cardNoteInput.value = "";
        if (cardNoteToggleBtn) cardNoteToggleBtn.classList.remove("has-note");
        return;
    }
    const saved = String(wordNotes[wordObj.id] || "");
    const hasNote = saved.trim().length > 0;
    if (cardNoteInput) {
        cardNoteInput.value = saved;
    }
    if (cardNoteToggleBtn) {
        cardNoteToggleBtn.classList.toggle("has-note", hasNote);
        cardNoteToggleBtn.title = hasNote ? "Xem / sửa ghi chú cá nhân" : "Thêm ghi chú cá nhân";
    }
}

function renderStarredWordsList() {
    updateStarredBadge();
    if (!starredWordsList) return;

    const starredWords = getStarredWordObjects();
    if (studyStarredBtn) studyStarredBtn.disabled = starredWords.length === 0;
    if (testStarredBtn) testStarredBtn.disabled = starredWords.length === 0;

    starredWordsList.textContent = "";
    if (starredWords.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dict-empty";
        empty.textContent = "Chưa có từ nào được gắn sao ⭐. Hãy bấm ☆ ở mặt sau thẻ Flashcard để lưu từ quan trọng!";
        starredWordsList.appendChild(empty);
        return;
    }

    starredWords.forEach(item => {
        const row = document.createElement("div");
        row.className = "quick-dict-item";

        const info = document.createElement("div");
        info.className = "quick-dict-main";

        const head = document.createElement("div");
        head.className = "quick-dict-head";

        const wordSpan = document.createElement("span");
        wordSpan.className = "quick-dict-word";
        wordSpan.textContent = item.word;

        const levelSpan = document.createElement("span");
        levelSpan.className = "level-tag";
        levelSpan.textContent = item.level || "";

        head.appendChild(wordSpan);
        if (item.level) head.appendChild(levelSpan);

        const meaningDiv = document.createElement("div");
        meaningDiv.className = "quick-dict-meaning";
        meaningDiv.textContent = item.meaning;

        info.appendChild(head);
        info.appendChild(meaningDiv);

        const savedNote = String(wordNotes[item.id] || "").trim();
        if (savedNote) {
            const noteDiv = document.createElement("div");
            noteDiv.className = "quick-dict-note";
            noteDiv.textContent = `📝 ${savedNote}`;
            info.appendChild(noteDiv);
        }

        const actions = document.createElement("div");
        actions.className = "quick-dict-actions";
        actions.appendChild(createQuickDictAudioBtn(item.word));

        const unstarBtn = document.createElement("button");
        unstarBtn.type = "button";
        unstarBtn.className = "btn-secondary btn-sm dict-unstar-btn";
        unstarBtn.textContent = "★ Bỏ sao";
        unstarBtn.addEventListener("click", () => {
            starredIds.delete(Number(item.id));
            saveStarredIds();
            updateStarredBadge();
            scheduleCloudSync();
            if (studyQueue[currentIndex] && Number(studyQueue[currentIndex].id) === Number(item.id)) {
                updateCardStarUI(studyQueue[currentIndex]);
            }
            renderStarredWordsList();
            showToast(`Đã bỏ đánh dấu sao "${item.word}"`);
        });
        actions.appendChild(unstarBtn);

        row.appendChild(info);
        row.appendChild(actions);
        starredWordsList.appendChild(row);
    });
}

if (starWordBtn) {
    starWordBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const wordObj = studyQueue[currentIndex];
        if (!wordObj) return;

        const numId = Number(wordObj.id);
        if (starredIds.has(numId)) {
            starredIds.delete(numId);
            showToast(`Đã bỏ đánh dấu sao "${wordObj.word}"`);
        } else {
            starredIds.add(numId);
            showToast(`⭐ Đã gắn sao "${wordObj.word}"`);
        }
        saveStarredIds();
        updateCardStarUI(wordObj);
        updateStarredBadge();
        scheduleCloudSync();
        if (quickDictModal && !quickDictModal.classList.contains("hidden") && activeDictTab === "starred") {
            renderStarredWordsList();
        }
    });
}

if (cardNoteToggleBtn) {
    cardNoteToggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!cardNoteBox) return;
        const willShow = cardNoteBox.classList.contains("hidden");
        cardNoteBox.classList.toggle("hidden", !willShow);
        if (willShow && cardNoteInput) {
            setTimeout(() => cardNoteInput.focus(), 40);
        }
    });
}

if (cardNoteBox) {
    cardNoteBox.addEventListener("click", (e) => e.stopPropagation());
}

let cardNoteSaveTimer = null;

if (cardNoteInput) {
    cardNoteInput.addEventListener("click", (e) => e.stopPropagation());
    cardNoteInput.addEventListener("keydown", (e) => e.stopPropagation());
    cardNoteInput.addEventListener("input", () => {
        const wordObj = studyQueue[currentIndex];
        if (!wordObj) return;
        const wordId = wordObj.id;
        const val = cardNoteInput.value;
        if (val.trim().length > 0) {
            wordNotes[wordId] = val;
        } else {
            delete wordNotes[wordId];
        }
        if (cardNoteToggleBtn) {
            cardNoteToggleBtn.classList.toggle("has-note", val.trim().length > 0);
        }
        clearTimeout(cardNoteSaveTimer);
        cardNoteSaveTimer = setTimeout(() => {
            saveWordNotes();
            scheduleCloudSync();
        }, 350);
    });
}

if (studyStarredBtn) {
    studyStarredBtn.addEventListener("click", () => {
        const list = getStarredWordObjects();
        if (list.length === 0) {
            showToast("Chưa có từ nào được gắn sao ⭐");
            return;
        }
        closeQuickDictModal();
        practiceSource = "starred";
        studyQueue = buildStudyQueue(list);
        currentIndex = 0;
        switchTab("study");
        renderCard(false);
    });
}

if (testStarredBtn) {
    testStarredBtn.addEventListener("click", () => {
        const list = getStarredWordObjects();
        if (list.length === 0) {
            showToast("Chưa có từ nào được gắn sao ⭐");
            return;
        }
        closeQuickDictModal();
        practiceSource = "starred";
        switchTab("test");
    });
}

// --- 3. TOEIC AUDIO PODCAST MINI-PLAYER ---
const PODCAST_SPEEDS = [0.75, 1.0, 1.2];

function updatePodcastControlsUI() {
    if (podcastBar) {
        podcastBar.classList.toggle("is-playing", isPodcastPlaying);
    }
    if (podcastPlayPauseBtn) {
        podcastPlayPauseBtn.textContent = isPodcastPlaying ? "⏸" : "▶";
        podcastPlayPauseBtn.setAttribute("aria-label", isPodcastPlaying ? "Tạm dừng Podcast" : "Phát Podcast");
        podcastPlayPauseBtn.title = isPodcastPlaying ? "Tạm dừng" : "Phát";
    }
    if (podcastSpeedBtn) {
        podcastSpeedBtn.textContent = `${podcastSpeed === 1 ? "1.0" : podcastSpeed}x`;
    }
    if (podcastRepeatBtn) {
        podcastRepeatBtn.textContent = `${podcastRepeat}x`;
    }
}

function updatePodcastDisplay(wordObj, total = 0) {
    if (podcastWord) {
        podcastWord.textContent = wordObj
            ? (total > 0 ? `${wordObj.word} (${podcastIndex + 1}/${total})` : wordObj.word)
            : "Chưa có từ";
    }
    if (podcastMeaning) {
        podcastMeaning.textContent = wordObj ? wordObj.meaning : "—";
    }
}

function cancelPodcastPlayback() {
    podcastToken++;
    clearTimeout(podcastTimer);
    podcastTimer = null;
    ttsCallToken++;
    ttsAudio.onended = null;
    ttsAudio.onerror = null;
    ttsAudio.pause();
    if ("speechSynthesis" in window) {
        try {
            window.speechSynthesis.cancel();
        } catch {}
    }
    setSpeakingBtn(null, false);
}

function podcastWait(ms, token) {
    return new Promise((resolve) => {
        clearTimeout(podcastTimer);
        podcastTimer = setTimeout(() => {
            resolve(isPodcastPlaying && token === podcastToken);
        }, ms);
    });
}

function speakForPodcast(text, rate, token) {
    return new Promise((resolve) => {
        if (!isPodcastPlaying || token !== podcastToken) {
            resolve(false);
            return;
        }
        const clean = String(text || "").trim();
        if (!clean) {
            resolve(true);
            return;
        }
        let settled = false;
        let safetyTimer = null;
        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(safetyTimer);
            resolve(isPodcastPlaying && token === podcastToken);
        };
        safetyTimer = setTimeout(finish, Math.max(4500, clean.length * 160 + 2500));
        speakWord(clean, null, { rate, onEnd: finish });
    });
}

async function runPodcastLoop(token) {
    while (isPodcastPlaying && token === podcastToken) {
        const pool = getActiveWordsPool();
        if (pool.length === 0) {
            pausePodcast();
            showToast("Chưa có từ vựng để phát Podcast");
            return;
        }
        if (podcastIndex < 0 || podcastIndex >= pool.length) {
            podcastIndex = 0;
        }

        const wordObj = pool[podcastIndex];
        updatePodcastDisplay(wordObj, pool.length);
        updatePodcastMediaSession(wordObj, true);

        for (let r = 0; r < podcastRepeat; r++) {
            const okSpeak = await speakForPodcast(wordObj.word, podcastSpeed, token);
            if (!okSpeak) return;
            if (r < podcastRepeat - 1) {
                const okGap = await podcastWait(450, token);
                if (!okGap) return;
            }
        }

        if (!(await podcastWait(1100, token))) return;

        const firstEx = getWordExamples(wordObj)[0];
        if (firstEx && firstEx.en) {
            if (!(await speakForPodcast(firstEx.en, podcastSpeed, token))) return;
        }

        if (!(await podcastWait(1400, token))) return;

        const latestPool = getActiveWordsPool();
        if (latestPool.length === 0) {
            pausePodcast();
            return;
        }
        podcastIndex = (podcastIndex + 1) % latestPool.length;
    }
}

function startPodcast() {
    const pool = getActiveWordsPool();
    if (pool.length === 0) {
        showToast("Chưa có từ vựng để phát Podcast");
        return;
    }
    stopAutoPlay();
    cancelPodcastPlayback();
    isPodcastPlaying = true;
    const token = podcastToken;
    updatePodcastControlsUI();
    syncWakeLockState();
    runPodcastLoop(token);
}

function pausePodcast() {
    if (!isPodcastPlaying && !podcastTimer) return;
    isPodcastPlaying = false;
    cancelPodcastPlayback();
    updatePodcastControlsUI();
    syncWakeLockState();
    const pool = getActiveWordsPool();
    updatePodcastMediaSession(pool[podcastIndex] || null, false);
}

function closePodcast() {
    pausePodcast();
    clearPodcastMediaSession();
    if (podcastBar) podcastBar.classList.add("hidden");
}

if (openPodcastBtn) {
    openPodcastBtn.addEventListener("click", () => {
        stopAutoPlay();
        if (podcastBar) podcastBar.classList.remove("hidden");
        const pool = getActiveWordsPool();
        if (pool.length === 0) {
            updatePodcastDisplay(null, 0);
            showToast("Chưa có từ vựng để phát Podcast");
            return;
        }
        if (podcastIndex < 0 || podcastIndex >= pool.length) podcastIndex = 0;
        updatePodcastDisplay(pool[podcastIndex], pool.length);
        startPodcast();
    });
}

if (podcastPlayPauseBtn) {
    podcastPlayPauseBtn.addEventListener("click", () => {
        if (isPodcastPlaying) {
            pausePodcast();
        } else {
            startPodcast();
        }
    });
}

if (podcastPrevBtn) {
    podcastPrevBtn.addEventListener("click", () => {
        const pool = getActiveWordsPool();
        if (pool.length === 0) return;
        podcastIndex = (podcastIndex - 1 + pool.length) % pool.length;
        updatePodcastDisplay(pool[podcastIndex], pool.length);
        if (isPodcastPlaying) {
            startPodcast();
        } else {
            cancelPodcastPlayback();
        }
    });
}

if (podcastNextBtn) {
    podcastNextBtn.addEventListener("click", () => {
        const pool = getActiveWordsPool();
        if (pool.length === 0) return;
        podcastIndex = (podcastIndex + 1) % pool.length;
        updatePodcastDisplay(pool[podcastIndex], pool.length);
        if (isPodcastPlaying) {
            startPodcast();
        } else {
            cancelPodcastPlayback();
        }
    });
}

if (podcastSpeedBtn) {
    podcastSpeedBtn.addEventListener("click", () => {
        const idx = PODCAST_SPEEDS.indexOf(podcastSpeed);
        podcastSpeed = PODCAST_SPEEDS[(idx + 1) % PODCAST_SPEEDS.length];
        updatePodcastControlsUI();
    });
}

if (podcastRepeatBtn) {
    podcastRepeatBtn.addEventListener("click", () => {
        podcastRepeat = podcastRepeat === 1 ? 2 : 1;
        updatePodcastControlsUI();
    });
}

if (podcastCloseBtn) {
    podcastCloseBtn.addEventListener("click", closePodcast);
}

// --- 4. SPEED RUN BLITZ MODE ---
function getBlitzMultiplier(combo) {
    if (combo >= 10) return 5;
    if (combo >= 5) return 3;
    if (combo >= 2) return 2;
    return 1;
}

function stopBlitzTimer() {
    clearInterval(blitzTimerInterval);
    blitzTimerInterval = null;
    isBlitzActive = false;
    syncWakeLockState();
}

function updateBlitzUI() {
    if (blitzTimerEl) {
        const safeSecs = Math.max(0, blitzSecondsLeft);
        blitzTimerEl.textContent = `⏱ ${safeSecs}s`;
        blitzTimerEl.classList.toggle("is-urgent", safeSecs <= 10);
    }
    if (blitzComboEl) {
        if (blitzCombo >= 2) {
            blitzComboEl.classList.remove("hidden", "combo-bump");
            void blitzComboEl.offsetWidth;
            blitzComboEl.textContent = `🔥 Combo x${getBlitzMultiplier(blitzCombo)}`;
            blitzComboEl.classList.add("combo-bump");
        } else {
            blitzComboEl.classList.add("hidden");
            blitzComboEl.classList.remove("combo-bump");
        }
    }
    if (blitzBestEl) {
        blitzBestEl.textContent = `Kỷ lục: ${blitzBest}`;
    }
}

function finishBlitzQuiz() {
    clearTimeout(quizAutoTimer);
    stopBlitzTimer();
    isAnswering = false;

    const isNewBest = quizScore > blitzBest;
    if (isNewBest) {
        blitzBest = quizScore;
        try {
            localStorage.setItem(BLITZ_BEST_KEY, String(blitzBest));
        } catch {}
    }
    updateBlitzUI();

    const bonusXp = quizScore > 0 ? quizScore * 2 : 0;
    if (bonusXp > 0) {
        addXp(bonusXp);
    }
    if (quizScore > 0 || isNewBest) {
        hapticFeedback(isNewBest ? [25, 45, 25, 45, 40] : [20, 40, 20]);
        launchConfetti(isNewBest ? 85 : 55);
    }

    if (blitzBar) blitzBar.classList.add("hidden");
    const qBox = document.getElementById("quizBox");
    const qRes = document.getElementById("quizResult");
    if (qBox) qBox.classList.add("hidden");
    if (qRes) qRes.classList.remove("hidden");

    const total = blitzAnsweredCount;
    const wrong = Math.max(0, total - blitzCorrectCount);
    const pct = total > 0 ? Math.round((blitzCorrectCount / total) * 100) : 0;

    const resultPercentEl = document.getElementById("resultPercent");
    const resultCorrectEl = document.getElementById("resultCorrectNum");
    const resultWrongEl = document.getElementById("resultWrongNum");
    const finalScoreEl = document.getElementById("finalScoreText");
    const titleEl = document.getElementById("resultTitle");
    const ringEl = document.getElementById("resultRingCircle");

    if (resultPercentEl) animatePercentCountUp(resultPercentEl, pct);
    if (resultCorrectEl) resultCorrectEl.textContent = String(blitzCorrectCount);
    if (resultWrongEl) resultWrongEl.textContent = String(wrong);
    if (titleEl) titleEl.textContent = isNewBest ? "🏆 Kỷ lục Blitz mới!" : "⚡ Hết giờ Speed Run Blitz!";
    if (finalScoreEl) {
        finalScoreEl.textContent = `Bạn đạt ${quizScore} điểm Blitz (${blitzCorrectCount}/${total} câu đúng) · Kỷ lục: ${blitzBest}${bonusXp > 0 ? ` · +${bonusXp} bonus XP` : ""}`;
    }
    if (ringEl) {
        ringEl.style.stroke = pct >= 70 ? "#10b981" : "#4f46e5";
        const circumference = 2 * Math.PI * 50;
        ringEl.style.strokeDashoffset = circumference;
        requestAnimationFrame(() => {
            ringEl.style.strokeDashoffset = circumference * (1 - pct / 100);
        });
    }

    const missedBox = document.getElementById("resultMissedBox");
    const missedList = document.getElementById("resultMissedList");
    if (missedBox && missedList) {
        missedList.textContent = "";
        if (sessionMissedWords.length > 0) {
            missedBox.classList.remove("hidden");
            sessionMissedWords.forEach(w => {
                const chip = document.createElement("span");
                chip.className = "missed-chip";
                chip.textContent = `${w.word} — ${w.meaning}`;
                missedList.appendChild(chip);
            });
        } else {
            missedBox.classList.add("hidden");
        }
    }
}

// --- SERVICE WORKER ---
function registerSW() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js")
            .then((reg) => {
                if (reg && typeof reg.update === "function") {
                    reg.update().catch(() => {});
                }
            })
            .catch(console.error);
    }
}

// --- TRỢ GIÚP (HELP MODAL) & HƯỚNG DẪN TƯƠNG TÁC SPOTLIGHT (5 BƯỚC) ---
const TOUR_DONE_KEY = "toeic_tour_done_v1";
const HELP_EMAIL = "huyrvt21102007@gmail.com";

const openHelpBtn = document.getElementById("openHelpBtn");
const helpModal = document.getElementById("helpModal");
const closeHelpBtn = document.getElementById("closeHelpBtn");
const replayTourBtn = document.getElementById("replayTourBtn");
const copyHelpEmailBtn = document.getElementById("copyHelpEmailBtn");
const helpOpenFeedbackBtn = document.getElementById("helpOpenFeedbackBtn");

const tourLayer = document.getElementById("tourLayer");
const tourSpotlight = document.getElementById("tourSpotlight");
const tourTooltip = document.getElementById("tourTooltip");
const tourStepBadge = document.getElementById("tourStepBadge");
const tourTitle = document.getElementById("tourTitle");
const tourDesc = document.getElementById("tourDesc");
const tourDots = document.getElementById("tourDots");
const tourPrevBtn = document.getElementById("tourPrevBtn");
const tourNextBtn = document.getElementById("tourNextBtn");
const tourSkipBtn = document.getElementById("tourSkipBtn");

const TOUR_STEPS = [
    {
        selector: "#bandSelector",
        title: "1. Chọn mốc điểm TOEIC",
        desc: "Chọn mục tiêu 500–600 đến 800–900. Mỗi mốc tự chia phiên 40 từ mới, học hôm sau không bị trùng."
    },
    {
        selector: "#cardContainer",
        title: "2. Chạm thẻ lật nghĩa & nghe phát âm",
        desc: "Chạm vào thẻ để xem nghĩa và 3 ví dụ thực tế song ngữ. Bấm loa để nghe giọng US/UK hoặc tốc độ chậm 0.75x."
    },
    {
        selector: "#srsActions",
        title: "3. Đánh giá độ nhớ (hoặc vuốt thẻ)",
        desc: "Bấm Quên / Hơi nhớ / Thuộc lòng (trên điện thoại có thể vuốt trái/phải). Hệ thống tự hẹn lịch ôn Thời điểm vàng."
    },
    {
        selector: ".mode-tabs",
        title: "4. Làm Bài Test & Sổ từ sai",
        desc: "Học xong bấm Bài Test để thử 5 chế độ (Trắc nghiệm, Nghe & Gõ, Điền câu, Tìm cặp, ⚡ 60 giây). Từ sai tự lưu để ôn lại."
    },
    {
        selector: "#openHelpBtn",
        title: "5. Mẹo hay & Liên hệ ở ngay đây",
        desc: "Bấm nút (?) này bất cứ lúc nào để xem phím tắt, Podcast, Đồng bộ đám mây, liên hệ tác giả hoặc chạy lại hướng dẫn!"
    }
];

let tourStepIndex = 0;
let isTourActive = false;

function openHelpModal() {
    if (!helpModal) return;
    helpModal.classList.remove("hidden");
}

function closeHelpModal() {
    if (!helpModal) return;
    helpModal.classList.add("hidden");
}

function positionTourStep(step) {
    if (!isTourActive || !tourSpotlight || !tourTooltip) return;
    const target = document.querySelector(step.selector);
    if (!target) return;

    const rect = target.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spotLeft = Math.max(4, rect.left - pad);
    const spotTop = Math.max(4, rect.top - pad);
    const spotWidth = Math.min(vw - 8, rect.width + pad * 2);
    const spotHeight = Math.min(vh - 8, rect.height + pad * 2);

    tourSpotlight.style.left = `${spotLeft}px`;
    tourSpotlight.style.top = `${spotTop}px`;
    tourSpotlight.style.width = `${spotWidth}px`;
    tourSpotlight.style.height = `${spotHeight}px`;

    const tipRect = tourTooltip.getBoundingClientRect();
    const tipW = tipRect.width || Math.min(350, vw - 24);
    const tipH = tipRect.height || 185;

    let tipLeft = spotLeft + spotWidth / 2 - tipW / 2;
    tipLeft = Math.max(12, Math.min(vw - tipW - 12, tipLeft));

    const spaceBelow = vh - (spotTop + spotHeight);
    const spaceAbove = spotTop;
    let tipTop;
    if (spaceBelow >= tipH + 16 || spaceBelow >= spaceAbove) {
        tipTop = Math.min(vh - tipH - 12, spotTop + spotHeight + 14);
    } else {
        tipTop = Math.max(12, spotTop - tipH - 14);
    }

    tourTooltip.style.left = `${tipLeft}px`;
    tourTooltip.style.top = `${tipTop}px`;
}

function renderTourStep(idx) {
    tourStepIndex = Math.max(0, Math.min(TOUR_STEPS.length - 1, idx));
    const step = TOUR_STEPS[tourStepIndex];
    const target = document.querySelector(step.selector);

    if (tourStepBadge) tourStepBadge.textContent = `Bước ${tourStepIndex + 1} / ${TOUR_STEPS.length}`;
    if (tourTitle) tourTitle.textContent = step.title;
    if (tourDesc) tourDesc.textContent = step.desc;
    if (tourPrevBtn) tourPrevBtn.classList.toggle("hidden", tourStepIndex === 0);
    if (tourNextBtn) {
        tourNextBtn.textContent = tourStepIndex === TOUR_STEPS.length - 1 ? "Bắt đầu học 🚀" : "Tiếp theo →";
    }
    if (tourDots) {
        tourDots.innerHTML = "";
        TOUR_STEPS.forEach((_, i) => {
            const dot = document.createElement("span");
            dot.className = `tour-dot${i === tourStepIndex ? " active" : ""}`;
            tourDots.appendChild(dot);
        });
    }

    if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    }
    positionTourStep(step);
    setTimeout(() => positionTourStep(step), 260);
}

function startInteractiveTour() {
    if (!tourLayer) return;
    closeHelpModal();
    if (activeTab !== "study") {
        switchTab("study");
    }
    isTourActive = true;
    tourLayer.classList.remove("hidden");
    renderTourStep(0);
}

function endInteractiveTour(completed = false) {
    if (!tourLayer) return;
    isTourActive = false;
    tourLayer.classList.add("hidden");
    try {
        localStorage.setItem(TOUR_DONE_KEY, "1");
    } catch {}
    if (completed) {
        spawnSparkleBurst(cardContainer, "easy");
        showToast("🚀 Sẵn sàng rồi! Chạm vào thẻ để bắt đầu học ngay nhé!");
    }
}

if (openHelpBtn) {
    openHelpBtn.addEventListener("click", openHelpModal);
}
if (closeHelpBtn) {
    closeHelpBtn.addEventListener("click", closeHelpModal);
}
if (helpModal) {
    helpModal.addEventListener("click", (e) => {
        if (e.target === helpModal) closeHelpModal();
    });
}
if (replayTourBtn) {
    replayTourBtn.addEventListener("click", startInteractiveTour);
}
if (copyHelpEmailBtn) {
    copyHelpEmailBtn.addEventListener("click", async () => {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(HELP_EMAIL);
            } else {
                const ta = document.createElement("textarea");
                ta.value = HELP_EMAIL;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
            }
            showToast(`Đã sao chép email: ${HELP_EMAIL}`);
        } catch {
            showToast(`Email liên hệ: ${HELP_EMAIL}`);
        }
    });
}
if (helpOpenFeedbackBtn) {
    helpOpenFeedbackBtn.addEventListener("click", () => {
        closeHelpModal();
        if (typeof openFeedbackBtn !== "undefined" && openFeedbackBtn) {
            openFeedbackBtn.click();
        }
    });
}

if (tourSkipBtn) {
    tourSkipBtn.addEventListener("click", () => endInteractiveTour(false));
}
if (tourPrevBtn) {
    tourPrevBtn.addEventListener("click", () => renderTourStep(tourStepIndex - 1));
}
if (tourNextBtn) {
    tourNextBtn.addEventListener("click", () => {
        if (tourStepIndex >= TOUR_STEPS.length - 1) {
            endInteractiveTour(true);
        } else {
            renderTourStep(tourStepIndex + 1);
        }
    });
}
if (tourLayer) {
    tourLayer.addEventListener("click", (e) => {
        if (e.target === tourLayer) endInteractiveTour(false);
    });
}

window.addEventListener("resize", () => {
    if (isTourActive) positionTourStep(TOUR_STEPS[tourStepIndex]);
});
window.addEventListener("scroll", () => {
    if (isTourActive) positionTourStep(TOUR_STEPS[tourStepIndex]);
}, { passive: true });
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        if (isTourActive) {
            endInteractiveTour(false);
            return;
        }
        if (helpModal && !helpModal.classList.contains("hidden")) {
            closeHelpModal();
        }
    } else if (isTourActive && e.key === "ArrowRight") {
        e.preventDefault();
        if (tourStepIndex >= TOUR_STEPS.length - 1) endInteractiveTour(true);
        else renderTourStep(tourStepIndex + 1);
    } else if (isTourActive && e.key === "ArrowLeft" && tourStepIndex > 0) {
        e.preventDefault();
        renderTourStep(tourStepIndex - 1);
    }
});

init().then(() => {
    renderProfileView();
    applyPwaShortcutAction();
    try {
        if (localStorage.getItem(TOUR_DONE_KEY) !== "1") {
            setTimeout(() => {
                const anyModalOpen = document.querySelector(".modal-backdrop:not(.hidden)");
                if (!anyModalOpen && !isTourActive) {
                    startInteractiveTour();
                }
            }, 900);
        }
    } catch {}
});

// --- TAB CÁ NHÂN & CÀI ĐẶT APP (PROFILE HUB + BACKUP/RESTORE JSON) ---
var profileUiReady = false;
const profileAvatar = document.getElementById("profileAvatar");
const profileDisplayName = document.getElementById("profileDisplayName");
const profileRoleBadge = document.getElementById("profileRoleBadge");
const profileSubText = document.getElementById("profileSubText");
const profileXpStat = document.getElementById("profileXpStat");
const profileLevelSub = document.getElementById("profileLevelSub");
const profileStreakStat = document.getElementById("profileStreakStat");
const profileTodaySub = document.getElementById("profileTodaySub");
const profileMasteredStat = document.getElementById("profileMasteredStat");
const profileDueSub = document.getElementById("profileDueSub");
const profileLeaderboardBtn = document.getElementById("profileLeaderboardBtn");
const profileAdminBtn = document.getElementById("profileAdminBtn");
const profileLoginBtn = document.getElementById("profileLoginBtn");
const profileLogoutBtn = document.getElementById("profileLogoutBtn");
const profileGoalText = document.getElementById("profileGoalText");
const profileGoalPct = document.getElementById("profileGoalPct");
const profileGoalBar = document.getElementById("profileGoalBar");
const dailyGoalBtns = document.getElementById("dailyGoalBtns");
const profileThemeBtn = document.getElementById("profileThemeBtn");
const profileThemeLabel = document.getElementById("profileThemeLabel");
const profileThemePill = document.getElementById("profileThemePill");
const profileAccentBtn = document.getElementById("profileAccentBtn");
const profileAccentLabel = document.getElementById("profileAccentLabel");
const profileAccentPill = document.getElementById("profileAccentPill");
const profileHapticsToggle = document.getElementById("profileHapticsToggle");
const profileReminderBtn = document.getElementById("profileReminderBtn");
const profileReminderSub = document.getElementById("profileReminderSub");
const profileReminderPill = document.getElementById("profileReminderPill");
const profileAddWordBtn = document.getElementById("profileAddWordBtn");
const profileDictBtn = document.getElementById("profileDictBtn");
const exportBackupBtn = document.getElementById("exportBackupBtn");
const importBackupBtn = document.getElementById("importBackupBtn");
const importBackupInput = document.getElementById("importBackupInput");
const profileInstallBtn = document.getElementById("profileInstallBtn");
const profileFeedbackBtn = document.getElementById("profileFeedbackBtn");
const profileHelpBtn = document.getElementById("profileHelpBtn");
profileUiReady = true;

function updateProfileSettingsUI() {
    if (!profileUiReady) return;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (profileThemeLabel) profileThemeLabel.textContent = isDark ? "Đang dùng: Chế độ Tối" : "Đang dùng: Chế độ Sáng";
    if (profileThemePill) profileThemePill.textContent = isDark ? "🌙 Tối" : "☀️ Sáng";

    const isUk = currentAccent === "uk";
    if (profileAccentLabel) profileAccentLabel.textContent = isUk ? "Anh - Anh (UK)" : "Anh - Mỹ (US)";
    if (profileAccentPill) profileAccentPill.textContent = isUk ? "🇬🇧 UK" : "🇺🇸 US";

    if (profileHapticsToggle) profileHapticsToggle.checked = hapticsEnabled;

    if (window.TOEICNative && typeof window.TOEICNative.getReminderConfig === "function") {
        const cfg = window.TOEICNative.getReminderConfig();
        const timeStr = `${String(cfg.hour).padStart(2, "0")}:${String(cfg.minute).padStart(2, "0")}`;
        if (profileReminderPill) {
            profileReminderPill.textContent = cfg.enabled ? "Đang bật" : "Tắt";
            profileReminderPill.classList.toggle("is-on", cfg.enabled);
        }
        if (profileReminderSub) {
            profileReminderSub.textContent = cfg.enabled
                ? `Đã bật lúc ${timeStr} hằng ngày`
                : "Chưa bật · Giữ chuỗi streak không bị đứt";
        }
    }

    if (dailyGoalBtns) {
        dailyGoalBtns.querySelectorAll(".goal-pill").forEach((btn) => {
            btn.classList.toggle("active", Number(btn.dataset.goal) === dailyGoal);
        });
    }
}

function renderProfileView() {
    if (!profileUiReady) return;
    const isLoggedIn = Boolean(currentUser);
    const isAdmin = Boolean(currentUser && currentUser.role === "admin");
    const displayName = isLoggedIn ? (currentUser.display_name || currentUser.username) : "Chế độ Khách";

    if (profileAvatar) profileAvatar.textContent = displayName.charAt(0).toUpperCase();
    if (profileDisplayName) profileDisplayName.textContent = displayName;
    if (profileRoleBadge) {
        profileRoleBadge.textContent = isAdmin ? "Admin" : isLoggedIn ? "User" : "Khách";
        profileRoleBadge.classList.toggle("is-admin", isAdmin);
    }
    if (profileSubText) {
        profileSubText.textContent = isLoggedIn
            ? `@${currentUser.username} · Đồng bộ đa thiết bị đang bật ☁️`
            : "Đăng nhập để đồng bộ tiến độ giữa điện thoại & máy tính";
    }

    if (profileAdminBtn) profileAdminBtn.classList.toggle("hidden", !isAdmin);
    if (profileLoginBtn) profileLoginBtn.classList.toggle("hidden", isLoggedIn || dbMode !== "postgresql");
    if (profileLogoutBtn) profileLogoutBtn.classList.toggle("hidden", !isLoggedIn);

    const lvl = getLevelInfo(userXp);
    if (profileXpStat) profileXpStat.textContent = `${userXp} XP`;
    if (profileLevelSub) profileLevelSub.textContent = `Lv.${lvl.level} · ${lvl.title}`;

    const todayDone = Number(streakData.todayCount) || 0;
    const goalPct = Math.min(100, Math.round((todayDone / dailyGoal) * 100));
    if (profileStreakStat) profileStreakStat.textContent = `🔥 ${streakData.streak} ngày`;
    if (profileTodaySub) profileTodaySub.textContent = `Hôm nay: ${todayDone}/${dailyGoal} từ`;
    if (profileGoalText) {
        profileGoalText.textContent =
            todayDone >= dailyGoal
                ? `Tuyệt vời! Bạn đã đạt mục tiêu ${todayDone}/${dailyGoal} từ hôm nay 🎉`
                : `Hôm nay: ${todayDone} / ${dailyGoal} từ (còn ${dailyGoal - todayDone} từ)`;
    }
    if (profileGoalPct) profileGoalPct.textContent = `${goalPct}%`;
    if (profileGoalBar) profileGoalBar.style.width = `${goalPct}%`;

    const masteredCountVal = Object.values(progress).filter((r) => r === "easy").length;
    const dueCountVal = getDueSrsWords().length;
    if (profileMasteredStat) profileMasteredStat.textContent = `${masteredCountVal}/${allVocab.length || 0}`;
    if (profileDueSub) {
        profileDueSub.textContent = dueCountVal > 0 ? `${dueCountVal} từ đến hạn ôn` : "Không có từ quá hạn";
    }

    updateProfileSettingsUI();
}

if (dailyGoalBtns) {
    dailyGoalBtns.querySelectorAll(".goal-pill").forEach((btn) => {
        btn.addEventListener("click", () => {
            const nextGoal = Number(btn.dataset.goal);
            if (!VALID_DAILY_GOALS.includes(nextGoal)) return;
            dailyGoal = nextGoal;
            try {
                localStorage.setItem(DAILY_GOAL_KEY, String(dailyGoal));
            } catch {}
            hapticFeedback(12, "light");
            updateStreakBadge();
            renderProfileView();
            showToast(`Đã đặt mục tiêu ${dailyGoal} từ mỗi ngày`);
        });
    });
}

if (profileThemeBtn) {
    profileThemeBtn.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        applyTheme(current === "dark" ? "light" : "dark");
        hapticFeedback(10, "light");
    });
}

if (profileAccentBtn) {
    profileAccentBtn.addEventListener("click", () => {
        currentAccent = currentAccent === "us" ? "uk" : "us";
        try {
            localStorage.setItem(ACCENT_KEY, currentAccent);
        } catch {}
        updateAccentButtonUI();
        hapticFeedback(10, "light");
        showToast(currentAccent === "uk" ? "Đã chọn giọng Anh-Anh (UK)" : "Đã chọn giọng Anh-Mỹ (US)");
    });
}

if (profileHapticsToggle) {
    profileHapticsToggle.addEventListener("change", () => {
        hapticsEnabled = Boolean(profileHapticsToggle.checked);
        try {
            localStorage.setItem(HAPTICS_KEY, hapticsEnabled ? "1" : "0");
        } catch {}
        if (hapticsEnabled) hapticFeedback(15, "medium");
        showToast(hapticsEnabled ? "Đã bật rung phản hồi (Haptics)" : "Đã tắt rung phản hồi");
    });
}

if (profileReminderBtn) {
    profileReminderBtn.addEventListener("click", async () => {
        if (!window.TOEICNative || typeof window.TOEICNative.setDailyReminder !== "function") {
            showToast("Tính năng nhắc học sẵn sàng trên bản App điện thoại!");
            return;
        }
        const cfg = window.TOEICNative.getReminderConfig();
        const nextEnabled = !cfg.enabled;
        const result = await window.TOEICNative.setDailyReminder(nextEnabled, 20, 0);
        updateProfileSettingsUI();
        showToast(result.message || (nextEnabled ? "Đã bật nhắc học" : "Đã tắt nhắc học"));
    });
}

if (profileLeaderboardBtn) {
    profileLeaderboardBtn.addEventListener("click", () => openLeaderboardModal());
}
if (profileAddWordBtn) {
    profileAddWordBtn.addEventListener("click", () => openAddWordModal());
}
if (profileDictBtn) {
    profileDictBtn.addEventListener("click", () => openQuickDictModal("search"));
}
if (profileFeedbackBtn) {
    profileFeedbackBtn.addEventListener("click", () => openFeedbackModal());
}
if (profileHelpBtn) {
    profileHelpBtn.addEventListener("click", () => openHelpModal());
}
if (profileLogoutBtn && logoutBtn) {
    profileLogoutBtn.addEventListener("click", () => logoutBtn.click());
}
if (profileInstallBtn) {
    profileInstallBtn.addEventListener("click", () => {
        const nativeInstallBtn = document.getElementById("installAppBtn");
        if (nativeInstallBtn) {
            nativeInstallBtn.click();
        } else {
            showToast("Mở menu trình duyệt → Thêm vào Màn hình chính để cài App!");
        }
    });
}

if (exportBackupBtn) {
    exportBackupBtn.addEventListener("click", () => {
        try {
            const payload = {
                app: "toeic-master",
                version: 1,
                exportedAt: new Date().toISOString(),
                data: {
                    progress,
                    srs_schedule: srsSchedule,
                    wrong_words: wrongWords,
                    starred_ids: [...starredIds],
                    skipped_ids: [...skippedIds],
                    notes: wordNotes,
                    daily_log: dailyLog,
                    streak: streakData,
                    xp: userXp,
                    blitz_best: blitzBest,
                    daily_goal: dailyGoal
                }
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `toeic-master-backup-${getLocalDateStr()}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            hapticFeedback(15, "success");
            showToast("Đã tải file sao lưu tiến độ học!");
        } catch {
            showToast("Không thể xuất file sao lưu");
        }
    });
}

if (importBackupBtn && importBackupInput) {
    importBackupBtn.addEventListener("click", () => {
        importBackupInput.value = "";
        importBackupInput.click();
    });

    importBackupInput.addEventListener("change", async () => {
        const file = importBackupInput.files && importBackupInput.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
            showToast("File sao lưu vượt quá 2MB.");
            return;
        }
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const data = parsed && parsed.app === "toeic-master" && parsed.data && typeof parsed.data === "object"
                ? parsed.data
                : null;
            if (!data) {
                showToast("File JSON không đúng định dạng backup TOEIC Master.");
                return;
            }

            if (data.progress && typeof data.progress === "object" && !Array.isArray(data.progress)) {
                Object.entries(data.progress).forEach(([idStr, rate]) => {
                    const id = Number(idStr);
                    if (vocabById.has(id) && (rate === "forget" || rate === "hard" || rate === "easy")) {
                        progress[id] = rate;
                    }
                });
                localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
            }
            if (data.srs_schedule && typeof data.srs_schedule === "object" && !Array.isArray(data.srs_schedule)) {
                Object.entries(data.srs_schedule).forEach(([idStr, entry]) => {
                    const id = Number(idStr);
                    const norm = normalizeSrsEntry(entry);
                    if (vocabById.has(id) && norm) srsSchedule[id] = norm;
                });
                saveSrsSchedule();
            }
            if (data.wrong_words && typeof data.wrong_words === "object" && !Array.isArray(data.wrong_words)) {
                Object.entries(data.wrong_words).forEach(([idStr, entry]) => {
                    const id = Number(idStr);
                    if (vocabById.has(id) && entry && typeof entry === "object") {
                        wrongWords[id] = {
                            id,
                            wrongCount: Math.max(1, Math.round(Number(entry.wrongCount) || 1)),
                            addedAt: Math.max(0, Number(entry.addedAt) || Date.now())
                        };
                    }
                });
                saveWrongWords();
            }
            if (Array.isArray(data.starred_ids)) {
                data.starred_ids.forEach((v) => {
                    const id = Number(v);
                    if (vocabById.has(id)) starredIds.add(id);
                });
                saveStarredIds();
            }
            if (Array.isArray(data.skipped_ids)) {
                data.skipped_ids.forEach((v) => {
                    const id = Number(v);
                    if (vocabById.has(id)) skippedIds.add(id);
                });
                saveSkippedIds();
            }
            if (data.notes && typeof data.notes === "object" && !Array.isArray(data.notes)) {
                Object.entries(data.notes).forEach(([idStr, noteVal]) => {
                    const id = Number(idStr);
                    if (vocabById.has(id) && typeof noteVal === "string" && noteVal.trim()) {
                        wordNotes[id] = noteVal.slice(0, 300);
                    }
                });
                saveWordNotes();
            }
            if (data.daily_log && typeof data.daily_log === "object" && !Array.isArray(data.daily_log)) {
                Object.entries(data.daily_log).forEach(([k, val]) => {
                    if (/^\d{4}-\d{2}-\d{2}$/.test(k)) {
                        const n = Math.max(0, Math.round(Number(val) || 0));
                        if (n > 0) dailyLog[k] = Math.max(Number(dailyLog[k]) || 0, n);
                    }
                });
                localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(dailyLog));
            }
            if (VALID_DAILY_GOALS.includes(Number(data.daily_goal))) {
                dailyGoal = Number(data.daily_goal);
                localStorage.setItem(DAILY_GOAL_KEY, String(dailyGoal));
            }

            updateAllBandStats();
            updateWrongBadges();
            updateSkippedBadge();
            updateStarredBadge();
            updateStreakBadge();
            updateSrsDueBanner();
            renderStudyHeatmap();
            renderProfileView();
            scheduleCloudSync();
            hapticFeedback([20, 40, 20], "success");
            showToast("Khôi phục dữ liệu học tập thành công!");
        } catch {
            showToast("Không đọc được file sao lưu JSON.");
        }
    });
}

// =========================================================
// WAVE 1 INTEGRATION GLUE: TOPICS, PART 5, STUDY PLAN,
// BADGES + STREAK FREEZE, MIC SHADOWING & CUSTOM DECKS
// =========================================================
let activeTopicSlug = null;
let activeCustomDeckId = null;

function refreshTopicBarUI() {
    const bar = document.getElementById("topicDecksBar");
    if (!bar || !window.ToeicTopics || !Array.isArray(allVocab) || allVocab.length === 0) return;
    window.ToeicTopics.renderTopicBar(bar, {
        allVocab,
        progress,
        activeTopic: practiceSource === "topic" ? activeTopicSlug : "all",
        onSelect: (slug) => {
            if (!slug || slug === "all") {
                activeTopicSlug = null;
                if (practiceSource === "topic") {
                    practiceSource = "session";
                    studyQueue = buildStudyQueue(currentSessionWords);
                    currentIndex = 0;
                    updateSessionBar();
                    renderCard(false);
                }
                refreshTopicBarUI();
                return;
            }
            const words = window.ToeicTopics.filterVocabByTopic(allVocab, slug, "all");
            if (words.length === 0) {
                showToast("Chủ đề này chưa có từ vựng!");
                return;
            }
            stopAutoPlay();
            activeTopicSlug = slug;
            activeCustomDeckId = null;
            practiceSource = "topic";
            studyQueue = buildStudyQueue(words);
            currentIndex = 0;
            updateSessionBar();
            renderCard(false);
            refreshTopicBarUI();
            const meta = window.ToeicTopics.getTopicMeta(slug);
            showToast(`Đang học chủ đề ${meta.icon} ${meta.label} (${words.length} từ)`);
        }
    });
}

function getBadgeMetricsSnapshot() {
    const studiedCount = Object.keys(progress).length;
    const masteredCountVal = allVocab.filter(w => progress[w.id] === "easy").length;
    const bandClear = ["500-600", "600-700", "700-800", "800-900"].some(b => {
        const bw = allVocab.filter(w => w.level === b);
        if (bw.length === 0) return false;
        const m = bw.filter(w => progress[w.id] === "easy").length;
        return m / bw.length >= 0.8;
    });
    const wrongCount = Object.keys(wrongWords).length;
    const hour = new Date().getHours();
    return {
        studiedCount,
        masteredCount: masteredCountVal,
        streak: Number(streakData.streak) || 0,
        bandClear,
        blitzBest: Number(blitzBest) || 0,
        wrongCount,
        hadWrongWords: wrongCount > 0 || studiedCount >= 10,
        currentHour: hour
    };
}

function initWave1Enhancements() {
    // 1. Topic Decks bar
    refreshTopicBarUI();

    // 2. Part 5 Mini-Test
    if (window.ToeicPart5) {
        window.ToeicPart5.init({
            containerEl: document.getElementById("part5Box"),
            getCurrentBand: () => currentBand,
            getAllVocab: () => allVocab,
            onAddXp: (delta) => addXp(delta),
            onAddWrongWord: (wordId) => addWrongWord(wordId),
            onRecordDaily: () => {
                recordDailyActivity();
                if (window.ToeicStudyPlan) window.ToeicStudyPlan.trackEvent("quiz_complete", 1);
            },
            onLaunchConfetti: (n) => launchConfetti(n),
            onToast: (msg) => showToast(msg)
        });
    }

    // 3. Exam Study Plan & Daily Missions
    const spBanner = document.getElementById("studyPlanBanner");
    const spModal = document.getElementById("studyPlanModal");
    const spBody = document.getElementById("studyPlanModalBody");
    const closeSpBtn = document.getElementById("closeStudyPlanBtn");

    function openStudyPlanModal() {
        if (!spModal) return;
        spModal.classList.remove("hidden");
        if (window.ToeicStudyPlan) window.ToeicStudyPlan.renderModal(spBody);
    }
    function closeStudyPlanModal() {
        if (spModal) spModal.classList.add("hidden");
    }
    if (closeSpBtn) closeSpBtn.addEventListener("click", closeStudyPlanModal);
    if (spModal) {
        spModal.addEventListener("click", (e) => {
            if (e.target === spModal) closeStudyPlanModal();
        });
    }
    if (spBanner) {
        spBanner.addEventListener("click", () => openStudyPlanModal());
    }

    if (window.ToeicStudyPlan) {
        window.ToeicStudyPlan.init({
            getAllVocab: () => allVocab,
            getProgress: () => progress,
            getDueSrsCount: () => getDueSrsWords().length,
            onAddXp: (delta) => addXp(delta),
            onScheduleSync: () => scheduleCloudSync(),
            onLaunchConfetti: (n) => launchConfetti(n),
            onToast: (msg) => showToast(msg),
            bannerEl: spBanner,
            modalBodyEl: spBody
        });
        if (spBanner) spBanner.classList.remove("hidden");
    }

    // 4. Achievement Badges & Streak Freeze
    if (window.ToeicBadges) {
        window.ToeicBadges.init({
            getMetrics: getBadgeMetricsSnapshot,
            onLaunchConfetti: (n) => launchConfetti(n),
            onToast: (msg) => showToast(msg),
            onScheduleSync: () => scheduleCloudSync(),
            containerEl: document.getElementById("badgesSectionContainer")
        });
        const freezeRes = window.ToeicBadges.processStreakFreeze(streakData, getLocalDateStr());
        if (freezeRes && freezeRes.usedFreeze && freezeRes.streakData) {
            streakData = freezeRes.streakData;
            try { localStorage.setItem(STREAK_KEY, JSON.stringify(streakData)); } catch {}
            updateStreakBadge();
        }
        window.ToeicBadges.checkAndNotify();
    }

    // 5. Mic Shadowing on Flashcard
    const micBtn = document.getElementById("micSpeakBtn");
    const micRes = document.getElementById("micResultBox");
    if (window.ToeicMicShadowing) {
        window.ToeicMicShadowing.init({
            getAccent: () => currentAccent,
            onStopTts: () => {
                if (typeof ttsAudio !== "undefined" && ttsAudio) {
                    try { ttsAudio.pause(); } catch {}
                }
                if ("speechSynthesis" in window) {
                    try { window.speechSynthesis.cancel(); } catch {}
                }
            },
            onAddXp: (delta) => addXp(delta),
            onSparkle: (el) => spawnSparkleBurst(el || micBtn, "easy"),
            onToast: (msg) => showToast(msg)
        });
        if (micBtn) {
            micBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                const currentWord = studyQueue[currentIndex];
                if (!currentWord) return;
                window.ToeicMicShadowing.startPractice({
                    expectedText: currentWord.word,
                    wordId: currentWord.id,
                    buttonEl: micBtn,
                    resultEl: micRes
                });
            });
        }
    }

    // 6. Personal Custom Decks
    const dictTabDecks = document.getElementById("dictTabDecks");
    const saveToDeckBtn = document.getElementById("saveToDeckBtn");
    if (dictTabDecks) {
        dictTabDecks.addEventListener("click", () => switchDictTab("decks"));
    }
    if (window.ToeicCustomDecks) {
        window.ToeicCustomDecks.init({
            getAllVocab: () => allVocab,
            getVocabById: () => vocabById,
            onStartDeckStudy: (deckId) => {
                const words = window.ToeicCustomDecks.getDeckWords(deckId);
                if (!words || words.length === 0) {
                    showToast("Bộ thẻ này chưa có từ nào!");
                    return;
                }
                closeQuickDictModal();
                activeCustomDeckId = deckId;
                activeTopicSlug = null;
                practiceSource = "custom_deck";
                studyQueue = [...words];
                currentIndex = 0;
                switchTab("study");
                updateSessionBar();
                renderCard(false);
            },
            onStartDeckQuiz: (deckId) => {
                const words = window.ToeicCustomDecks.getDeckWords(deckId);
                if (!words || words.length === 0) {
                    showToast("Bộ thẻ này chưa có từ nào!");
                    return;
                }
                closeQuickDictModal();
                activeCustomDeckId = deckId;
                activeTopicSlug = null;
                practiceSource = "custom_deck";
                if (quizMode === "part5") quizMode = "mcq";
                switchTab("test");
                updateSessionBar();
            },
            onScheduleSync: () => scheduleCloudSync(),
            onToast: (msg) => showToast(msg),
            containerEl: document.getElementById("customDecksPanel")
        });
    }
    if (saveToDeckBtn) {
        saveToDeckBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const currentWord = studyQueue[currentIndex];
            if (currentWord && window.ToeicCustomDecks) {
                window.ToeicCustomDecks.openQuickSavePopover(currentWord);
            }
        });
    }

    // Track events for Study Plan Missions + Badges cleanly via delegated hooks
    document.querySelectorAll(".btn-srs").forEach((btn) => {
        btn.addEventListener("click", () => {
            if (window.ToeicStudyPlan) {
                window.ToeicStudyPlan.trackEvent("card", 1);
                if (practiceSource === "srs_due" || practiceSource === "wrong") {
                    window.ToeicStudyPlan.trackEvent("srs_review", 1);
                }
            }
            if (window.ToeicBadges) {
                setTimeout(() => window.ToeicBadges.checkAndNotify(), 280);
            }
        });
    });
    const audioTrigger = document.getElementById("audioBtn");
    if (audioTrigger) {
        audioTrigger.addEventListener("click", () => {
            if (window.ToeicStudyPlan) window.ToeicStudyPlan.trackEvent("audio", 1);
        });
    }
}
