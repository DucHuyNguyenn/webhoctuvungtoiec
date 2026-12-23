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
let practiceSource = "session"; // "session" | "wrong" | "history"

// Phiên 40 từ đồng bộ cho từng level: { [band]: number[] }
let sessionsByBand = safeLoadJSON(SESSIONS_KEY, {});
let progress = safeLoadJSON(STORAGE_KEY, {});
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
let quizMode = "mcq"; // "mcq" | "dictation"
let dictationRevealCount = 1;

// Phát âm & chuỗi ngày học
let currentAccent = localStorage.getItem(ACCENT_KEY) === "uk" ? "uk" : "us";
let streakData = loadStreakData();

// DOM Elements
const bandBtns = document.querySelectorAll(".band-btn");
const tabStudy = document.getElementById("tabStudy");
const tabTest = document.getElementById("tabTest");
const tabWrong = document.getElementById("tabWrong");
const tabHistory = document.getElementById("tabHistory");
const wrongTabBadge = document.getElementById("wrongTabBadge");
const historyTabBadge = document.getElementById("historyTabBadge");

const studyView = document.getElementById("studyView");
const testView = document.getElementById("testView");
const wrongView = document.getElementById("wrongView");
const historyView = document.getElementById("historyView");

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
const totalMasteredText = document.getElementById("totalMasteredText");
const dbStatusBadge = document.getElementById("dbStatusBadge");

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
const quizModeMcq = document.getElementById("quizModeMcq");
const quizModeDictation = document.getElementById("quizModeDictation");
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
}

themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark");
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

        updateAllBandStats();
        updateWrongBadges();
        updateStreakBadge();
        updateAccentButtonUI();
        const shouldContinue = await loadCurrentUser();
        if (!shouldContinue) return;
        await loadSessionHistory();
        loadBand(currentBand);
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
    if (practiceSource === "history" && activeHistorySession) {
        return (activeHistorySession.word_ids || [])
            .map(id => vocabById.get(Number(id)))
            .filter(Boolean);
    }
    return currentSessionWords;
}

function updateSessionBar() {
    if (activeTab === "wrong" || activeTab === "history") {
        sessionBar.classList.add("hidden");
        return;
    }
    sessionBar.classList.remove("hidden");
    sessionBar.classList.remove("wrong-mode", "history-mode");

    if (practiceSource === "wrong") {
        const count = getActiveWordsPool().length;
        sessionBar.classList.add("wrong-mode");
        sessionLabel.textContent = `Đang ôn từ làm sai (${count} từ)`;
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
    } else {
        sessionLabel.textContent = `Phiên ${currentSessionWords.length} từ đồng bộ · Mốc ${currentBand}`;
        exitWrongPracticeBtn.classList.add("hidden");
        newSessionBtn.classList.remove("hidden");
    }
}

function loadBand(band, forceNewSession = false) {
    currentBand = band;
    practiceSource = "session";
    activeHistorySession = null;
    currentSessionWords = forceNewSession
        ? generateSessionForBand(band, true)
        : getOrCreateSessionForBand(band);

    studyQueue = [...currentSessionWords];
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
        return;
    }

    const wordObj = studyQueue[currentIndex];
    flashcard.classList.remove("flipped");

    if (animate) {
        flashcard.classList.remove("card-swap");
        void flashcard.offsetWidth;
        flashcard.classList.add("card-swap");
    }

    cardPos.textContent = wordObj.pos;
    cardLevelTag.textContent = wordObj.level;
    cardWord.textContent = wordObj.word;
    cardBackWord.textContent = `${wordObj.word} (${wordObj.pos})`;
    cardIpa.textContent = wordObj.ipa || "";
    cardMeaning.textContent = wordObj.meaning;
    renderHighlightedExample(cardExample, wordObj.example || "Chưa có câu ví dụ.", wordObj.example ? wordObj.word : "");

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

    studyCounter.textContent = `Thẻ ${currentIndex + 1} / ${studyQueue.length}`;

    const pool = getActiveWordsPool();
    const masteredInPool = pool.filter(w => progress[w.id] === "easy").length;
    masteredCount.textContent = `Thuộc phiên này: ${masteredInPool} / ${pool.length}`;

    const percent = Math.round(((currentIndex + 1) / studyQueue.length) * 100);
    studyProgressBar.style.width = `${percent}%`;

    updateAllBandStats();
}

