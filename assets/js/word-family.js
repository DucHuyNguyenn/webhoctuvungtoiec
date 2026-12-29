(function () {
    "use strict";

    const VOCAB_URL = "data/vocab.json";
    const CUSTOM_WORDS_KEY = "toeic_custom_words_v1";
    const ACCENT_KEY = "toeic_accent_v1";
    const MAX_FAMILY_CHIPS = 5;
    const SINGLE_WORD_RE = /^[a-z]{4,}$/;

    // Disambiguate homographs / false cognates that share prefixes & surface suffixes
    const STEM_OVERRIDES = {
        compliment: "compliment",
        complimentary: "compliment",
        candidate: "candidate",
        candid: "candid",
        experiment: "experiment",
        experimental: "experiment",
        organic: "organic",
        organically: "organic",
        appliance: "appliance",
        former: "former",
        formerly: "former",
        placate: "placate",
        currency: "currency",
        currently: "current",
        current: "current",
        nominal: "nominal",
        nominally: "nominal",
        amenable: "amenable",
        amenity: "amenity",
        accessory: "accessory",
        charter: "charter",
        reposition: "reposition",
        repository: "repository",
        competent: "competent",
        competency: "competent",
        competence: "competent",
        competently: "competent",
        partition: "partition",
        portal: "portal",
        portable: "portable",
        portability: "portable",
        credence: "credence",
        oversee: "oversee",
        oversight: "oversee",
        oversize: "oversize",
        oversized: "oversize",
        entree: "entree",
        implement: "implement",
        implementation: "implement",
        implicate: "implicate",
        implication: "implicate",
        commence: "commence",
        commencement: "commence",
        comment: "comment",
        commentary: "comment",
        department: "department",
        departmental: "department",
        departure: "depart",
        depart: "depart",
        apply: "applic",
        applied: "applic",
        applying: "applic",
        applicant: "applic",
        application: "applic",
        applicable: "applic",
        certify: "certif",
        certified: "certif",
        certificate: "certif",
        certification: "certif"
    };

    // Pure outer adverbial / abstract-noun suffixes stripped prior to main suffix table
    const OUTER_SUFFIXES = ["ness", "ly"];

    // Derivational suffixes ordered longest-first
    const DERIVATIONAL_SUFFIXES = [
        "alization", "ification", "ization", "isation", "ational", "ibility", "ability",
        "itivity", "ativity", "iveness", "fulness", "ousness", "lessness", "isement",
        "ically", "iously", "eously", "efully", "lessly", "ingly", "edly", "antly", "ently",
        "ively", "ously", "fully", "ional", "orial", "arian", "ication", "ition", "ation",
        "ution", "ative", "itive", "atory", "itory", "icity", "ality", "osity", "ivity",
        "ility", "icate", "icant", "icable", "ifier", "ified", "ifying", "orship", "ership",
        "ment", "ship", "hood", "less", "able", "ible", "ance", "ence", "ancy", "ency",
        "tion", "sion", "cial", "tial", "ious", "eous", "ator", "itor", "izer", "iser",
        "ized", "ised", "izing", "ising", "ical",
        "ful", "ive", "ous", "ity", "ize", "ise", "ate", "ant", "ent", "ing", "ist", "ism",
        "ary", "ory", "ial", "ual", "age", "ure", "ify",
        "al", "er", "or", "ee", "ed", "ic", "ty", "cy"
    ].sort((a, b) => b.length - a.length);

    // Prevent falling through to a shorter suffix when a longer suffix failed only min-length
    const LONGER_SUFFIX_BLOCKERS = {
        ous: ["ious", "eous"],
        al: ["ial", "ual", "ical", "ional", "ational", "cial", "tial"],
        ic: ["atic", "itic"],
        er: ["ier"],
        or: ["ator", "itor"],
        ty: ["ity", "ety", "alty"],
        cy: ["ancy", "ency"],
        ate: ["icate"],
        ant: ["icant"],
        able: ["icable", "atable"]
    };

    let familyIndex = new Map();
    let isLoaded = false;
    let loadPromise = null;
    let observer = null;
    let lastRenderedWord = "";
    let toastTimer = null;
    let audioEl = null;
    let ttsToken = 0;

    function computeStem(rawWord) {
        const w = String(rawWord || "").trim().toLowerCase();
        if (!SINGLE_WORD_RE.test(w)) return "";
        if (STEM_OVERRIDES[w]) return STEM_OVERRIDES[w];

        let s = w;

        // 1. Optional outer -ness / -ly strip while keeping base >= 5 chars
        for (let i = 0; i < OUTER_SUFFIXES.length; i++) {
            const out = OUTER_SUFFIXES[i];
            if (s.endsWith(out) && s.length - out.length >= 5) {
                s = s.slice(0, -out.length);
                break;
            }
        }

        // 2. Single-pass longest-first derivational suffix strip
        for (let i = 0; i < DERIVATIONAL_SUFFIXES.length; i++) {
            const suf = DERIVATIONAL_SUFFIXES[i];
            if (!s.endsWith(suf)) continue;
            const blockers = LONGER_SUFFIX_BLOCKERS[suf];
            if (blockers && blockers.some((b) => s.endsWith(b))) continue;
            const minStem = suf === "ee" ? 5 : 4;
            if (s.length - suf.length >= minStem) {
                s = s.slice(0, -suf.length);
                if (/^[aeiou]/.test(suf) && s.length >= 5 && /([bdgmnprt])\1$/.test(s)) {
                    s = s.slice(0, -1);
                }
                break;
            }
        }

        // 3. Normalize silent trailing 'e' (e.g. manage -> manag, operate -> oper)
        if (s.length >= 5 && s.endsWith("e") && !/[aeiou]e$/.test(s)) {
            s = s.slice(0, -1);
        }

        // 4. Normalize consonant + 'y' -> 'i' (e.g. happy -> happi, salary -> salari)
        if (s.length >= 4 && s.endsWith("y") && !/[aeiou]y$/.test(s)) {
            s = s.slice(0, -1) + "i";
        }

        return s.length >= 4 ? s : "";
    }

    function getFamilyKey(rawWord) {
        const w = String(rawWord || "").trim().toLowerCase();
        if (!SINGLE_WORD_RE.test(w)) return "";
        const stem = computeStem(w);
        if (stem.length < 4) return "";
        return w.slice(0, 4) + "|" + stem;
    }

    function buildIndex(vocabList) {
        const groups = new Map();
        const seenWords = new Set();

        for (let i = 0; i < vocabList.length; i++) {
            const item = vocabList[i];
            if (!item || typeof item.word !== "string") continue;
            const word = item.word.trim();
            const lower = word.toLowerCase();
            if (!SINGLE_WORD_RE.test(lower)) continue;
            if (seenWords.has(lower)) continue;
            seenWords.add(lower);

            const key = getFamilyKey(lower);
            if (!key) continue;

            const entry = {
                word,
                lower,
                pos: String(item.pos || "").trim(),
                meaning: String(item.meaning || "").trim()
            };

            let bucket = groups.get(key);
            if (!bucket) {
                bucket = [];
                groups.set(key, bucket);
            }
            bucket.push(entry);
        }

        const nextIndex = new Map();
        groups.forEach((entries, key) => {
            if (entries.length < 2) return;
            entries.sort((a, b) => a.lower.length - b.lower.length || a.lower.localeCompare(b.lower));
            nextIndex.set(key, entries);
        });

        familyIndex = nextIndex;
    }

    function readLocalCustomWords() {
        try {
            const raw = localStorage.getItem(CUSTOM_WORDS_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (_err) {
            return [];
        }
    }

    function loadVocabIndex() {
        if (isLoaded) return Promise.resolve();
        if (loadPromise) return loadPromise;

        loadPromise = fetch(VOCAB_URL, { cache: "default" })
            .then((res) => {
                if (!res.ok) throw new Error("Failed to load vocab.json");
                return res.json();
            })
            .then((data) => {
                const list = Array.isArray(data) ? data : [];
                const custom = readLocalCustomWords();
                buildIndex(custom.length ? list.concat(custom) : list);
                isLoaded = true;
            })
            .catch(() => {
                const custom = readLocalCustomWords();
                if (custom.length) buildIndex(custom);
                isLoaded = true;
            });

        return loadPromise;
    }

    function getRelatedFamily(rawWord) {
        const lower = String(rawWord || "").trim().toLowerCase();
        if (!SINGLE_WORD_RE.test(lower)) return [];
        const key = getFamilyKey(lower);
        if (!key) return [];
        const bucket = familyIndex.get(key);
        if (!bucket || bucket.length < 2) return [];

        const prefix = lower.slice(0, 4);
        const results = [];
        for (let i = 0; i < bucket.length; i++) {
            const item = bucket[i];
            if (item.lower === lower) continue;
            if (item.lower.slice(0, 4) !== prefix) continue;
            results.push(item);
            if (results.length >= MAX_FAMILY_CHIPS) break;
        }
        return results;
    }

    function extractCurrentWord() {
        const cardWordEl = document.getElementById("cardWord");
        if (cardWordEl) {
            const text = (cardWordEl.textContent || "").trim();
            if (text && text !== "Đang tải..." && SINGLE_WORD_RE.test(text.toLowerCase())) {
                return text;
            }
        }
        const cardBackWordEl = document.getElementById("cardBackWord");
        if (cardBackWordEl) {
            const raw = (cardBackWordEl.textContent || "").trim();
            const cleaned = raw.replace(/\s*\([^)]*\)\s*$/, "").trim();
            if (cleaned && cleaned !== "word" && SINGLE_WORD_RE.test(cleaned.toLowerCase())) {
                return cleaned;
            }
        }
        return "";
    }

    function showFamilyToast(message) {
        const toastEl = document.getElementById("toast");
        if (!toastEl || !message) return;
        toastEl.textContent = message;
        toastEl.classList.remove("hidden");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastEl.classList.add("hidden");
        }, 3000);
    }

    function getAccent() {
        try {
            const saved = localStorage.getItem(ACCENT_KEY);
            return saved === "uk" ? "uk" : "us";
        } catch (_err) {
            return "us";
        }
    }

    function speakWithWebSpeech(word) {
        if (!("speechSynthesis" in window)) return;
        try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(word);
            utter.lang = getAccent() === "uk" ? "en-GB" : "en-US";
            utter.rate = 0.96;
            window.speechSynthesis.speak(utter);
        } catch (_err) {
            // Ignore speech synthesis errors on unsupported browsers
        }
    }

    function playPronunciation(word) {
        const clean = String(word || "").trim();
        if (!clean) return;

        const token = ++ttsToken;
        let fellBack = false;
        const fallback = () => {
            if (token !== ttsToken || fellBack) return;
            fellBack = true;
            speakWithWebSpeech(clean);
        };

        try {
            if (!audioEl) {
                audioEl = new Audio();
                audioEl.preload = "none";
            }
            audioEl.onended = null;
            audioEl.onerror = null;
            audioEl.pause();

            const url = `/api/tts?text=${encodeURIComponent(clean)}&accent=${encodeURIComponent(getAccent())}`;
            audioEl.src = url;
            audioEl.onerror = fallback;

            const playPromise = audioEl.play();
            if (playPromise && typeof playPromise.catch === "function") {
                playPromise.catch(fallback);
            }
        } catch (_err) {
            fallback();
        }
    }

    function stopCardFlip(e) {
        e.stopPropagation();
    }

    function ensureWordFamilyBox() {
        let box = document.getElementById("wordFamilyBox");
        if (box) return box;

        const backContent = document.querySelector(".card-back .back-content");
        if (!backContent) return null;

        box = document.createElement("div");
        box.className = "word-family-box hidden";
        box.id = "wordFamilyBox";

        // Prevent taps/clicks inside Word Family box from flipping or swiping the flashcard
        box.addEventListener("click", stopCardFlip);
        box.addEventListener("touchstart", stopCardFlip, { passive: true });
        box.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.stopPropagation();
            }
        });

        const noteBox = document.getElementById("cardNoteBox");
        if (noteBox && noteBox.parentNode === backContent) {
            backContent.insertBefore(box, noteBox);
        } else {
            backContent.appendChild(box);
        }

        return box;
    }

    function formatEntryInfo(entry) {
        const posPart = entry.pos ? ` (${entry.pos})` : "";
        return entry.meaning ? `${entry.word}${posPart}: ${entry.meaning}` : `${entry.word}${posPart}`;
    }

    function renderForCurrentWord(force) {
        const box = ensureWordFamilyBox();
        if (!box) return;

        const currentWord = extractCurrentWord();
        const lower = currentWord.toLowerCase();
        if (!force && lower === lastRenderedWord) return;
        lastRenderedWord = lower;

        const related = currentWord ? getRelatedFamily(currentWord) : [];
        if (!related.length) {
            box.textContent = "";
            box.classList.add("hidden");
            return;
        }

        const frag = document.createDocumentFragment();

        const titleEl = document.createElement("div");
        titleEl.className = "word-family-title";
        titleEl.textContent = "Họ từ (Word Family)";
        frag.appendChild(titleEl);

        const listEl = document.createElement("div");
        listEl.className = "word-family-chips";

        for (let i = 0; i < related.length; i++) {
            const entry = related[i];
            const infoText = formatEntryInfo(entry);

            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "word-family-chip";
            chip.title = infoText;
            chip.setAttribute("aria-label", infoText);

            const wordSpan = document.createElement("span");
            wordSpan.className = "wf-word";
            wordSpan.textContent = entry.word;
            chip.appendChild(wordSpan);

            if (entry.pos) {
                chip.appendChild(document.createTextNode(" "));
                const posSpan = document.createElement("span");
                posSpan.className = "wf-pos";
                posSpan.textContent = entry.pos;
                chip.appendChild(posSpan);
            }

            chip.addEventListener("click", (e) => {
                e.stopPropagation();
                playPronunciation(entry.word);
                showFamilyToast(infoText);
            });

            listEl.appendChild(chip);
        }

        frag.appendChild(listEl);

        box.textContent = "";
        box.appendChild(frag);
        box.classList.remove("hidden");
    }

    function refresh() {
        if (!isLoaded) {
            loadVocabIndex().then(() => renderForCurrentWord(true));
            return;
        }
        renderForCurrentWord(true);
    }

    function startObserver() {
        if (observer || typeof MutationObserver === "undefined") return;

        const cardBackWordEl = document.getElementById("cardBackWord");
        const cardWordEl = document.getElementById("cardWord");
        if (!cardBackWordEl && !cardWordEl) return;

        observer = new MutationObserver(() => {
            if (!isLoaded) return;
            renderForCurrentWord(false);
        });

        const opts = { childList: true, characterData: true, subtree: true };
        if (cardBackWordEl) observer.observe(cardBackWordEl, opts);
        if (cardWordEl) observer.observe(cardWordEl, opts);
    }

    function init() {
        startObserver();
        loadVocabIndex().then(() => {
            renderForCurrentWord(true);
        });
    }

    window.TOEICWordFamily = { refresh };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
