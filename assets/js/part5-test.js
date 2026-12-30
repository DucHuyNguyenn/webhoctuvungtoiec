(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.ToeicPart5 = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const DATA_URL = "data/part5.json";
    const HISTORY_KEY = "toeic_part5_history_v1";
    const MAX_HISTORY_ITEMS = 30;
    const MAX_XP_PER_TEST = 80;
    const OPTION_LETTERS = ["A", "B", "C", "D"];
    const VALID_BANDS = ["500-600", "600-700", "700-800", "800-900"];

    const CATEGORY_ORDER = ["word_form", "vocab", "prep_conj", "verb_tense"];
    const CATEGORY_LABELS = {
        word_form: "Từ loại",
        vocab: "Từ vựng",
        prep_conj: "Giới từ/Liên từ",
        verb_tense: "Động từ"
    };

    const PRESETS = [
        { count: 10, seconds: 4 * 60, label: "10 câu", sub: "4 phút" },
        { count: 20, seconds: 8 * 60, label: "20 câu", sub: "8 phút" },
        { count: 30, seconds: 12 * 60, label: "30 câu", sub: "12 phút" }
    ];

    const MODES = [
        { id: "practice", label: "Luyện tập", desc: "Xem giải thích ngay sau từng câu" },
        { id: "exam", label: "Thi thử", desc: "Nộp bài mới chấm & xem giải thích" }
    ];

    let hooks = {
        containerEl: null,
        getCurrentBand: null,
        getAllVocab: null,
        onAddXp: null,
        onAddWrongWord: null,
        onRecordDaily: null,
        onLaunchConfetti: null,
        onToast: null
    };

    let bankCache = null;
    let bankLoadPromise = null;

    let state = {
        phase: "idle", // "idle" | "setup" | "active" | "result"
        config: {
            count: 10,
            seconds: 240,
            bandScope: "current", // "current" | "all" | specific band
            mode: "practice" // "practice" | "exam"
        },
        resolvedBand: "500-600",
        questions: [],
        answers: [], // null or 0..3
        flagged: [], // boolean[]
        currentIndex: 0,
        remainingSeconds: 0,
        startedAt: 0,
        elapsedSeconds: 0,
        timedOut: false,
        pendingSubmitConfirm: false,
        lastResult: null,
        reviewFilter: "wrong", // "wrong" | "all"
        savedWrongWords: new Set(),
        timerId: null,
        keyHandler: null
    };

    // ===== Pure helpers (exported for Node unit tests) =====

    function formatTimer(totalSeconds) {
        const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        const mins = Math.floor(safe / 60);
        const secs = safe % 60;
        return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
    }

    function estimatePart5Xp(correct, total) {
        const safeCorrect = Math.max(0, Math.floor(Number(correct) || 0));
        const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
        if (safeCorrect <= 0 || safeTotal <= 0) return 0;
        const accuracy = Math.round((safeCorrect / safeTotal) * 100);
        const bonus = accuracy >= 80 ? 15 : accuracy >= 50 ? 5 : 0;
        return Math.min(MAX_XP_PER_TEST, safeCorrect * 2 + bonus);
    }

    function scorePart5Submission(questions, answers) {
        const list = Array.isArray(questions) ? questions : [];
        const byCategory = {};
        for (const cat of CATEGORY_ORDER) {
            byCategory[cat] = {
                label: CATEGORY_LABELS[cat],
                total: 0,
                correct: 0,
                accuracy: 0
            };
        }

        let answered = 0;
        let correct = 0;
        const details = [];
        const wrongItems = [];

        for (let i = 0; i < list.length; i++) {
            const q = list[i] || {};
            let rawChosen = null;
            if (Array.isArray(answers)) {
                rawChosen = answers[i];
            } else if (answers && typeof answers === "object") {
                if (Object.prototype.hasOwnProperty.call(answers, i)) {
                    rawChosen = answers[i];
                } else if (q.id !== undefined && Object.prototype.hasOwnProperty.call(answers, q.id)) {
                    rawChosen = answers[q.id];
                }
            }

            const hasAnswer =
                rawChosen !== null &&
                rawChosen !== undefined &&
                rawChosen !== "" &&
                Number.isInteger(Number(rawChosen)) &&
                Number(rawChosen) >= 0 &&
                Number(rawChosen) <= 3;

            const chosenIndex = hasAnswer ? Number(rawChosen) : null;
            const isCorrect = hasAnswer && chosenIndex === Number(q.answerIndex);

            if (hasAnswer) answered++;
            if (isCorrect) correct++;

            const catKey = CATEGORY_LABELS[q.category] ? q.category : "vocab";
            byCategory[catKey].total += 1;
            if (isCorrect) byCategory[catKey].correct += 1;

            const detail = {
                index: i,
                id: q.id,
                band: q.band || "",
                category: catKey,
                question: String(q.question || ""),
                options: Array.isArray(q.options) ? q.options.slice() : [],
                answerIndex: Number(q.answerIndex),
                chosenIndex,
                isAnswered: hasAnswer,
                isCorrect,
                explanation: String(q.explanation || ""),
                relatedWord: String(q.relatedWord || "")
            };
            details.push(detail);
            if (!isCorrect) wrongItems.push(detail);
        }

        const total = list.length;
        const unanswered = Math.max(0, total - answered);
        const wrong = Math.max(0, total - correct);
        const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;

        for (const cat of CATEGORY_ORDER) {
            const bucket = byCategory[cat];
            bucket.accuracy = bucket.total > 0 ? Math.round((bucket.correct / bucket.total) * 100) : 0;
        }

        const xpEarned = estimatePart5Xp(correct, total);

        return {
            total,
            answered,
            unanswered,
            correct,
            wrong,
            accuracy,
            xpEarned,
            byCategory,
            details,
            wrongItems
        };
    }

    function shuffleArray(items) {
        const arr = items.slice();
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function selectPart5Questions(bank, options) {
        const list = Array.isArray(bank) ? bank : [];
        const opts = options || {};
        const band = opts.band || "all";
        const requestedCount = Math.max(1, Math.floor(Number(opts.count) || 10));

        const pool =
            band && band !== "all" && VALID_BANDS.includes(band)
                ? list.filter((q) => q && q.band === band)
                : list.slice();

        if (pool.length <= requestedCount) {
            return shuffleArray(pool);
        }

        // Stratified draw across the 4 categories so every mini-test covers all Part 5 skills
        const buckets = CATEGORY_ORDER.map((cat) =>
            shuffleArray(pool.filter((q) => q && q.category === cat))
        );
        const extra = shuffleArray(pool.filter((q) => !CATEGORY_ORDER.includes(q && q.category)));
        if (extra.length > 0) buckets.push(extra);

        const picked = [];
        const catOrder = shuffleArray(buckets.map((_, idx) => idx));
        let progress = true;
        while (picked.length < requestedCount && progress) {
            progress = false;
            for (const bIdx of catOrder) {
                if (picked.length >= requestedCount) break;
                if (buckets[bIdx].length > 0) {
                    picked.push(buckets[bIdx].pop());
                    progress = true;
                }
            }
        }
        return shuffleArray(picked);
    }

    // ===== Storage & Vocab helpers =====

    function loadHistory() {
        try {
            if (typeof localStorage === "undefined") return [];
            const raw = localStorage.getItem(HISTORY_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    function saveHistoryEntry(entry) {
        try {
            if (typeof localStorage === "undefined") return;
            const list = loadHistory();
            list.unshift(entry);
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY_ITEMS)));
        } catch {
            // Ignore storage quota or private mode failures
        }
    }

    function clearHistory() {
        try {
            if (typeof localStorage === "undefined") return;
            localStorage.removeItem(HISTORY_KEY);
        } catch {
            // Ignore storage errors
        }
    }

    function getCurrentAppBand() {
        try {
            const raw = typeof hooks.getCurrentBand === "function" ? hooks.getCurrentBand() : "";
            const band = String(raw || "").trim();
            if (VALID_BANDS.includes(band)) return band;
        } catch {
            // Ignore hook errors
        }
        return "all";
    }

    function buildVocabLookup() {
        const map = new Map();
        try {
            const vocab = typeof hooks.getAllVocab === "function" ? hooks.getAllVocab() : [];
            if (!Array.isArray(vocab)) return map;
            for (const item of vocab) {
                if (!item || !item.word) continue;
                const key = String(item.word).trim().toLowerCase();
                if (key && !map.has(key)) {
                    map.set(key, item);
                }
            }
        } catch {
            // Ignore hook errors
        }
        return map;
    }

    function notifyToast(message) {
        if (typeof hooks.onToast === "function") {
            try {
                hooks.onToast(message);
            } catch {
                // Ignore toast callback errors
            }
        }
    }

    // ===== Data loading =====

    function loadBank() {
        if (Array.isArray(bankCache) && bankCache.length > 0) {
            return Promise.resolve(bankCache);
        }
        if (bankLoadPromise) return bankLoadPromise;

        bankLoadPromise = fetch(DATA_URL, { cache: "no-cache" })
            .then((res) => {
                if (!res.ok) {
                    throw new Error("Không thể tải ngân hàng câu hỏi Part 5 (HTTP " + res.status + ")");
                }
                return res.json();
            })
            .then((data) => {
                if (!Array.isArray(data) || data.length === 0) {
                    throw new Error("Dữ liệu Part 5 không hợp lệ.");
                }
                bankCache = data;
                return bankCache;
            })
            .catch((err) => {
                bankLoadPromise = null;
                throw err;
            });

        return bankLoadPromise;
    }

    // ===== DOM utilities (strict textContent only) =====

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function clearEl(node) {
        while (node.firstChild) {
            node.removeChild(node.firstChild);
        }
    }

    function renderQuestionStem(container, questionText, fillWord, fillState) {
        clearEl(container);
        const raw = String(questionText || "");
        const parts = raw.split("-------");
        if (parts.length < 2) {
            container.textContent = raw;
            return;
        }
        for (let i = 0; i < parts.length; i++) {
            if (parts[i]) {
                container.appendChild(document.createTextNode(parts[i]));
            }
            if (i < parts.length - 1) {
                const blankClass =
                    "part5-blank" +
                    (fillState === "correct"
                        ? " is-correct"
                        : fillState === "wrong"
                        ? " is-wrong"
                        : fillWord
                        ? " is-filled"
                        : "");
                const blankEl = el("span", blankClass, fillWord || "_______");
                container.appendChild(blankEl);
            }
        }
    }

    function formatHistoryDate(ts) {
        try {
            const d = new Date(ts);
            if (Number.isNaN(d.getTime())) return "";
            const dd = String(d.getDate()).padStart(2, "0");
            const mm = String(d.getMonth() + 1).padStart(2, "0");
            const hh = String(d.getHours()).padStart(2, "0");
            const min = String(d.getMinutes()).padStart(2, "0");
            return dd + "/" + mm + " " + hh + ":" + min;
        } catch {
            return "";
        }
    }

    function getBandDisplayLabel(band) {
        if (!band || band === "all") return "Tất cả mốc (500–900)";
        return "Band " + band;
    }

    function getFeedbackRating(accuracy) {
        if (accuracy >= 90) return { title: "Xuất sắc!", sub: "Tốc độ và độ chính xác chuẩn mục tiêu 850+." };
        if (accuracy >= 75) return { title: "Rất tốt!", sub: "Nền tảng ngữ pháp & từ vựng Part 5 khá vững." };
        if (accuracy >= 55) return { title: "Khá ổn", sub: "Xem kỹ giải thích các câu sai để tăng tốc độ nhận diện bẫy." };
        return { title: "Cần ôn tập thêm", sub: "Lưu các từ vựng liên quan vào Sổ từ sai và thử chế độ Luyện tập nhé." };
    }

    // ===== Timer & Keyboard management =====

    function stopTimer() {
        if (state.timerId !== null) {
            clearInterval(state.timerId);
            state.timerId = null;
        }
    }

    function detachKeyboard() {
        if (state.keyHandler && typeof document !== "undefined") {
            document.removeEventListener("keydown", state.keyHandler);
            state.keyHandler = null;
        }
    }

    function isContainerVisible() {
        const c = hooks.containerEl;
        if (!c || typeof document === "undefined") return false;
        if (!document.body.contains(c)) return false;
        if (c.hidden) return false;
        if (typeof c.closest === "function" && c.closest("[hidden]")) return false;
        const style = typeof window !== "undefined" && window.getComputedStyle ? window.getComputedStyle(c) : null;
        if (style && (style.display === "none" || style.visibility === "hidden")) return false;
        return true;
    }

    function attachKeyboard() {
        detachKeyboard();
        if (typeof document === "undefined") return;

        state.keyHandler = function (e) {
            if (state.phase !== "active") return;
            if (!isContainerVisible()) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;

            const target = e.target;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }

            const key = String(e.key || "");
            const lower = key.toLowerCase();

            let optionIdx = -1;
            if (key === "1" || lower === "a") optionIdx = 0;
            else if (key === "2" || lower === "b") optionIdx = 1;
            else if (key === "3" || lower === "c") optionIdx = 2;
            else if (key === "4" || lower === "d") optionIdx = 3;

            if (optionIdx >= 0) {
                e.preventDefault();
                handleSelectOption(optionIdx);
                return;
            }

            if (key === "Enter") {
                e.preventDefault();
                if (state.currentIndex < state.questions.length - 1) {
                    state.currentIndex += 1;
                    state.pendingSubmitConfirm = false;
                    renderActiveTest();
                } else {
                    requestSubmit();
                }
                return;
            }

            if (key === "ArrowRight") {
                if (state.currentIndex < state.questions.length - 1) {
                    e.preventDefault();
                    state.currentIndex += 1;
                    state.pendingSubmitConfirm = false;
                    renderActiveTest();
                }
                return;
            }

            if (key === "ArrowLeft") {
                if (state.currentIndex > 0) {
                    e.preventDefault();
                    state.currentIndex -= 1;
                    state.pendingSubmitConfirm = false;
                    renderActiveTest();
                }
                return;
            }

            if (lower === "f") {
                e.preventDefault();
                toggleFlag(state.currentIndex);
            }
        };

        document.addEventListener("keydown", state.keyHandler);
    }

    function startTimer() {
        stopTimer();
        state.timerId = setInterval(() => {
            if (state.phase !== "active") {
                stopTimer();
                return;
            }
            state.remainingSeconds = Math.max(0, state.remainingSeconds - 1);
            updateTimerDom();
            if (state.remainingSeconds <= 0) {
                submitTest(true);
            }
        }, 1000);
    }

    function updateTimerDom() {
        if (!hooks.containerEl) return;
        const timerEl = hooks.containerEl.querySelector(".part5-timer-value");
        const timerWrap = hooks.containerEl.querySelector(".part5-timer");
        if (timerEl) {
            timerEl.textContent = formatTimer(state.remainingSeconds);
        }
        if (timerWrap) {
            timerWrap.classList.toggle("is-warning", state.remainingSeconds <= 60 && state.remainingSeconds > 20);
            timerWrap.classList.toggle("is-danger", state.remainingSeconds <= 20);
        }
    }

    // ===== Actions =====

    function saveRelatedWordToWrongBook(wordObj, btnEl) {
        if (!wordObj || wordObj.id === undefined || wordObj.id === null) return;
        const key = String(wordObj.word || "").trim().toLowerCase();
        if (state.savedWrongWords.has(key)) return;

        if (typeof hooks.onAddWrongWord === "function") {
            try {
                hooks.onAddWrongWord(wordObj.id);
            } catch {
                return;
            }
        }
        state.savedWrongWords.add(key);
        if (btnEl) {
            btnEl.textContent = "✓ Đã lưu \"" + wordObj.word + "\" vào Sổ từ sai";
            btnEl.disabled = true;
            btnEl.classList.add("is-saved");
        }
        notifyToast("Đã lưu \"" + wordObj.word + "\" vào Sổ từ sai");
    }

    function handleSelectOption(optionIndex) {
        if (state.phase !== "active") return;
        const idx = state.currentIndex;
        const q = state.questions[idx];
        if (!q || optionIndex < 0 || optionIndex > 3) return;

        // In practice mode, lock once answered so user sees immediate feedback cleanly
        if (state.config.mode === "practice" && state.answers[idx] !== null) {
            return;
        }

        state.answers[idx] = optionIndex;
        state.pendingSubmitConfirm = false;
        renderActiveTest();
    }

    function toggleFlag(index) {
        if (state.phase !== "active") return;
        if (index < 0 || index >= state.flagged.length) return;
        state.flagged[index] = !state.flagged[index];
        renderActiveTest();
    }

    function requestSubmit() {
        if (state.phase !== "active") return;
        const unanswered = state.answers.filter((a) => a === null).length;
        if (unanswered > 0 && !state.pendingSubmitConfirm) {
            state.pendingSubmitConfirm = true;
            renderActiveTest();
            return;
        }
        submitTest(false);
    }

    function submitTest(isTimeout) {
        if (state.phase !== "active") return;
        stopTimer();
        detachKeyboard();

        const totalAllowed = state.config.seconds;
        const elapsed = isTimeout
            ? totalAllowed
            : Math.min(totalAllowed, Math.max(1, Math.round((Date.now() - state.startedAt) / 1000)));

        state.elapsedSeconds = elapsed;
        state.timedOut = Boolean(isTimeout);
        state.pendingSubmitConfirm = false;

        const result = scorePart5Submission(state.questions, state.answers);
        state.lastResult = result;
        state.reviewFilter = result.wrongItems.length > 0 ? "wrong" : "all";
        state.phase = "result";

        saveHistoryEntry({
            ts: Date.now(),
            mode: state.config.mode,
            band: state.resolvedBand,
            total: result.total,
            correct: result.correct,
            accuracy: result.accuracy,
            elapsedSeconds: elapsed,
            xpEarned: result.xpEarned,
            timedOut: state.timedOut
        });

        if (result.xpEarned > 0 && typeof hooks.onAddXp === "function") {
            try {
                hooks.onAddXp(result.xpEarned);
            } catch {
                // Ignore callback error
            }
        }

        if (result.answered > 0 && typeof hooks.onRecordDaily === "function") {
            try {
                hooks.onRecordDaily();
            } catch {
                // Ignore callback error
            }
        }

        if (result.accuracy >= 80 && typeof hooks.onLaunchConfetti === "function") {
            try {
                hooks.onLaunchConfetti(60);
            } catch {
                // Ignore callback error
            }
        }

        if (isTimeout) {
            notifyToast("Hết giờ! Hệ thống đã tự động nộp bài Part 5.");
        }

        renderResultScreen();
    }

    function startTestSession() {
        if (!Array.isArray(bankCache) || bankCache.length === 0) {
            renderLoadingAndOpen(true);
            return;
        }

        const currentBand = getCurrentAppBand();
        const resolvedBand =
            state.config.bandScope === "current"
                ? currentBand
                : state.config.bandScope === "all"
                ? "all"
                : VALID_BANDS.includes(state.config.bandScope)
                ? state.config.bandScope
                : "all";

        const preset =
            PRESETS.find((p) => p.count === state.config.count) || PRESETS[0];

        const selected = selectPart5Questions(bankCache, {
            band: resolvedBand,
            count: preset.count
        });

        if (selected.length === 0) {
            notifyToast("Không tìm thấy câu hỏi Part 5 phù hợp.");
            return;
        }

        state.resolvedBand = resolvedBand;
        state.questions = selected;
        state.answers = new Array(selected.length).fill(null);
        state.flagged = new Array(selected.length).fill(false);
        state.currentIndex = 0;
        state.config.seconds = preset.seconds;
        state.remainingSeconds = preset.seconds;
        state.startedAt = Date.now();
        state.elapsedSeconds = 0;
        state.timedOut = false;
        state.pendingSubmitConfirm = false;
        state.lastResult = null;
        state.savedWrongWords = new Set();
        state.phase = "active";

        renderActiveTest();
        startTimer();
        attachKeyboard();
    }

    // ===== Renderers =====

    function renderLoadingAndOpen(autoStartAfterLoad) {
        const container = hooks.containerEl;
        if (!container) return;

        clearEl(container);
        const loading = el("div", "part5-loading");
        loading.appendChild(el("div", "part5-loading-spinner"));
        loading.appendChild(el("p", "part5-loading-text", "Đang tải ngân hàng 120 câu TOEIC Part 5..."));
        container.appendChild(loading);

        loadBank()
            .then(() => {
                if (!hooks.containerEl) return;
                if (autoStartAfterLoad) {
                    startTestSession();
                } else if (state.phase === "setup") {
                    renderSetupScreen();
                }
            })
            .catch((err) => {
                if (!hooks.containerEl) return;
                clearEl(container);
                const errBox = el("div", "part5-error");
                errBox.appendChild(el("p", "part5-error-title", "Không thể tải dữ liệu Mini-Test Part 5"));
                errBox.appendChild(el("p", "part5-error-desc", (err && err.message) || "Vui lòng kiểm tra kết nối và thử lại."));
                const retryBtn = el("button", "part5-btn part5-btn-primary", "Thử tải lại");
                retryBtn.type = "button";
                retryBtn.addEventListener("click", () => renderLoadingAndOpen(autoStartAfterLoad));
                errBox.appendChild(retryBtn);
                container.appendChild(errBox);
            });
    }

    function renderSetupScreen() {
        const container = hooks.containerEl;
        if (!container) return;

        clearEl(container);
        const currentBand = getCurrentAppBand();

        const wrap = el("div", "part5-shell part5-setup");

        // Header intro
        const hero = el("div", "part5-setup-hero");
        hero.appendChild(el("span", "part5-kicker", "ETS-STYLE MINI-TEST"));
        hero.appendChild(el("h3", "part5-setup-title", "TOEIC Part 5 · Hoàn thành câu"));
        hero.appendChild(
            el(
                "p",
                "part5-setup-desc",
                "Luyện tốc độ chuẩn ~24 giây/câu với 4 dạng bẫy kinh điển: Từ loại, Từ vựng, Giới từ/Liên từ và Thì/Dạng động từ."
            )
        );
        wrap.appendChild(hero);

        // 1. Question count / time presets
        const presetSection = el("div", "part5-setup-group");
        presetSection.appendChild(el("div", "part5-setup-label", "1. Số câu & Thời gian"));
        const presetGrid = el("div", "part5-option-grid part5-preset-grid");
        for (const preset of PRESETS) {
            const btn = el(
                "button",
                "part5-choice-card" + (state.config.count === preset.count ? " is-active" : "")
            );
            btn.type = "button";
            btn.setAttribute("aria-pressed", state.config.count === preset.count ? "true" : "false");
            btn.appendChild(el("strong", "part5-choice-title", preset.label));
            btn.appendChild(el("span", "part5-choice-sub", preset.sub));
            btn.addEventListener("click", () => {
                state.config.count = preset.count;
                state.config.seconds = preset.seconds;
                renderSetupScreen();
            });
            presetGrid.appendChild(btn);
        }
        presetSection.appendChild(presetGrid);
        wrap.appendChild(presetSection);

        // 2. Band selector
        const bandSection = el("div", "part5-setup-group");
        bandSection.appendChild(el("div", "part5-setup-label", "2. Mức độ (Band)"));
        const bandGrid = el("div", "part5-option-grid part5-band-grid");

        const bandChoices = [];
        if (currentBand !== "all") {
            bandChoices.push({
                id: "current",
                title: "Mốc hiện tại (" + currentBand + ")",
                sub: "30 câu sát mục tiêu hiện tại"
            });
        }
        bandChoices.push({
            id: "all",
            title: "Trộn tất cả mốc",
            sub: "Ngẫu nhiên 120 câu từ 500–900"
        });

        // If currentBand is "all" and bandScope was "current", normalize to "all"
        if (currentBand === "all" && state.config.bandScope === "current") {
            state.config.bandScope = "all";
        }

        for (const choice of bandChoices) {
            const isSelected = state.config.bandScope === choice.id;
            const btn = el("button", "part5-choice-card" + (isSelected ? " is-active" : ""));
            btn.type = "button";
            btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
            btn.appendChild(el("strong", "part5-choice-title", choice.title));
            btn.appendChild(el("span", "part5-choice-sub", choice.sub));
            btn.addEventListener("click", () => {
                state.config.bandScope = choice.id;
                renderSetupScreen();
            });
            bandGrid.appendChild(btn);
        }
        bandSection.appendChild(bandGrid);

        // Direct band quick chips
        const bandChips = el("div", "part5-band-chips");
        for (const b of VALID_BANDS) {
            const active =
                state.config.bandScope === b ||
                (state.config.bandScope === "current" && currentBand === b);
            const chip = el("button", "part5-chip" + (active ? " is-active" : ""), "Band " + b);
            chip.type = "button";
            chip.addEventListener("click", () => {
                state.config.bandScope = b === currentBand ? "current" : b;
                renderSetupScreen();
            });
            bandChips.appendChild(chip);
        }
        bandSection.appendChild(bandChips);
        wrap.appendChild(bandSection);

        // 3. Mode selector
        const modeSection = el("div", "part5-setup-group");
        modeSection.appendChild(el("div", "part5-setup-label", "3. Chế độ làm bài"));
        const modeGrid = el("div", "part5-option-grid part5-mode-grid");
        for (const mode of MODES) {
            const isSelected = state.config.mode === mode.id;
            const btn = el("button", "part5-choice-card" + (isSelected ? " is-active" : ""));
            btn.type = "button";
            btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
            btn.appendChild(el("strong", "part5-choice-title", mode.label));
            btn.appendChild(el("span", "part5-choice-sub", mode.desc));
            btn.addEventListener("click", () => {
                state.config.mode = mode.id;
                renderSetupScreen();
            });
            modeGrid.appendChild(btn);
        }
        modeSection.appendChild(modeGrid);
        wrap.appendChild(modeSection);

        // Start CTA
        const ctaWrap = el("div", "part5-setup-cta");
        const startBtn = el("button", "part5-btn part5-btn-primary part5-start-btn", "Bắt đầu làm bài");
        startBtn.type = "button";
        startBtn.addEventListener("click", () => startTestSession());
        ctaWrap.appendChild(startBtn);
        wrap.appendChild(ctaWrap);

        // Recent History
        const history = loadHistory();
        const historySection = el("div", "part5-history");
        const historyHead = el("div", "part5-history-head");
        historyHead.appendChild(el("h4", "part5-history-title", "Lịch sử làm đề gần đây (" + history.length + ")"));
        if (history.length > 0) {
            const clearBtn = el("button", "part5-link-btn", "Xóa lịch sử");
            clearBtn.type = "button";
            clearBtn.addEventListener("click", () => {
                clearHistory();
                renderSetupScreen();
                notifyToast("Đã xóa lịch sử Part 5");
            });
            historyHead.appendChild(clearBtn);
        }
        historySection.appendChild(historyHead);

        if (history.length === 0) {
            historySection.appendChild(
                el("p", "part5-history-empty", "Chưa có bài làm Part 5 nào. Hãy chọn cấu hình phía trên để bắt đầu!")
            );
        } else {
            const listEl = el("div", "part5-history-list");
            const recent = history.slice(0, 8);
            for (const item of recent) {
                const row = el("div", "part5-history-item");
                const left = el("div", "part5-history-left");
                const badges = el("div", "part5-history-badges");
                badges.appendChild(
                    el(
                        "span",
                        "part5-badge " + (item.mode === "exam" ? "part5-badge-exam" : "part5-badge-practice"),
                        item.mode === "exam" ? "Thi thử" : "Luyện tập"
                    )
                );
                badges.appendChild(el("span", "part5-badge part5-badge-band", getBandDisplayLabel(item.band)));
                left.appendChild(badges);

                const meta = el(
                    "div",
                    "part5-history-meta",
                    formatHistoryDate(item.ts) + " · Thời gian: " + formatTimer(item.elapsedSeconds)
                );
                left.appendChild(meta);

                const right = el("div", "part5-history-right");
                const scoreClass =
                    item.accuracy >= 80
                        ? "part5-history-score is-good"
                        : item.accuracy >= 50
                        ? "part5-history-score is-mid"
                        : "part5-history-score is-low";
                right.appendChild(
                    el("strong", scoreClass, item.correct + "/" + item.total + " (" + item.accuracy + "%)")
                );
                if (item.xpEarned > 0) {
                    right.appendChild(el("span", "part5-history-xp", "+" + item.xpEarned + " XP"));
                }

                row.appendChild(left);
                row.appendChild(right);
                listEl.appendChild(row);
            }
            historySection.appendChild(listEl);
        }
        wrap.appendChild(historySection);

        container.appendChild(wrap);
    }

    function renderActiveTest() {
        const container = hooks.containerEl;
        if (!container) return;

        clearEl(container);
        const total = state.questions.length;
        const idx = state.currentIndex;
        const q = state.questions[idx];
        const chosen = state.answers[idx];
        const isPractice = state.config.mode === "practice";
        const isAnswered = chosen !== null;
        const showImmediateFeedback = isPractice && isAnswered;
        const answeredCount = state.answers.filter((a) => a !== null).length;

        const wrap = el("div", "part5-shell part5-active");

        // Top bar
        const header = el("div", "part5-header");
        const headerLeft = el("div", "part5-header-left");
        headerLeft.appendChild(
            el(
                "span",
                "part5-badge " + (isPractice ? "part5-badge-practice" : "part5-badge-exam"),
                isPractice ? "Luyện tập" : "Thi thử"
            )
        );
        headerLeft.appendChild(el("span", "part5-progress-text", "Câu " + (idx + 1) + "/" + total + " · Đã làm " + answeredCount + "/" + total));

        const headerRight = el("div", "part5-header-right");
        const timerWrap = el(
            "div",
            "part5-timer" +
                (state.remainingSeconds <= 20
                    ? " is-danger"
                    : state.remainingSeconds <= 60
                    ? " is-warning"
                    : "")
        );
        timerWrap.setAttribute("aria-live", "off");
        timerWrap.appendChild(el("span", "part5-timer-icon", "⏱"));
        timerWrap.appendChild(el("span", "part5-timer-value", formatTimer(state.remainingSeconds)));
        headerRight.appendChild(timerWrap);

        const submitBtn = el("button", "part5-btn part5-btn-primary part5-submit-btn", "Nộp bài");
        submitBtn.type = "button";
        submitBtn.addEventListener("click", () => requestSubmit());
        headerRight.appendChild(submitBtn);

        const exitBtn = el("button", "part5-btn part5-btn-ghost part5-exit-btn", "Thoát");
        exitBtn.type = "button";
        exitBtn.addEventListener("click", () => open());
        headerRight.appendChild(exitBtn);

        header.appendChild(headerLeft);
        header.appendChild(headerRight);
        wrap.appendChild(header);

        // Inline confirmation bar when unanswered questions remain
        if (state.pendingSubmitConfirm) {
            const remaining = total - answeredCount;
            const confirmBar = el("div", "part5-confirm-bar");
            confirmBar.setAttribute("role", "alert");
            confirmBar.appendChild(
                el(
                    "span",
                    "part5-confirm-text",
                    "Bạn còn " + remaining + " câu chưa trả lời. Bạn vẫn muốn nộp bài ngay?"
                )
            );
            const confirmActions = el("div", "part5-confirm-actions");
            const confirmYes = el("button", "part5-btn part5-btn-primary part5-btn-sm", "Nộp ngay");
            confirmYes.type = "button";
            confirmYes.addEventListener("click", () => submitTest(false));
            const confirmNo = el("button", "part5-btn part5-btn-ghost part5-btn-sm", "Làm tiếp");
            confirmNo.type = "button";
            confirmNo.addEventListener("click", () => {
                state.pendingSubmitConfirm = false;
                renderActiveTest();
            });
            confirmActions.appendChild(confirmYes);
            confirmActions.appendChild(confirmNo);
            confirmBar.appendChild(confirmActions);
            wrap.appendChild(confirmBar);
        }

        // Question navigator pills
        const nav = el("div", "part5-nav");
        nav.setAttribute("role", "navigation");
        nav.setAttribute("aria-label", "Danh sách câu hỏi Part 5");
        for (let i = 0; i < total; i++) {
            const pillClasses = ["part5-nav-pill"];
            if (i === idx) pillClasses.push("is-current");
            if (state.answers[i] !== null) {
                pillClasses.push("is-answered");
                if (isPractice) {
                    pillClasses.push(
                        state.answers[i] === state.questions[i].answerIndex ? "is-correct" : "is-wrong"
                    );
                }
            }
            if (state.flagged[i]) pillClasses.push("is-flagged");

            const pill = el("button", pillClasses.join(" "), String(i + 1));
            pill.type = "button";
            pill.setAttribute(
                "aria-label",
                "Câu " +
                    (i + 1) +
                    (state.answers[i] !== null ? ", đã trả lời" : ", chưa trả lời") +
                    (state.flagged[i] ? ", đã đánh dấu" : "")
            );
            pill.addEventListener("click", () => {
                state.currentIndex = i;
                state.pendingSubmitConfirm = false;
                renderActiveTest();
            });
            nav.appendChild(pill);
        }
        wrap.appendChild(nav);

        // Question Card
        const card = el("div", "part5-card");

        const cardMeta = el("div", "part5-card-meta");
        const metaTags = el("div", "part5-card-tags");
        metaTags.appendChild(el("span", "part5-q-num", "Câu " + (idx + 1)));
        metaTags.appendChild(
            el("span", "part5-badge part5-badge-cat", CATEGORY_LABELS[q.category] || q.category)
        );
        metaTags.appendChild(el("span", "part5-badge part5-badge-band", "Band " + q.band));
        cardMeta.appendChild(metaTags);

        const flagBtn = el(
            "button",
            "part5-flag-btn" + (state.flagged[idx] ? " is-flagged" : ""),
            state.flagged[idx] ? "⚑ Đã đánh dấu" : "⚐ Đánh dấu"
        );
        flagBtn.type = "button";
        flagBtn.setAttribute("aria-pressed", state.flagged[idx] ? "true" : "false");
        flagBtn.addEventListener("click", () => toggleFlag(idx));
        cardMeta.appendChild(flagBtn);
        card.appendChild(cardMeta);

        // Stem
        const questionEl = el("p", "part5-question");
        let fillWord = "";
        let fillState = "";
        if (showImmediateFeedback) {
            fillWord = q.options[q.answerIndex] || "";
            fillState = chosen === q.answerIndex ? "correct" : "wrong";
        } else if (isAnswered) {
            fillWord = q.options[chosen] || "";
        }
        renderQuestionStem(questionEl, q.question, fillWord, fillState);
        card.appendChild(questionEl);

        // Options A/B/C/D
        const optionsBox = el("div", "part5-options");
        optionsBox.setAttribute("role", "radiogroup");
        optionsBox.setAttribute("aria-label", "Các phương án trả lời");

        for (let optIdx = 0; optIdx < q.options.length; optIdx++) {
            const optClasses = ["part5-option"];
            if (showImmediateFeedback) {
                if (optIdx === q.answerIndex) optClasses.push("is-correct");
                else if (optIdx === chosen) optClasses.push("is-wrong");
            } else if (optIdx === chosen) {
                optClasses.push("is-selected");
            }

            const optBtn = el("button", optClasses.join(" "));
            optBtn.type = "button";
            optBtn.setAttribute("role", "radio");
            optBtn.setAttribute("aria-checked", optIdx === chosen ? "true" : "false");
            if (showImmediateFeedback) {
                optBtn.disabled = true;
            }
            optBtn.appendChild(el("span", "part5-option-key", OPTION_LETTERS[optIdx]));
            optBtn.appendChild(el("span", "part5-option-text", q.options[optIdx]));
            optBtn.addEventListener("click", () => handleSelectOption(optIdx));
            optionsBox.appendChild(optBtn);
        }
        card.appendChild(optionsBox);

        // Instant Vietnamese explanation in Practice mode
        if (showImmediateFeedback) {
            const isCorrect = chosen === q.answerIndex;
            const expBox = el("div", "part5-explanation " + (isCorrect ? "is-correct" : "is-wrong"));
            const expHead = el("div", "part5-explanation-head");
            expHead.appendChild(
                el(
                    "strong",
                    "part5-explanation-status",
                    isCorrect
                        ? "✓ Chính xác! Đáp án " + OPTION_LETTERS[q.answerIndex] + " (" + q.options[q.answerIndex] + ")"
                        : "✕ Chưa đúng. Đáp án đúng là " + OPTION_LETTERS[q.answerIndex] + " (" + q.options[q.answerIndex] + ")"
                )
            );
            expBox.appendChild(expHead);
            expBox.appendChild(el("p", "part5-explanation-text", q.explanation));

            if (!isCorrect && q.relatedWord) {
                const vocabMap = buildVocabLookup();
                const matched = vocabMap.get(String(q.relatedWord).trim().toLowerCase());
                if (matched) {
                    const alreadySaved = state.savedWrongWords.has(matched.word.trim().toLowerCase());
                    const saveBtn = el(
                        "button",
                        "part5-btn part5-btn-outline part5-save-wrong-btn" + (alreadySaved ? " is-saved" : ""),
                        alreadySaved
                            ? "✓ Đã lưu \"" + matched.word + "\" vào Sổ từ sai"
                            : "+ Lưu \"" + matched.word + "\" vào Sổ từ sai"
                    );
                    saveBtn.type = "button";
                    saveBtn.disabled = alreadySaved;
                    saveBtn.addEventListener("click", () => saveRelatedWordToWrongBook(matched, saveBtn));
                    expBox.appendChild(saveBtn);
                }
            }

            card.appendChild(expBox);
        }

        // Keyboard hint
        card.appendChild(
            el(
                "div",
                "part5-shortcut-hint",
                "Phím tắt: 1–4 hoặc A–D chọn đáp án · Enter câu tiếp · ←/→ chuyển câu · F đánh dấu"
            )
        );

        // Footer navigation
        const footer = el("div", "part5-footer");
        const prevBtn = el("button", "part5-btn part5-btn-ghost part5-prev-btn", "← Câu trước");
        prevBtn.type = "button";
        prevBtn.disabled = idx === 0;
        prevBtn.addEventListener("click", () => {
            if (state.currentIndex > 0) {
                state.currentIndex -= 1;
                state.pendingSubmitConfirm = false;
                renderActiveTest();
            }
        });

        const isLast = idx === total - 1;
        const nextBtn = el(
            "button",
            "part5-btn part5-btn-primary part5-next-btn",
            isLast ? "Nộp bài ✓" : "Câu tiếp theo →"
        );
        nextBtn.type = "button";
        nextBtn.addEventListener("click", () => {
            if (!isLast) {
                state.currentIndex += 1;
                state.pendingSubmitConfirm = false;
                renderActiveTest();
            } else {
                requestSubmit();
            }
        });

        footer.appendChild(prevBtn);
        footer.appendChild(nextBtn);
        card.appendChild(footer);

        wrap.appendChild(card);
        container.appendChild(wrap);
    }

    function renderResultScreen() {
        const container = hooks.containerEl;
        const res = state.lastResult;
        if (!container || !res) return;

        clearEl(container);
        const vocabMap = buildVocabLookup();
        const rating = getFeedbackRating(res.accuracy);

        const wrap = el("div", "part5-shell part5-result");

        // Hero Summary
        const hero = el("div", "part5-result-hero");
        if (state.timedOut) {
            hero.appendChild(el("div", "part5-timeout-banner", "⏱ Hết giờ — Hệ thống đã tự động nộp bài"));
        }
        const scoreRing = el(
            "div",
            "part5-score-badge " + (res.accuracy >= 80 ? "is-good" : res.accuracy >= 50 ? "is-mid" : "is-low")
        );
        scoreRing.appendChild(el("div", "part5-score-main", res.correct + "/" + res.total));
        scoreRing.appendChild(el("div", "part5-score-pct", res.accuracy + "%"));
        hero.appendChild(scoreRing);

        const heroInfo = el("div", "part5-result-info");
        heroInfo.appendChild(el("h3", "part5-result-title", rating.title));
        heroInfo.appendChild(el("p", "part5-result-sub", rating.sub));

        const statRow = el("div", "part5-result-stats");
        statRow.appendChild(el("span", "part5-stat-pill", "⏱ Thời gian: " + formatTimer(state.elapsedSeconds)));
        statRow.appendChild(el("span", "part5-stat-pill", "🎯 " + getBandDisplayLabel(state.resolvedBand)));
        if (res.unanswered > 0) {
            statRow.appendChild(el("span", "part5-stat-pill", "○ Bỏ trống: " + res.unanswered));
        }
        if (res.xpEarned > 0) {
            statRow.appendChild(el("span", "part5-stat-pill is-xp", "⚡ +" + res.xpEarned + " XP"));
        }
        heroInfo.appendChild(statRow);
        hero.appendChild(heroInfo);
        wrap.appendChild(hero);

        // 4-Category Breakdown
        const breakdown = el("div", "part5-breakdown");
        breakdown.appendChild(el("h4", "part5-section-title", "Phân tích 4 nhóm kỹ năng Part 5"));
        const catGrid = el("div", "part5-breakdown-grid");
        for (const catKey of CATEGORY_ORDER) {
            const stat = res.byCategory[catKey];
            const item = el("div", "part5-cat-card");
            const top = el("div", "part5-cat-top");
            top.appendChild(el("span", "part5-cat-name", stat.label));
            top.appendChild(
                el(
                    "span",
                    "part5-cat-val",
                    stat.total > 0 ? stat.correct + "/" + stat.total + " (" + stat.accuracy + "%)" : "0 câu"
                )
            );
            item.appendChild(top);

            const bar = el("div", "part5-cat-bar");
            const fill = el(
                "div",
                "part5-cat-fill " + (stat.accuracy >= 80 ? "is-good" : stat.accuracy >= 50 ? "is-mid" : "is-low")
            );
            fill.style.width = (stat.total > 0 ? stat.accuracy : 0) + "%";
            bar.appendChild(fill);
            item.appendChild(bar);
            catGrid.appendChild(item);
        }
        breakdown.appendChild(catGrid);
        wrap.appendChild(breakdown);

        // Action buttons
        const actions = el("div", "part5-result-actions");
        const retryBtn = el("button", "part5-btn part5-btn-primary", "Làm đề mới tương tự");
        retryBtn.type = "button";
        retryBtn.addEventListener("click", () => startTestSession());
        const setupBtn = el("button", "part5-btn part5-btn-ghost", "Đổi cấu hình");
        setupBtn.type = "button";
        setupBtn.addEventListener("click", () => open());
        actions.appendChild(retryBtn);
        actions.appendChild(setupBtn);
        wrap.appendChild(actions);

        // Review section
        const review = el("div", "part5-review");
        const reviewHead = el("div", "part5-review-head");
        reviewHead.appendChild(el("h4", "part5-section-title", "Xem lại chi tiết đáp án & giải thích"));

        const tabs = el("div", "part5-review-tabs");
        const wrongTab = el(
            "button",
            "part5-chip" + (state.reviewFilter === "wrong" ? " is-active" : ""),
            "Câu sai / bỏ trống (" + res.wrongItems.length + ")"
        );
        wrongTab.type = "button";
        wrongTab.addEventListener("click", () => {
            state.reviewFilter = "wrong";
            renderResultScreen();
        });

        const allTab = el(
            "button",
            "part5-chip" + (state.reviewFilter === "all" ? " is-active" : ""),
            "Tất cả (" + res.details.length + ")"
        );
        allTab.type = "button";
        allTab.addEventListener("click", () => {
            state.reviewFilter = "all";
            renderResultScreen();
        });

        tabs.appendChild(wrongTab);
        tabs.appendChild(allTab);
        reviewHead.appendChild(tabs);
        review.appendChild(reviewHead);

        const listToShow = state.reviewFilter === "wrong" ? res.wrongItems : res.details;

        if (listToShow.length === 0) {
            review.appendChild(
                el("div", "part5-review-empty", "Tuyệt vời! Bạn không làm sai câu nào trong bài thi này.")
            );
        } else {
            const listWrap = el("div", "part5-review-list");
            for (const item of listToShow) {
                const row = el(
                    "div",
                    "part5-review-item " + (item.isCorrect ? "is-correct" : "is-wrong")
                );

                const rowTop = el("div", "part5-review-top");
                const tags = el("div", "part5-card-tags");
                tags.appendChild(el("span", "part5-q-num", "Câu " + (item.index + 1)));
                tags.appendChild(
                    el("span", "part5-badge part5-badge-cat", CATEGORY_LABELS[item.category] || item.category)
                );
                tags.appendChild(el("span", "part5-badge part5-badge-band", "Band " + item.band));
                rowTop.appendChild(tags);

                rowTop.appendChild(
                    el(
                        "span",
                        "part5-review-status " + (item.isCorrect ? "is-correct" : "is-wrong"),
                        item.isCorrect ? "✓ Đúng" : item.isAnswered ? "✕ Sai" : "○ Chưa chọn"
                    )
                );
                row.appendChild(rowTop);

                const stem = el("p", "part5-review-question");
                renderQuestionStem(
                    stem,
                    item.question,
                    item.options[item.answerIndex] || "",
                    item.isCorrect ? "correct" : "wrong"
                );
                row.appendChild(stem);

                const ansMeta = el("div", "part5-review-answers");
                if (!item.isCorrect) {
                    const userText = item.isAnswered
                        ? OPTION_LETTERS[item.chosenIndex] + ". " + (item.options[item.chosenIndex] || "")
                        : "Chưa chọn";
                    ansMeta.appendChild(el("span", "part5-ans-wrong", "Bạn chọn: " + userText));
                }
                ansMeta.appendChild(
                    el(
                        "span",
                        "part5-ans-correct",
                        "Đáp án đúng: " + OPTION_LETTERS[item.answerIndex] + ". " + (item.options[item.answerIndex] || "")
                    )
                );
                row.appendChild(ansMeta);

                row.appendChild(el("p", "part5-review-explanation", item.explanation));

                if (item.relatedWord) {
                    const matched = vocabMap.get(String(item.relatedWord).trim().toLowerCase());
                    if (matched) {
                        const alreadySaved = state.savedWrongWords.has(matched.word.trim().toLowerCase());
                        const saveBtn = el(
                            "button",
                            "part5-btn part5-btn-outline part5-save-wrong-btn" + (alreadySaved ? " is-saved" : ""),
                            alreadySaved
                                ? "✓ Đã lưu \"" + matched.word + "\" vào Sổ từ sai"
                                : "+ Lưu vào Sổ từ sai (" + matched.word + ")"
                        );
                        saveBtn.type = "button";
                        saveBtn.disabled = alreadySaved;
                        saveBtn.addEventListener("click", () => saveRelatedWordToWrongBook(matched, saveBtn));
                        row.appendChild(saveBtn);
                    }
                }

                listWrap.appendChild(row);
            }
            review.appendChild(listWrap);
        }

        wrap.appendChild(review);
        container.appendChild(wrap);
    }

    // ===== Public API =====

    function init(userHooks) {
        if (userHooks && typeof userHooks === "object") {
            hooks = Object.assign({}, hooks, userHooks);
        }
    }

    function stop() {
        stopTimer();
        detachKeyboard();
        state.pendingSubmitConfirm = false;
    }

    function open() {
        stop();
        if (!hooks.containerEl) return;

        state.phase = "setup";
        if (Array.isArray(bankCache) && bankCache.length > 0) {
            renderSetupScreen();
        } else {
            renderLoadingAndOpen(false);
        }
    }

    return {
        init,
        open,
        stop,
        scorePart5Submission,
        selectPart5Questions,
        formatTimer,
        estimatePart5Xp,
        HISTORY_KEY,
        CATEGORY_LABELS,
        PRESETS,
        MAX_HISTORY_ITEMS
    };
});
