(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === "object") {
        root.ToeicMicShadowing = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
    "use strict";

    const SILENCE_TIMEOUT_MS = 8000;
    const XP_REWARD_THRESHOLD = 85;
    const XP_REWARD_AMOUNT = 5;
    const XP_STORAGE_KEY = "toeic_mic_xp_day_v1";

    const CONTRACTIONS = Object.freeze({
        "ain't": "is not",
        "aren't": "are not",
        "can't": "cannot",
        "couldn't": "could not",
        "didn't": "did not",
        "doesn't": "does not",
        "don't": "do not",
        "hadn't": "had not",
        "hasn't": "has not",
        "haven't": "have not",
        "he'd": "he would",
        "he'll": "he will",
        "he's": "he is",
        "here's": "here is",
        "how's": "how is",
        "i'd": "i would",
        "i'll": "i will",
        "i'm": "i am",
        "i've": "i have",
        "isn't": "is not",
        "it'd": "it would",
        "it'll": "it will",
        "it's": "it is",
        "let's": "let us",
        "mightn't": "might not",
        "mustn't": "must not",
        "needn't": "need not",
        "shan't": "shall not",
        "she'd": "she would",
        "she'll": "she will",
        "she's": "she is",
        "shouldn't": "should not",
        "that'll": "that will",
        "that's": "that is",
        "there's": "there is",
        "they'd": "they would",
        "they'll": "they will",
        "they're": "they are",
        "they've": "they have",
        "wasn't": "was not",
        "we'd": "we would",
        "we'll": "we will",
        "we're": "we are",
        "we've": "we have",
        "weren't": "were not",
        "what's": "what is",
        "where's": "where is",
        "who's": "who is",
        "won't": "will not",
        "wouldn't": "would not",
        "you'd": "you would",
        "you'll": "you will",
        "you're": "you are",
        "you've": "you have"
    });

    const ONES = [
        "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
        "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
        "seventeen", "eighteen", "nineteen"
    ];
    const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

    const CONTRACTION_PATTERN = new RegExp(
        "\\b(" + Object.keys(CONTRACTIONS).map(escapeRegExp).join("|") + ")\\b",
        "g"
    );

    let hooks = {
        getAccent: () => "us",
        onStopTts: null,
        onAddXp: null,
        onSparkle: null,
        onToast: null
    };

    let currentState = "idle"; // "idle" | "listening" | "result" | "error"
    let activeRecognition = null;
    let activeButtonEl = null;
    let activeResultEl = null;
    let activeExpectedText = "";
    let activeWordId = null;
    let silenceTimer = null;
    let lastInterimCandidates = [];
    let sessionToken = 0;
    let visibilityBound = false;
    const awardedWordKeys = new Set();

    function escapeRegExp(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function numberToWords(num) {
        const n = Number(num);
        if (!Number.isInteger(n) || n < 0 || n > 9999) {
            return String(num);
        }
        if (n < 20) return ONES[n];
        if (n < 100) {
            const t = Math.floor(n / 10);
            const r = n % 10;
            return r ? `${TENS[t]} ${ONES[r]}` : TENS[t];
        }
        if (n < 1000) {
            const h = Math.floor(n / 100);
            const r = n % 100;
            return r ? `${ONES[h]} hundred ${numberToWords(r)}` : `${ONES[h]} hundred`;
        }
        const th = Math.floor(n / 1000);
        const r = n % 1000;
        return r ? `${ONES[th]} thousand ${numberToWords(r)}` : `${ONES[th]} thousand`;
    }

    /**
     * Normalize English speech text for fair pronunciation comparison:
     * lowercases, expands common contractions, normalizes small numbers,
     * strips punctuation, and collapses whitespace.
     */
    function normalizeSpeechText(text) {
        if (text == null) return "";
        let normalized = String(text)
            .toLowerCase()
            .replace(/[\u2018\u2019\u02BC`]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/[\u2013\u2014\-/]+/g, " ");

        normalized = normalized.replace(CONTRACTION_PATTERN, (match) => CONTRACTIONS[match] || match);
        normalized = normalized.replace(/\bcan not\b/g, "cannot");

        // Normalize standalone numbers 0..9999 (e.g. "30" -> "thirty")
        normalized = normalized.replace(/\b\d{1,4}\b/g, (digits) => numberToWords(Number(digits)));

        // Strip possessive 's trailing apostrophes and all remaining punctuation
        normalized = normalized
            .replace(/[^a-z0-9\s]/g, " ")
            .replace(/\s+/g, " ")
            .trim();

        return normalized;
    }

    /**
     * Compute Levenshtein edit distance between two strings.
     */
    function levenshteinDistance(a, b) {
        const s1 = String(a == null ? "" : a);
        const s2 = String(b == null ? "" : b);
        const len1 = s1.length;
        const len2 = s2.length;

        if (len1 === 0) return len2;
        if (len2 === 0) return len1;
        if (s1 === s2) return 0;

        let prev = new Array(len2 + 1);
        let curr = new Array(len2 + 1);

        for (let j = 0; j <= len2; j++) {
            prev[j] = j;
        }

        for (let i = 1; i <= len1; i++) {
            curr[0] = i;
            const c1 = s1.charCodeAt(i - 1);
            for (let j = 1; j <= len2; j++) {
                const cost = c1 === s2.charCodeAt(j - 1) ? 0 : 1;
                const deletion = prev[j] + 1;
                const insertion = curr[j - 1] + 1;
                const substitution = prev[j - 1] + cost;
                curr[j] = Math.min(deletion, insertion, substitution);
            }
            const temp = prev;
            prev = curr;
            curr = temp;
        }

        return prev[len2];
    }

    /**
     * Lightweight phonetic normalization for approximate English sound matching.
     */
    function phoneticKey(word) {
        let w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
        if (!w) return "";
        w = w
            .replace(/^kn/, "n")
            .replace(/^wr/, "r")
            .replace(/^ps/, "s")
            .replace(/ph/g, "f")
            .replace(/ck/g, "k")
            .replace(/qu/g, "kw")
            .replace(/x/g, "ks")
            .replace(/c(?=[eiy])/g, "s")
            .replace(/c/g, "k")
            .replace(/z/g, "s")
            .replace(/([a-z])\1+/g, "$1");
        if (w.length > 3 && w.endsWith("e")) {
            w = w.slice(0, -1);
        }
        return w;
    }

    function wordSimilarity(expectedWord, spokenWord) {
        if (!expectedWord || !spokenWord) return 0;
        if (expectedWord === spokenWord) return 1;

        const maxLen = Math.max(expectedWord.length, spokenWord.length);
        const dist = levenshteinDistance(expectedWord, spokenWord);
        const charSim = Math.max(0, 1 - dist / maxLen);

        const p1 = phoneticKey(expectedWord);
        const p2 = phoneticKey(spokenWord);
        let phonSim = 0;
        if (p1 && p2) {
            if (p1 === p2) {
                phonSim = 0.92;
            } else {
                const pMax = Math.max(p1.length, p2.length);
                const pDist = levenshteinDistance(p1, p2);
                phonSim = Math.max(0, 1 - pDist / pMax) * 0.9;
            }
        }

        return Math.max(charSim, phonSim);
    }

    function classifyScoreLevel(score) {
        if (score >= 85) return "great";
        if (score >= 60) return "good";
        return "retry";
    }

    function classifyWordStatus(sim) {
        if (sim >= 0.85) return "match";
        if (sim >= 0.55) return "close";
        return "miss";
    }

    function extractCandidateStrings(transcriptCandidates) {
        if (transcriptCandidates == null) return [];
        const rawList = Array.isArray(transcriptCandidates)
            ? transcriptCandidates
            : [transcriptCandidates];

        const out = [];
        const seen = new Set();
        for (let i = 0; i < rawList.length; i++) {
            const item = rawList[i];
            let text = "";
            if (typeof item === "string") {
                text = item;
            } else if (item && typeof item.transcript === "string") {
                text = item.transcript;
            }
            const trimmed = text.trim();
            if (!trimmed) continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(trimmed);
        }
        return out;
    }

    function scoreSingleWord(expWord, rawCandidate, candNorm) {
        const candTokens = candNorm ? candNorm.split(" ") : [];
        if (!candTokens.length) {
            return {
                score: 0,
                transcript: rawCandidate,
                level: "retry",
                wordResults: [{ word: expWord, status: "miss" }]
            };
        }

        let bestSim = wordSimilarity(expWord, candNorm);

        // Handle compound words spoken as two tokens (e.g., "work place" vs "workplace")
        if (candTokens.length > 1) {
            const joined = candTokens.join("");
            bestSim = Math.max(bestSim, wordSimilarity(expWord, joined));
        }

        // Check individual tokens in case browser picked up a short filler word
        for (let i = 0; i < candTokens.length; i++) {
            let tokSim = wordSimilarity(expWord, candTokens[i]);
            if (candTokens.length > 1) {
                const extraPenalty = Math.min(0.25, (candTokens.length - 1) * 0.05);
                tokSim = Math.max(0, tokSim - extraPenalty);
            }
            if (tokSim > bestSim) {
                bestSim = tokSim;
            }
        }

        const score = Math.round(Math.max(0, Math.min(100, bestSim * 100)));
        const status = score >= 85 ? "match" : (score >= 60 ? "close" : "miss");

        return {
            score,
            transcript: rawCandidate,
            level: classifyScoreLevel(score),
            wordResults: [{ word: expWord, status }]
        };
    }

    function scoreSentence(expTokens, rawCandidate, candNorm) {
        const candTokens = candNorm ? candNorm.split(" ") : [];
        const m = expTokens.length;
        const n = candTokens.length;

        if (n === 0) {
            return {
                score: 0,
                transcript: rawCandidate,
                level: "retry",
                wordResults: expTokens.map((w) => ({ word: w, status: "miss" }))
            };
        }

        // Sequence alignment DP between expected tokens and spoken tokens
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        const trace = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        // trace: 1 = match/sub (diag), 2 = skip expected (up), 3 = skip candidate (left)

        const EXTRA_WORD_PENALTY = 0.04;

        for (let i = 1; i <= m; i++) {
            dp[i][0] = 0;
            trace[i][0] = 2;
        }
        for (let j = 1; j <= n; j++) {
            dp[0][j] = -j * EXTRA_WORD_PENALTY;
            trace[0][j] = 3;
        }

        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                const sim = wordSimilarity(expTokens[i - 1], candTokens[j - 1]);
                const diag = dp[i - 1][j - 1] + (sim >= 0.55 ? sim : -0.15);
                const up = dp[i - 1][j];
                const left = dp[i][j - 1] - EXTRA_WORD_PENALTY;

                if (diag >= up && diag >= left) {
                    dp[i][j] = diag;
                    trace[i][j] = 1;
                } else if (up >= left) {
                    dp[i][j] = up;
                    trace[i][j] = 2;
                } else {
                    dp[i][j] = left;
                    trace[i][j] = 3;
                }
            }
        }

        const matchedSims = new Array(m).fill(0);
        let i = m;
        let j = n;
        while (i > 0 || j > 0) {
            const step = trace[i][j];
            if (i > 0 && j > 0 && step === 1) {
                matchedSims[i - 1] = wordSimilarity(expTokens[i - 1], candTokens[j - 1]);
                i--;
                j--;
            } else if (i > 0 && (j === 0 || step === 2)) {
                matchedSims[i - 1] = 0;
                i--;
            } else {
                j--;
            }
        }

        let totalCredit = 0;
        const wordResults = new Array(m);
        for (let k = 0; k < m; k++) {
            const sim = matchedSims[k];
            const status = classifyWordStatus(sim);
            wordResults[k] = { word: expTokens[k], status };
            if (status === "match") {
                totalCredit += 1;
            } else if (status === "close") {
                totalCredit += sim;
            }
        }

        let ratio = totalCredit / m;
        // Mild penalty only when candidate has excessive extra unrelated words
        if (n > m * 1.5) {
            const excess = (n - Math.ceil(m * 1.5)) / m;
            ratio = Math.max(0, ratio - Math.min(0.25, excess * 0.1));
        }

        const score = Math.round(Math.max(0, Math.min(100, ratio * 100)));
        return {
            score,
            transcript: rawCandidate,
            level: classifyScoreLevel(score),
            wordResults
        };
    }

    /**
     * Score spoken transcript candidates against an expected English word or sentence.
     * Picks the best matching candidate and returns word-by-word evaluation.
     */
    function scorePronunciation(expected, transcriptCandidates) {
        const expectedNorm = normalizeSpeechText(expected);
        const expTokens = expectedNorm ? expectedNorm.split(" ") : [];

        if (expTokens.length === 0) {
            return {
                score: 0,
                transcript: "",
                level: "retry",
                wordResults: []
            };
        }

        const candidates = extractCandidateStrings(transcriptCandidates);
        if (candidates.length === 0) {
            return {
                score: 0,
                transcript: "",
                level: "retry",
                wordResults: expTokens.map((w) => ({ word: w, status: "miss" }))
            };
        }

        let bestResult = null;
        for (let i = 0; i < candidates.length; i++) {
            const raw = candidates[i];
            const candNorm = normalizeSpeechText(raw);
            const result = expTokens.length === 1
                ? scoreSingleWord(expTokens[0], raw, candNorm)
                : scoreSentence(expTokens, raw, candNorm);

            if (!bestResult || result.score > bestResult.score) {
                bestResult = result;
            }
            if (bestResult.score === 100) break;
        }

        return bestResult;
    }

    // =====================================================
    // Runtime Browser Speech Recognition Controller
    // =====================================================

    function getSpeechRecognitionCtor() {
        if (typeof window === "undefined") return null;
        return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }

    function isSupported() {
        return Boolean(getSpeechRecognitionCtor());
    }

    function getTodayKey() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
    }

    function loadAwardedFromSession() {
        if (typeof sessionStorage === "undefined") return;
        try {
            const raw = sessionStorage.getItem(XP_STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            const today = getTodayKey();
            if (parsed && parsed.date === today && Array.isArray(parsed.ids)) {
                for (let i = 0; i < parsed.ids.length; i++) {
                    awardedWordKeys.add(`${today}:${parsed.ids[i]}`);
                }
            }
        } catch {
            // Ignore sessionStorage errors
        }
    }

    function persistAwardedToSession() {
        if (typeof sessionStorage === "undefined") return;
        try {
            const today = getTodayKey();
            const prefix = `${today}:`;
            const ids = [];
            awardedWordKeys.forEach((key) => {
                if (key.startsWith(prefix)) {
                    ids.push(key.slice(prefix.length));
                }
            });
            sessionStorage.setItem(XP_STORAGE_KEY, JSON.stringify({ date: today, ids }));
        } catch {
            // Ignore sessionStorage errors
        }
    }

    function claimDailyXp(wordId) {
        if (wordId == null || wordId === "") return false;
        const today = getTodayKey();
        const key = `${today}:${String(wordId)}`;
        if (awardedWordKeys.has(key)) return false;
        awardedWordKeys.add(key);
        persistAwardedToSession();
        return true;
    }

    function notifyToast(msg) {
        if (hooks && typeof hooks.onToast === "function") {
            try {
                hooks.onToast(msg);
            } catch {
                // Ignore hook errors
            }
        }
    }

    function stopTtsPlayback() {
        if (hooks && typeof hooks.onStopTts === "function") {
            try {
                hooks.onStopTts();
            } catch {
                // Ignore hook errors
            }
        }
        if (typeof window !== "undefined" && window.speechSynthesis && typeof window.speechSynthesis.cancel === "function") {
            try {
                window.speechSynthesis.cancel();
            } catch {
                // Ignore speechSynthesis errors
            }
        }
    }

    function clearSilenceTimer() {
        if (silenceTimer) {
            clearTimeout(silenceTimer);
            silenceTimer = null;
        }
    }

    function resetButtonState(btn) {
        if (!btn) return;
        btn.classList.remove("is-listening", "mic-listening");
        btn.setAttribute("aria-pressed", "false");
    }

    function stopEventPropagation(e) {
        if (e && typeof e.stopPropagation === "function") {
            e.stopPropagation();
        }
    }

    function ensureResultInteractionGuard(el) {
        if (!el || el.dataset.micGuardBound === "1") return;
        el.dataset.micGuardBound = "1";
        el.addEventListener("click", stopEventPropagation);
        el.addEventListener("touchstart", stopEventPropagation, { passive: true });
    }

    function clearResult(resultEl) {
        const target = resultEl || activeResultEl;
        if (!target) return;
        target.textContent = "";
        target.classList.add("hidden");
        target.classList.remove("mic-state-listening", "mic-state-great", "mic-state-good", "mic-state-retry", "mic-state-error");
    }

    function renderListeningPill(resultEl, interimText) {
        if (!resultEl || typeof document === "undefined") return;
        ensureResultInteractionGuard(resultEl);

        resultEl.textContent = "";
        resultEl.classList.remove("hidden", "mic-state-great", "mic-state-good", "mic-state-retry", "mic-state-error");
        resultEl.classList.add("mic-state-listening");

        const pill = document.createElement("div");
        pill.className = "mic-result-pill mic-pill-listening";

        const dot = document.createElement("span");
        dot.className = "mic-wave-dot";
        dot.setAttribute("aria-hidden", "true");
        pill.appendChild(dot);

        const label = document.createElement("span");
        label.className = "mic-listening-text";
        label.textContent = interimText
            ? `Đang nghe: "${interimText}"`
            : "Đang nghe... Hãy đọc to rõ nhé!";
        pill.appendChild(label);

        const stopBtn = document.createElement("button");
        stopBtn.type = "button";
        stopBtn.className = "mic-pill-close";
        stopBtn.setAttribute("aria-label", "Dừng thu âm");
        stopBtn.textContent = "Dừng";
        stopBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            stop();
            clearResult(resultEl);
        });
        pill.appendChild(stopBtn);

        resultEl.appendChild(pill);
    }

    function renderMessagePill(resultEl, message, isError) {
        if (!resultEl || typeof document === "undefined") return;
        ensureResultInteractionGuard(resultEl);

        resultEl.textContent = "";
        resultEl.classList.remove("hidden", "mic-state-listening", "mic-state-great", "mic-state-good", "mic-state-retry");
        resultEl.classList.add(isError ? "mic-state-error" : "mic-state-retry");

        const pill = document.createElement("div");
        pill.className = `mic-result-pill ${isError ? "mic-pill-error" : "mic-pill-retry"}`;

        const textSpan = document.createElement("span");
        textSpan.className = "mic-feedback-text";
        textSpan.textContent = String(message || "");
        pill.appendChild(textSpan);

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "mic-pill-close";
        closeBtn.setAttribute("aria-label", "Đóng kết quả");
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            clearResult(resultEl);
        });
        pill.appendChild(closeBtn);

        resultEl.appendChild(pill);
    }

    function renderScorePill(resultEl, evalResult, xpAwarded) {
        if (!resultEl || typeof document === "undefined") return;
        ensureResultInteractionGuard(resultEl);

        resultEl.textContent = "";
        resultEl.classList.remove("hidden", "mic-state-listening", "mic-state-great", "mic-state-good", "mic-state-retry", "mic-state-error");
        resultEl.classList.add(`mic-state-${evalResult.level}`);

        const pill = document.createElement("div");
        pill.className = `mic-result-pill mic-pill-${evalResult.level}`;

        // Top row: score badge + status copy + optional XP + close button
        const header = document.createElement("div");
        header.className = "mic-pill-header";

        const scoreBadge = document.createElement("span");
        scoreBadge.className = `mic-score-badge mic-level-${evalResult.level}`;
        scoreBadge.textContent = `${evalResult.score}%`;
        header.appendChild(scoreBadge);

        const statusLabel = document.createElement("span");
        statusLabel.className = "mic-status-label";
        if (evalResult.level === "great") {
            statusLabel.textContent = "Phát âm chuẩn!";
        } else if (evalResult.level === "good") {
            statusLabel.textContent = "Khá tốt! Đọc lại từ vàng/đỏ nhé";
        } else {
            statusLabel.textContent = "Thử đọc chậm và rõ hơn nhé";
        }
        header.appendChild(statusLabel);

        if (xpAwarded) {
            const xpBadge = document.createElement("span");
            xpBadge.className = "mic-xp-badge";
            xpBadge.textContent = `+${XP_REWARD_AMOUNT} XP`;
            header.appendChild(xpBadge);
        }

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "mic-pill-close";
        closeBtn.setAttribute("aria-label", "Đóng kết quả");
        closeBtn.textContent = "✕";
        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            clearResult(resultEl);
        });
        header.appendChild(closeBtn);
        pill.appendChild(header);

        // Word-by-word color-coded diff
        if (Array.isArray(evalResult.wordResults) && evalResult.wordResults.length > 0) {
            const wordsWrap = document.createElement("div");
            wordsWrap.className = "mic-words-diff";

            for (let i = 0; i < evalResult.wordResults.length; i++) {
                const item = evalResult.wordResults[i];
                const tokenEl = document.createElement("span");
                tokenEl.className = `mic-word mic-word-${item.status}`;
                tokenEl.textContent = item.word;
                wordsWrap.appendChild(tokenEl);
                if (i < evalResult.wordResults.length - 1) {
                    wordsWrap.appendChild(document.createTextNode(" "));
                }
            }
            pill.appendChild(wordsWrap);
        }

        // Transcript line (strictly textContent)
        if (evalResult.transcript) {
            const heardEl = document.createElement("div");
            heardEl.className = "mic-heard-text";
            heardEl.textContent = `Bạn đọc: "${evalResult.transcript}"`;
            pill.appendChild(heardEl);
        }

        resultEl.appendChild(pill);
    }

    function finalizeRecognitionResult(candidates) {
        clearSilenceTimer();
        const btn = activeButtonEl;
        const resEl = activeResultEl;
        const expected = activeExpectedText;
        const wordId = activeWordId;

        resetButtonState(btn);
        activeRecognition = null;
        currentState = "result";

        const evalResult = scorePronunciation(expected, candidates);
        let xpAwarded = false;

        if (evalResult.score >= XP_REWARD_THRESHOLD && claimDailyXp(wordId)) {
            xpAwarded = true;
            if (hooks && typeof hooks.onAddXp === "function") {
                try {
                    hooks.onAddXp(XP_REWARD_AMOUNT, "mic_shadowing");
                } catch {
                    // Ignore hook errors
                }
            }
            if (hooks && typeof hooks.onSparkle === "function") {
                try {
                    hooks.onSparkle(btn || resEl);
                } catch {
                    // Ignore hook errors
                }
            }
        }

        renderScorePill(resEl, evalResult, xpAwarded);
        return evalResult;
    }

    function stop() {
        sessionToken++;
        clearSilenceTimer();
        resetButtonState(activeButtonEl);

        if (activeRecognition) {
            const rec = activeRecognition;
            activeRecognition = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            try {
                rec.abort();
            } catch {
                try {
                    rec.stop();
                } catch {
                    // Ignore abort/stop errors
                }
            }
        }

        activeButtonEl = null;
        lastInterimCandidates = [];
        currentState = "idle";
    }

    function init(customHooks) {
        if (customHooks && typeof customHooks === "object") {
            hooks = Object.assign({}, hooks, customHooks);
        }
        loadAwardedFromSession();

        if (!visibilityBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
            visibilityBound = true;
            document.addEventListener("visibilitychange", () => {
                if (document.hidden && currentState === "listening") {
                    stop();
                }
            });
        }
    }

    function startPractice(options) {
        const opts = options && typeof options === "object" ? options : {};
        const expectedText = String(opts.expectedText || "").trim();
        const wordId = opts.wordId;
        const buttonEl = opts.buttonEl || null;
        const resultEl = opts.resultEl || null;

        if (!expectedText) {
            return { started: false, error: "missing_expected" };
        }

        // Toggle stop if user taps the currently active mic button again
        if (currentState === "listening" && buttonEl && buttonEl === activeButtonEl) {
            stop();
            clearResult(resultEl);
            return { started: false, stopped: true };
        }

        // Abort any previous recognition & stop TTS before opening the mic
        stop();
        stopTtsPlayback();

        const SpeechRecognitionCtor = getSpeechRecognitionCtor();
        if (!SpeechRecognitionCtor) {
            currentState = "error";
            const msg = "Trình duyệt chưa hỗ trợ nhận diện giọng nói. Hãy dùng Chrome/Edge hoặc nghe chậm để đọc nhại.";
            renderMessagePill(resultEl, msg, true);
            notifyToast(msg);
            return { started: false, unsupported: true };
        }

        let recognition;
        try {
            recognition = new SpeechRecognitionCtor();
        } catch {
            currentState = "error";
            const msg = "Không thể khởi động micro trên trình duyệt này.";
            renderMessagePill(resultEl, msg, true);
            notifyToast(msg);
            return { started: false, error: "init_failed" };
        }

        const accent = hooks && typeof hooks.getAccent === "function" ? hooks.getAccent() : "us";
        recognition.lang = accent === "uk" ? "en-GB" : "en-US";
        recognition.interimResults = true;
        recognition.maxAlternatives = 3;
        recognition.continuous = false;

        const token = ++sessionToken;
        activeRecognition = recognition;
        activeButtonEl = buttonEl;
        activeResultEl = resultEl;
        activeExpectedText = expectedText;
        activeWordId = wordId;
        lastInterimCandidates = [];
        currentState = "listening";

        if (buttonEl) {
            buttonEl.classList.add("is-listening", "mic-listening");
            buttonEl.setAttribute("aria-pressed", "true");
        }
        renderListeningPill(resultEl, "");

        let hasFinalized = false;

        function armSilenceTimer() {
            clearSilenceTimer();
            silenceTimer = setTimeout(() => {
                if (token !== sessionToken || hasFinalized) return;
                hasFinalized = true;
                if (lastInterimCandidates.length > 0) {
                    const savedCandidates = lastInterimCandidates.slice();
                    try {
                        recognition.stop();
                    } catch {
                        // Ignore
                    }
                    finalizeRecognitionResult(savedCandidates);
                } else {
                    stop();
                    currentState = "error";
                    renderMessagePill(resultEl, "Quá 8 giây chưa nghe rõ giọng nói. Bấm mic để thử lại nhé!", false);
                }
            }, SILENCE_TIMEOUT_MS);
        }

        armSilenceTimer();

        recognition.onresult = (event) => {
            if (token !== sessionToken || hasFinalized) return;
            armSilenceTimer();

            const results = event && event.results;
            if (!results || !results.length) return;

            const finalCandidates = [];
            const interimParts = [];
            let sawFinal = false;

            for (let i = 0; i < results.length; i++) {
                const resItem = results[i];
                if (!resItem || !resItem.length) continue;
                if (resItem.isFinal) {
                    sawFinal = true;
                    for (let alt = 0; alt < resItem.length; alt++) {
                        const t = resItem[alt] && resItem[alt].transcript;
                        if (t && t.trim()) {
                            finalCandidates.push(t.trim());
                        }
                    }
                } else {
                    const first = resItem[0] && resItem[0].transcript;
                    if (first && first.trim()) {
                        interimParts.push(first.trim());
                    }
                }
            }

            if (sawFinal && finalCandidates.length > 0) {
                hasFinalized = true;
                try {
                    recognition.stop();
                } catch {
                    // Ignore
                }
                finalizeRecognitionResult(finalCandidates);
            } else if (interimParts.length > 0) {
                const combined = interimParts.join(" ").trim();
                lastInterimCandidates = [combined];
                renderListeningPill(resultEl, combined);
            }
        };

        recognition.onerror = (event) => {
            if (token !== sessionToken || hasFinalized) return;
            hasFinalized = true;
            clearSilenceTimer();
            resetButtonState(buttonEl);
            activeRecognition = null;

            const errCode = event && event.error ? String(event.error) : "unknown";
            if (errCode === "aborted") {
                currentState = "idle";
                return;
            }

            currentState = "error";
            let msg = "Không nhận diện được giọng nói. Hãy thử đọc lại nhé!";
            let isFatal = false;

            if (errCode === "not-allowed" || errCode === "service-not-allowed") {
                msg = "Trình duyệt đang chặn quyền micro. Hãy cho phép Micro rồi thử lại nhé.";
                isFatal = true;
            } else if (errCode === "no-speech") {
                msg = "Chưa nghe thấy giọng nói. Hãy đọc to và gần micro hơn nhé!";
            } else if (errCode === "audio-capture") {
                msg = "Không tìm thấy micro trên thiết bị của bạn.";
                isFatal = true;
            } else if (errCode === "network") {
                msg = "Cần kết nối mạng ổn định để nhận diện giọng nói.";
            }

            renderMessagePill(resultEl, msg, isFatal);
            if (isFatal) {
                notifyToast(msg);
            }
        };

        recognition.onend = () => {
            if (token !== sessionToken) return;
            clearSilenceTimer();
            resetButtonState(buttonEl);
            activeRecognition = null;

            if (!hasFinalized) {
                hasFinalized = true;
                if (lastInterimCandidates.length > 0) {
                    finalizeRecognitionResult(lastInterimCandidates.slice());
                } else {
                    currentState = "idle";
                    renderMessagePill(resultEl, "Chưa thu được giọng nói. Bấm mic để đọc lại nhé!", false);
                }
            }
        };

        try {
            recognition.start();
            return { started: true };
        } catch {
            clearSilenceTimer();
            resetButtonState(buttonEl);
            activeRecognition = null;
            currentState = "error";
            const msg = "Không thể bắt đầu ghi âm. Hãy kiểm tra quyền micro và thử lại.";
            renderMessagePill(resultEl, msg, true);
            notifyToast(msg);
            return { started: false, error: "start_failed" };
        }
    }

    function getState() {
        return currentState;
    }

    return {
        normalizeSpeechText,
        levenshteinDistance,
        scorePronunciation,
        isSupported,
        init,
        startPractice,
        stop,
        clearResult,
        getState
    };
});