function toggleFlip() {
    flashcard.classList.toggle("flipped");
}

cardContainer.addEventListener("click", (e) => {
    if (
        e.target.closest(".audio-btn") ||
        e.target.closest(".mini-audio-btn") ||
        e.target.closest(".audio-controls-row") ||
        e.target.closest(".accent-pill-btn") ||
        e.target.closest(".slow-audio-btn")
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
        speakWord(studyQueue[currentIndex].example, e.currentTarget);
    }
});

function rateCurrentCard(rate) {
    if (studyQueue.length === 0) return;
    const currentWord = studyQueue[currentIndex];
    progress[currentWord.id] = rate;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    recordDailyActivity();

    if (rate === "forget") {
        studyQueue.push(currentWord);
    }

    currentIndex = (currentIndex + 1) % studyQueue.length;
    renderCard(true);
}

document.querySelectorAll(".btn-srs").forEach(btn => {
    btn.addEventListener("click", () => {
        rateCurrentCard(btn.dataset.rate);
    });
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && feedbackModal && !feedbackModal.classList.contains("hidden")) {
        closeFeedbackModal();
        return;
    }
    if (e.key === "Escape" && addWordModal && !addWordModal.classList.contains("hidden")) {
        closeAddWordModal();
        return;
    }
    if (activeTab !== "study") return;
    if (feedbackModal && !feedbackModal.classList.contains("hidden")) return;
    if (addWordModal && !addWordModal.classList.contains("hidden")) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;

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

// --- PHẦN BÀI TEST TRẮC NGHIỆM (ĐỒNG BỘ 40 TỪ + TỰ LƯU TỪ SAI) ---
function startQuiz() {
    clearTimeout(quizAutoTimer);
    const pool = getActiveWordsPool();
    if (pool.length === 0) {
        if (practiceSource === "wrong") {
            showToast("Sổ từ sai đang trống!");
            switchTab("wrong");
        }
        return;
    }

    // Dùng đúng bộ từ của phiên hiện tại (trùng khớp 100% với Flashcard), chỉ xáo trộn thứ tự câu hỏi
    quizList = shuffleArray(pool);
    quizIndex = 0;
    quizScore = 0;
    sessionMissedWords = [];

    document.getElementById("quizBox").classList.remove("hidden");
    document.getElementById("quizResult").classList.add("hidden");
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
    document.getElementById("testProgress").textContent = `Câu ${quizIndex + 1} / ${quizList.length}`;
    document.getElementById("testScore").textContent = `Điểm: ${quizScore}`;

    quizPos.textContent = current.pos || "n";
    quizLevel.textContent = current.level || currentBand;
    quizFeedback.classList.add("hidden");
    quizFeedback.classList.remove("is-correct", "is-wrong");

    const percent = Math.round(((quizIndex + 1) / quizList.length) * 100);
    quizProgressBar.style.width = `${percent}%`;

    if (quizMode === "dictation") {
        quizOptions.classList.add("hidden");
        quizOptions.innerHTML = "";
        if (dictationForm) dictationForm.classList.remove("hidden");
        if (quizPromptLabel) quizPromptLabel.textContent = "Nghe phát âm và gõ lại từ tiếng Anh";

        quizWord.textContent = current.meaning;
        quizIpa.textContent = current.ipa || "";
        quizIpa.classList.add("hidden");

        dictationRevealCount = 1;
        if (dictationHint) dictationHint.textContent = formatDictationHint(current.word, dictationRevealCount);
        if (dictationInput) {
            dictationInput.value = "";
            dictationInput.disabled = false;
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
    if (quizPromptLabel) quizPromptLabel.textContent = "Chọn nghĩa đúng của từ sau";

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
    quizFeedback.classList.remove("hidden", "is-correct", "is-wrong");

    if (isCorrect) {
        quizScore++;
        document.getElementById("testScore").textContent = `Điểm: ${quizScore}`;
        quizFeedback.classList.add("is-correct");

        if (practiceSource === "wrong" && autoRemoveWrongCheck.checked && wrongWords[currentWord.id]) {
            removeWrongWord(currentWord.id, false);
            feedbackBadge.textContent = "Chính xác! Đã xóa khỏi Sổ từ sai";
        } else {
            feedbackBadge.textContent = "Chính xác!";
        }
    } else {
        addWrongWord(currentWord.id);
        if (!sessionMissedWords.some(w => w.id === currentWord.id)) {
            sessionMissedWords.push(currentWord);
        }

        quizFeedback.classList.add("is-wrong");
        feedbackBadge.textContent = "Chưa đúng · Đã thêm vào Sổ từ sai";
    }

    feedbackMeaning.textContent = `${currentWord.word} (${currentWord.pos}): ${currentWord.meaning}`;
    renderHighlightedExample(feedbackExample, currentWord.example || "", currentWord.word);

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

if (quizModeMcq) {
    quizModeMcq.addEventListener("click", () => {
        if (quizMode === "mcq") return;
        quizMode = "mcq";
        quizModeMcq.classList.add("active");
        if (quizModeDictation) quizModeDictation.classList.remove("active");
        startQuiz();
    });
}

if (quizModeDictation) {
    quizModeDictation.addEventListener("click", () => {
        if (quizMode === "dictation") return;
        quizMode = "dictation";
        quizModeDictation.classList.add("active");
        if (quizModeMcq) quizModeMcq.classList.remove("active");
        startQuiz();
    });
}

if (dictationRevealBtn) {
    dictationRevealBtn.addEventListener("click", () => {
        if (!isAnswering || quizMode !== "dictation" || !quizList[quizIndex]) return;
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
        if (!isAnswering || quizMode !== "dictation" || !quizList[quizIndex]) return;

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
    quizIndex++;
    if (quizIndex < quizList.length) {
        renderQuestion();
    } else {
        showQuizResult();
    }
}

nextQuestionBtn.addEventListener("click", advanceQuiz);

function showQuizResult() {
    document.getElementById("quizBox").classList.add("hidden");
    document.getElementById("quizResult").classList.remove("hidden");

    const total = quizList.length;
    const wrong = total - quizScore;
    const pct = total > 0 ? Math.round((quizScore / total) * 100) : 0;

    document.getElementById("resultPercent").textContent = `${pct}%`;
    document.getElementById("resultCorrectNum").textContent = quizScore;
    document.getElementById("resultWrongNum").textContent = wrong;

    const scopeText = practiceSource === "wrong"
        ? "trong Sổ từ sai"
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
}

function removeWrongWord(wordId, showFeedback = true) {
    delete wrongWords[wordId];
    saveWrongWords();
    updateWrongBadges();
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
        card.querySelector(".wrong-item-example").textContent = item.example;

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
    studyQueue = list.slice(0, SESSION_SIZE);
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
    studyQueue = [...words];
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
    activeTab = tabName;

    const tabs = [
        { name: "study", btn: tabStudy, view: studyView },
        { name: "test", btn: tabTest, view: testView },
        { name: "wrong", btn: tabWrong, view: wrongView },
        { name: "history", btn: tabHistory, view: historyView }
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
            studyQueue = [...currentSessionWords];
            currentIndex = 0;
        }
        renderCard(false);
    } else if (tabName === "test") {
        startQuiz();
    } else if (tabName === "wrong") {
        renderWrongList();
    } else if (tabName === "history") {
        renderHistoryList();
    }
}

tabStudy.addEventListener("click", () => switchTab("study"));
tabTest.addEventListener("click", () => switchTab("test"));
tabWrong.addEventListener("click", () => switchTab("wrong"));
if (tabHistory) {
    tabHistory.addEventListener("click", () => switchTab("history"));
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
    streakBadge.textContent = `🔥 ${streakData.streak} ngày · ${streakData.todayCount}/20`;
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
    updateStreakBadge();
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
let activeSpeakingBtn = null;
let speechVoices = [];
let ttsCallToken = 0;

function updateAccentButtonUI() {
    if (!accentToggleBtn) return;
    accentToggleBtn.textContent = currentAccent === "uk" ? "🇬🇧 UK" : "🇺🇸 US";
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
    utter.rate = opts.slow ? 0.72 : 0.95;

    setSpeakingBtn(btnEl, true);
    const clear = () => setSpeakingBtn(btnEl, false);
    utter.onend = clear;
    utter.onerror = clear;

    synth.speak(utter);
}

function speakWord(text, btnEl, opts = {}) {
    const cleanText = String(text || "").trim();
    if (!cleanText) return;

    const token = ++ttsCallToken;
    let fallbackTriggered = false;

    const triggerFallback = () => {
        if (token !== ttsCallToken || fallbackTriggered) return;
        fallbackTriggered = true;
        speakWithWebSpeech(cleanText, btnEl, opts);
    };

    ttsAudio.onended = null;
    ttsAudio.onerror = null;
    ttsAudio.pause();

    const rate = opts.slow ? 0.75 : 1.0;
    const url = `/api/tts?text=${encodeURIComponent(cleanText)}&accent=${currentAccent}`;

    setSpeakingBtn(btnEl, true);
    ttsAudio.src = url;
    ttsAudio.playbackRate = rate;

    ttsAudio.onended = () => {
        if (token === ttsCallToken) setSpeakingBtn(btnEl, false);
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

    studyQueue = [...currentSessionWords];
    currentIndex = 0;

    updateAllBandStats();
    switchTab("study");
    renderCard(true);
}

if (addWordForm) {
    addWordForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        showFormError("");

        const payload = {
            word: inputWord.value.trim(),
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
            const duplicate = allVocab.some(
                w => w.word.toLowerCase() === payload.word.toLowerCase() && w.level === payload.level
            );
            if (duplicate) {
                showFormError("Từ này đã tồn tại trong mốc điểm này rồi!");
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
    return true;
}

if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
        try {
            await fetch("/api/auth?action=logout", {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({ session_key: presenceSessionKey })
            });
        } catch {}
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(HISTORY_KEY);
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

// --- PWA INSTALL BANNER ---
(() => {
    const INSTALL_DISMISSED_KEY = "toeic_install_dismissed_v1";
    const INSTALL_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

    const installAppBanner = document.getElementById("installAppBanner");
    const installAppDesc = document.getElementById("installAppDesc");
    const installAppBtn = document.getElementById("installAppBtn");
    const dismissInstallBtn = document.getElementById("dismissInstallBtn");

    let deferredInstallPrompt = null;
    let installMode = null;

    const isStandalone = () =>
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true;

    const isIOS = () =>
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

    function isRecentlyDismissed() {
        try {
            const raw = localStorage.getItem(INSTALL_DISMISSED_KEY);
            if (!raw) return false;
            const ts = Number(raw);
            return Number.isFinite(ts) && Date.now() - ts < INSTALL_DISMISS_TTL_MS;
        } catch {
            return false;
        }
    }

    function hideInstallBanner() {
        if (installAppBanner) {
            installAppBanner.classList.add("hidden");
        }
    }

    function showInstallBanner(mode) {
        if (!installAppBanner || isStandalone() || isRecentlyDismissed()) return;
        installMode = mode;

        if (mode === "ios") {
            if (installAppDesc) {
                installAppDesc.textContent = "Trên iPhone: bấm nút Chia sẻ (↑) rồi chọn 'Thêm vào MH chính'";
            }
            if (installAppBtn) {
                installAppBtn.textContent = "Hướng dẫn";
            }
        }

        installAppBanner.classList.remove("hidden");
    }

    if (installAppBtn) {
        installAppBtn.addEventListener("click", async () => {
            if (installMode === "ios") {
                if (typeof showToast === "function") {
                    showToast("Safari: chạm biểu tượng Chia sẻ (↑) ở dưới → Thêm vào Màn hình chính");
                }
                return;
            }
            if (!deferredInstallPrompt) return;
            try {
                deferredInstallPrompt.prompt();
                const choiceResult = await deferredInstallPrompt.userChoice;
                deferredInstallPrompt = null;
                hideInstallBanner();
                if (choiceResult && choiceResult.outcome === "accepted" && typeof showToast === "function") {
                    showToast("Đang cài đặt ứng dụng TOEIC Master...");
                }
            } catch {
                deferredInstallPrompt = null;
                hideInstallBanner();
            }
        });
    }

    if (dismissInstallBtn) {
        dismissInstallBtn.addEventListener("click", () => {
            hideInstallBanner();
            try {
                localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
            } catch {}
        });
    }

    window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        showInstallBanner("android");
    });

    window.addEventListener("appinstalled", () => {
        deferredInstallPrompt = null;
        hideInstallBanner();
        if (typeof showToast === "function") {
            showToast("Đã cài đặt ứng dụng TOEIC Master!");
        }
    });

    if (isIOS() && !isStandalone() && !isRecentlyDismissed()) {
        showInstallBanner("ios");
    }
})();

// --- SERVICE WORKER ---
function registerSW() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("sw.js").catch(console.error);
    }
}

init();
