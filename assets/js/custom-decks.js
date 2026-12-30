(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === "object") {
        root.ToeicCustomDecks = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
    "use strict";

    const STORAGE_KEY = "toeic_custom_decks_v1";
    const MAX_DECKS = 20;
    const MAX_WORDS_PER_DECK = 200;
    const MAX_DECK_NAME_LENGTH = 60;
    const MAX_DELETED_IDS = 100;
    const MAX_WORD_LENGTH = 80;
    const MAX_POS_LENGTH = 24;
    const MAX_IPA_LENGTH = 80;
    const MAX_MEANING_LENGTH = 240;
    const MAX_EXAMPLE_LENGTH = 400;

    const DECK_COLORS = Object.freeze([
        "#4f46e5",
        "#0ea5e9",
        "#10b981",
        "#f59e0b",
        "#ef4444",
        "#8b5cf6",
        "#ec4899",
        "#14b8a6"
    ]);

    const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
    const POS_LIKE_RE = /^[a-z]{1,6}(?:\s*[/,]\s*[a-z]{1,6}){0,2}\.?$/i;
    const HEADER_FIRST_CELLS = new Set([
        "word", "vocab", "vocabulary", "term", "english", "từ", "từ vựng", "tu", "tu vung"
    ]);
    const HEADER_SECOND_CELLS = new Set([
        "pos", "type", "part of speech", "ipa", "meaning", "definition", "nghĩa", "nghia", "loại từ", "loai tu"
    ]);

    let hooks = {
        getAllVocab: () => [],
        getVocabById: null,
        onStartDeckStudy: null,
        onStartDeckQuiz: null,
        onScheduleSync: null,
        onToast: null,
        containerEl: null
    };

    let state = {
        decks: [],
        deletedIds: [],
        updatedAt: 0
    };

    let mountedContainerEl = null;
    let expandedDrawerState = {}; // { [deckId]: "paste" | "words" | "rename" | "confirmDelete" | null }
    let popoverBackdropEl = null;
    let popoverEscBound = false;
    let customIdSeq = 0;

    // =====================================================
    // Utility & Normalization Helpers
    // =====================================================

    function randomToken() {
        return Math.random().toString(36).slice(2, 6);
    }

    function generateDeckId() {
        return `deck_${Date.now()}_${randomToken()}`;
    }

    function generateCustomItemId(idx) {
        customIdSeq = (customIdSeq + 1) % 100000;
        const suffix = typeof idx === "number" ? `${idx}_${customIdSeq}` : `${customIdSeq}_${randomToken()}`;
        return `cw_${Date.now()}_${suffix}`;
    }

    function clampText(val, maxLen) {
        const str = String(val == null ? "" : val).replace(/\s+/g, " ").trim();
        return str.length > maxLen ? str.slice(0, maxLen).trim() : str;
    }

    function sanitizeColor(color) {
        const str = String(color || "").trim();
        return HEX_COLOR_RE.test(str) ? str : DECK_COLORS[0];
    }

    function notifyToast(msg) {
        if (hooks && typeof hooks.onToast === "function") {
            try {
                hooks.onToast(String(msg || ""));
            } catch {
                // Ignore hook errors
            }
        }
    }

    function scheduleCloudSync() {
        if (hooks && typeof hooks.onScheduleSync === "function") {
            try {
                hooks.onScheduleSync();
            } catch {
                // Ignore hook errors
            }
        }
    }

    function buildVocabLookupByLower(source) {
        const map = new Map();
        if (!source) return map;

        if (source instanceof Map) {
            source.forEach((val, key) => {
                if (val && typeof val === "object") {
                    const lower = String(key || val.word || "").trim().toLowerCase();
                    if (lower && !map.has(lower)) map.set(lower, val);
                }
            });
            return map;
        }

        if (Array.isArray(source)) {
            for (let i = 0; i < source.length; i++) {
                const item = source[i];
                if (!item || typeof item !== "object" || typeof item.word !== "string") continue;
                const lower = item.word.trim().toLowerCase();
                if (lower && !map.has(lower)) map.set(lower, item);
            }
            return map;
        }

        if (typeof source === "object") {
            const keys = Object.keys(source);
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                const val = source[k];
                if (val && typeof val === "object") {
                    const lower = String(k || val.word || "").trim().toLowerCase();
                    if (lower && !map.has(lower)) map.set(lower, val);
                }
            }
        }

        return map;
    }

    function lookupVocabById(id, vocabSource) {
        if (id == null) return null;

        if (typeof vocabSource === "function") {
            return vocabSource(id) || vocabSource(Number(id)) || null;
        }
        if (vocabSource instanceof Map) {
            return vocabSource.get(id) || vocabSource.get(Number(id)) || vocabSource.get(String(id)) || null;
        }
        if (Array.isArray(vocabSource)) {
            for (let i = 0; i < vocabSource.length; i++) {
                const item = vocabSource[i];
                if (item && (item.id === id || Number(item.id) === Number(id))) {
                    return item;
                }
            }
            return null;
        }
        if (vocabSource && typeof vocabSource === "object") {
            return vocabSource[id] || vocabSource[String(id)] || null;
        }
        return null;
    }

    function getRuntimeVocabById(id) {
        if (hooks && typeof hooks.getVocabById === "function") {
            const found = hooks.getVocabById(id);
            if (found) return found;
        }
        const all = hooks && typeof hooks.getAllVocab === "function" ? hooks.getAllVocab() : [];
        return lookupVocabById(id, all);
    }

    function getRuntimeVocabMapByLower() {
        const all = hooks && typeof hooks.getAllVocab === "function" ? hooks.getAllVocab() : [];
        return buildVocabLookupByLower(all);
    }

    function normalizeCustomItem(raw, fallbackIdx) {
        if (!raw || typeof raw !== "object") return null;
        const word = clampText(raw.word, MAX_WORD_LENGTH);
        if (!word) return null;

        const pos = clampText(raw.pos, MAX_POS_LENGTH) || "n";
        const ipa = clampText(raw.ipa, MAX_IPA_LENGTH);
        const meaning = clampText(raw.meaning, MAX_MEANING_LENGTH) || "(Chưa có nghĩa)";
        let example = clampText(raw.example, MAX_EXAMPLE_LENGTH);

        const examples = [];
        if (Array.isArray(raw.examples)) {
            for (let i = 0; i < raw.examples.length && examples.length < 3; i++) {
                const ex = raw.examples[i];
                if (ex && typeof ex === "object") {
                    const en = clampText(ex.en, MAX_EXAMPLE_LENGTH);
                    const vi = clampText(ex.vi, MAX_EXAMPLE_LENGTH);
                    if (en) examples.push({ en, vi });
                } else if (typeof ex === "string") {
                    const en = clampText(ex, MAX_EXAMPLE_LENGTH);
                    if (en) examples.push({ en, vi: "" });
                }
            }
        }
        if (!example && examples.length > 0) {
            example = examples[0].en;
        } else if (example && examples.length === 0) {
            examples.push({ en: example, vi: "" });
        }

        const id = typeof raw.id === "string" && raw.id.trim()
            ? clampText(raw.id, 64)
            : generateCustomItemId(fallbackIdx);

        return {
            id,
            word,
            pos,
            ipa,
            meaning,
            example,
            examples,
            level: "custom"
        };
    }

    function normalizeDeck(raw) {
        if (!raw || typeof raw !== "object") return null;
        const id = typeof raw.id === "string" && raw.id.trim() ? clampText(raw.id, 64) : generateDeckId();
        const name = clampText(raw.name, MAX_DECK_NAME_LENGTH);
        if (!name) return null;

        const color = sanitizeColor(raw.color);
        const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
            ? Math.floor(Number(raw.updatedAt))
            : Date.now();

        const wordIds = [];
        const seenWordIds = new Set();
        if (Array.isArray(raw.wordIds)) {
            for (let i = 0; i < raw.wordIds.length && wordIds.length < MAX_WORDS_PER_DECK; i++) {
                const num = Number(raw.wordIds[i]);
                if (!Number.isInteger(num) || num <= 0) continue;
                if (seenWordIds.has(num)) continue;
                seenWordIds.add(num);
                wordIds.push(num);
            }
        }

        const customItems = [];
        const seenCustomWords = new Set();
        const remainingSlots = MAX_WORDS_PER_DECK - wordIds.length;
        if (Array.isArray(raw.customItems) && remainingSlots > 0) {
            for (let i = 0; i < raw.customItems.length && customItems.length < remainingSlots; i++) {
                const item = normalizeCustomItem(raw.customItems[i], i);
                if (!item) continue;
                const lower = item.word.toLowerCase();
                if (seenCustomWords.has(lower)) continue;
                seenCustomWords.add(lower);
                customItems.push(item);
            }
        }

        return {
            id,
            name,
            color,
            wordIds,
            customItems,
            updatedAt
        };
    }

    // =====================================================
    // Pure Testable Functions: Quick-Paste / CSV Parse & Export
    // =====================================================

    function parseCsvRow(line) {
        const fields = [];
        let current = "";
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (line[i + 1] === '"') {
                        current += '"';
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    current += ch;
                }
            } else if (ch === '"') {
                inQuotes = true;
            } else if (ch === ",") {
                fields.push(current.trim());
                current = "";
            } else {
                current += ch;
            }
        }
        fields.push(current.trim());
        return fields;
    }

    function isIpaLike(str) {
        const s = String(str || "").trim();
        return s.length >= 2 && ((s.startsWith("/") && s.endsWith("/")) || (s.startsWith("[") && s.endsWith("]")));
    }

    function isHeaderRow(parts) {
        if (!Array.isArray(parts) || parts.length < 2) return false;
        const first = String(parts[0] || "").trim().toLowerCase();
        const second = String(parts[1] || "").trim().toLowerCase();
        return HEADER_FIRST_CELLS.has(first) && HEADER_SECOND_CELLS.has(second);
    }

    function parseStructuredParts(parts) {
        const clean = parts.map((p) => String(p == null ? "" : p).trim());
        if (!clean.length || !clean[0]) return null;

        const word = clean[0];
        let pos = "";
        let ipa = "";
        let meaning = "";
        let example = "";

        if (clean.length === 1) {
            return { word, pos, ipa, meaning, example };
        }

        if (clean.length === 2) {
            meaning = clean[1];
            return { word, pos, ipa, meaning, example };
        }

        if (clean.length === 3) {
            if (POS_LIKE_RE.test(clean[1])) {
                pos = clean[1];
                meaning = clean[2];
            } else if (isIpaLike(clean[1])) {
                ipa = clean[1];
                meaning = clean[2];
            } else {
                meaning = clean[1];
                example = clean[2];
            }
            return { word, pos, ipa, meaning, example };
        }

        if (clean.length === 4) {
            // word | pos | meaning | example  OR  word | pos | ipa | meaning
            pos = clean[1];
            if (isIpaLike(clean[2])) {
                ipa = clean[2];
                meaning = clean[3];
            } else {
                meaning = clean[2];
                example = clean[3];
            }
            return { word, pos, ipa, meaning, example };
        }

        // 5+ columns: word, pos, ipa, meaning, example
        pos = clean[1];
        if (isIpaLike(clean[2]) || clean[2] === "") {
            ipa = clean[2];
            meaning = clean[3];
            example = clean.slice(4).join(", ");
        } else {
            meaning = clean[2];
            example = clean[3];
        }
        return { word, pos, ipa, meaning, example };
    }

    function parseSingleInputLine(rawLine) {
        const line = String(rawLine || "").trim();
        if (!line || line.startsWith("#")) return null;

        // 1. Pipe-delimited: word | pos | meaning | example
        if (line.includes("|")) {
            const parts = line.split("|").map((s) => s.trim());
            if (isHeaderRow(parts)) return null;
            return parseStructuredParts(parts);
        }

        // 2. Tab-delimited (copied from Excel / Google Sheets / Quizlet)
        if (line.includes("\t")) {
            const parts = line.split("\t").map((s) => s.trim());
            if (isHeaderRow(parts)) return null;
            return parseStructuredParts(parts);
        }

        // 3. Dash-delimited: word - meaning (requires spacing around dash so hyphenated words stay intact,
        // and excludes commas/leading quotes so CSV rows with " - " inside meaning/example still parse as CSV)
        const dashMatch = !line.startsWith('"') ? line.match(/^([^,]+?)\s+[-–—]\s+(.+)$/) : null;
        if (dashMatch) {
            const left = dashMatch[1].trim();
            const right = dashMatch[2].trim();
            // Optional inline POS like "reimburse (v) - hoàn tiền"
            const posInLeft = left.match(/^(.+?)\s*\(([a-z/.,\s]{1,12})\)\s*$/i);
            if (posInLeft) {
                return {
                    word: posInLeft[1].trim(),
                    pos: posInLeft[2].trim(),
                    ipa: "",
                    meaning: right,
                    example: ""
                };
            }
            return { word: left, pos: "", ipa: "", meaning: right, example: "" };
        }

        // 4. Colon-delimited: word: meaning
        const colonMatch = line.match(/^([^:,]+?)\s*:\s+(.+)$/);
        if (colonMatch && colonMatch[1].trim().length <= MAX_WORD_LENGTH) {
            return {
                word: colonMatch[1].trim(),
                pos: "",
                ipa: "",
                meaning: colonMatch[2].trim(),
                example: ""
            };
        }

        // 5. Comma-delimited (CSV): word, meaning  OR  word, pos, ipa, meaning, example
        if (line.includes(",")) {
            const parts = parseCsvRow(line);
            if (isHeaderRow(parts)) return null;
            return parseStructuredParts(parts);
        }

        // 6. Single word (or word + parenthetical pos)
        const singlePos = line.match(/^(.+?)\s*\(([a-z/.,\s]{1,12})\)\s*$/i);
        if (singlePos) {
            return {
                word: singlePos[1].trim(),
                pos: singlePos[2].trim(),
                ipa: "",
                meaning: "",
                example: ""
            };
        }

        return { word: line, pos: "", ipa: "", meaning: "", example: "" };
    }

    /**
     * Parse quick-paste / CSV lines into matched canonical vocab IDs + custom items,
     * with automatic lookup in vocabByLowerWord and case-insensitive deduplication.
     */
    function parseQuickPasteLines(rawText, vocabByLowerWord) {
        const vocabMap = buildVocabLookupByLower(vocabByLowerWord);
        const lines = String(rawText == null ? "" : rawText).split(/\r?\n|\r/);

        const matchedWordIds = [];
        const matchedWords = [];
        const customItems = [];
        const seenLower = new Set();
        let duplicatesSkipped = 0;
        let invalidLines = 0;

        for (let i = 0; i < lines.length; i++) {
            const trimmedLine = lines[i].trim();
            if (!trimmedLine || trimmedLine.startsWith("#")) continue;

            const parsed = parseSingleInputLine(trimmedLine);
            if (!parsed) continue;

            const word = clampText(parsed.word, MAX_WORD_LENGTH);
            if (!word || !/[a-zA-Z]/.test(word)) {
                invalidLines++;
                continue;
            }

            const lower = word.toLowerCase();
            if (seenLower.has(lower)) {
                duplicatesSkipped++;
                continue;
            }
            seenLower.add(lower);

            const matched = vocabMap.get(lower);
            if (matched && Number.isInteger(Number(matched.id)) && Number(matched.id) > 0) {
                const wordId = Number(matched.id);
                matchedWordIds.push(wordId);
                matchedWords.push(Object.assign({}, matched, { wordId }));
            } else {
                const customItem = normalizeCustomItem({
                    id: generateCustomItemId(i),
                    word,
                    pos: parsed.pos || "n",
                    ipa: parsed.ipa || "",
                    meaning: parsed.meaning || "(Chưa có nghĩa)",
                    example: parsed.example || "",
                    examples: parsed.example ? [{ en: parsed.example, vi: "" }] : []
                }, i);
                if (customItem) {
                    customItems.push(customItem);
                } else {
                    invalidLines++;
                }
            }
        }

        return {
            matchedWordIds,
            matchedWords,
            customItems,
            duplicatesSkipped,
            invalidLines,
            totalParsed: matchedWordIds.length + customItems.length
        };
    }

    function escapeCsvField(val) {
        const str = String(val == null ? "" : val);
        if (/[",\r\n]/.test(str)) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    /**
     * Export a custom deck (both canonical wordIds and customItems) to RFC-4180 CSV.
     */
    function exportDeckToCsv(deck, vocabById) {
        const rows = ["word,pos,ipa,meaning,example"];
        if (!deck || typeof deck !== "object") {
            return rows.join("\n");
        }

        const items = [];
        if (Array.isArray(deck.wordIds)) {
            for (let i = 0; i < deck.wordIds.length; i++) {
                const found = lookupVocabById(deck.wordIds[i], vocabById);
                if (found) items.push(found);
            }
        }
        if (Array.isArray(deck.customItems)) {
            for (let i = 0; i < deck.customItems.length; i++) {
                const ci = deck.customItems[i];
                if (ci && ci.word) items.push(ci);
            }
        }

        for (let i = 0; i < items.length; i++) {
            const w = items[i];
            const primaryExample = w.example
                || (Array.isArray(w.examples) && w.examples[0] && w.examples[0].en)
                || "";
            rows.push([
                escapeCsvField(w.word || ""),
                escapeCsvField(w.pos || ""),
                escapeCsvField(w.ipa || ""),
                escapeCsvField(w.meaning || ""),
                escapeCsvField(primaryExample)
            ].join(","));
        }

        return rows.join("\n");
    }

    // =====================================================
    // Persistence & Sync State Management
    // =====================================================

    function loadLocalState() {
        if (typeof localStorage === "undefined") {
            return { decks: [], deletedIds: [], updatedAt: 0 };
        }
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { decks: [], deletedIds: [], updatedAt: 0 };
            const parsed = JSON.parse(raw);

            if (Array.isArray(parsed)) {
                const decks = parsed.map(normalizeDeck).filter(Boolean).slice(0, MAX_DECKS);
                return { decks, deletedIds: [], updatedAt: Date.now() };
            }

            if (parsed && typeof parsed === "object") {
                const deletedSet = new Set(
                    Array.isArray(parsed.deletedIds)
                        ? parsed.deletedIds.filter((id) => typeof id === "string" && id.trim()).slice(-MAX_DELETED_IDS)
                        : []
                );
                const decks = Array.isArray(parsed.decks)
                    ? parsed.decks.map(normalizeDeck).filter((d) => d && !deletedSet.has(d.id)).slice(0, MAX_DECKS)
                    : [];
                const updatedAt = Number.isFinite(Number(parsed.updatedAt)) ? Number(parsed.updatedAt) : 0;
                return { decks, deletedIds: Array.from(deletedSet), updatedAt };
            }
        } catch {
            // Ignore malformed localStorage data
        }
        return { decks: [], deletedIds: [], updatedAt: 0 };
    }

    function saveLocalState() {
        if (typeof localStorage === "undefined") return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                decks: state.decks,
                deletedIds: state.deletedIds.slice(-MAX_DELETED_IDS),
                updatedAt: state.updatedAt
            }));
        } catch {
            // Ignore quota / private mode errors
        }
    }

    function cloneDeck(deck) {
        return {
            id: deck.id,
            name: deck.name,
            color: deck.color,
            wordIds: deck.wordIds.slice(),
            customItems: deck.customItems.map((ci) => Object.assign({}, ci, {
                examples: Array.isArray(ci.examples) ? ci.examples.map((ex) => Object.assign({}, ex)) : []
            })),
            updatedAt: deck.updatedAt
        };
    }

    function getStateForSync() {
        return {
            decks: state.decks.map(cloneDeck),
            deletedIds: state.deletedIds.slice(-MAX_DELETED_IDS),
            updatedAt: state.updatedAt
        };
    }

    function applyCloudState(cloudDecks) {
        if (cloudDecks == null) return getStateForSync();

        let incomingDecks = [];
        let incomingDeleted = [];
        let incomingUpdatedAt = 0;

        if (Array.isArray(cloudDecks)) {
            incomingDecks = cloudDecks;
        } else if (typeof cloudDecks === "object") {
            if (Array.isArray(cloudDecks.decks)) incomingDecks = cloudDecks.decks;
            if (Array.isArray(cloudDecks.deletedIds)) incomingDeleted = cloudDecks.deletedIds;
            if (Number.isFinite(Number(cloudDecks.updatedAt))) incomingUpdatedAt = Number(cloudDecks.updatedAt);
        } else {
            return getStateForSync();
        }

        const deletedSet = new Set(state.deletedIds);
        for (let i = 0; i < incomingDeleted.length; i++) {
            const id = incomingDeleted[i];
            if (typeof id === "string" && id.trim()) {
                deletedSet.add(id.trim());
            }
        }

        const mergedById = new Map();

        // Add local non-deleted decks
        for (let i = 0; i < state.decks.length; i++) {
            const localDeck = state.decks[i];
            if (!deletedSet.has(localDeck.id)) {
                mergedById.set(localDeck.id, cloneDeck(localDeck));
            }
        }

        // Merge cloud non-deleted decks (latest updatedAt wins)
        for (let i = 0; i < incomingDecks.length; i++) {
            const cloudDeck = normalizeDeck(incomingDecks[i]);
            if (!cloudDeck || deletedSet.has(cloudDeck.id)) continue;

            const existing = mergedById.get(cloudDeck.id);
            if (!existing || cloudDeck.updatedAt >= existing.updatedAt) {
                mergedById.set(cloudDeck.id, cloudDeck);
            }
        }

        const mergedList = Array.from(mergedById.values())
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, MAX_DECKS);

        state = {
            decks: mergedList,
            deletedIds: Array.from(deletedSet).slice(-MAX_DELETED_IDS),
            updatedAt: Math.max(state.updatedAt, incomingUpdatedAt, Date.now())
        };

        saveLocalState();
        if (mountedContainerEl) {
            renderDecksPanel(mountedContainerEl);
        }
        return getStateForSync();
    }

    function clearLocalState() {
        state = { decks: [], deletedIds: [], updatedAt: 0 };
        expandedDrawerState = {};
        if (typeof localStorage !== "undefined") {
            try {
                localStorage.removeItem(STORAGE_KEY);
            } catch {
                // Ignore storage errors
            }
        }
        if (mountedContainerEl) {
            renderDecksPanel(mountedContainerEl);
        }
    }

    // =====================================================
    // Deck CRUD & Word Operations
    // =====================================================

    function findDeckIndex(deckId) {
        return state.decks.findIndex((d) => d.id === deckId);
    }

    function getDeckCount(deck) {
        if (!deck) return 0;
        return (deck.wordIds ? deck.wordIds.length : 0) + (deck.customItems ? deck.customItems.length : 0);
    }

    function getDeckExistingLowerWords(deck) {
        const lowerSet = new Set();
        if (!deck) return lowerSet;

        for (let i = 0; i < deck.wordIds.length; i++) {
            const v = getRuntimeVocabById(deck.wordIds[i]);
            if (v && v.word) lowerSet.add(String(v.word).trim().toLowerCase());
        }
        for (let i = 0; i < deck.customItems.length; i++) {
            const ci = deck.customItems[i];
            if (ci && ci.word) lowerSet.add(String(ci.word).trim().toLowerCase());
        }
        return lowerSet;
    }

    function getDecks() {
        return state.decks.map(cloneDeck);
    }

    function getDeckById(deckId) {
        const idx = findDeckIndex(deckId);
        return idx >= 0 ? cloneDeck(state.decks[idx]) : null;
    }

    function getDeckWords(deckId) {
        const idx = findDeckIndex(deckId);
        if (idx < 0) return [];
        const deck = state.decks[idx];
        const resolved = [];

        for (let i = 0; i < deck.wordIds.length; i++) {
            const wid = deck.wordIds[i];
            const found = getRuntimeVocabById(wid);
            if (!found) continue;
            const examples = Array.isArray(found.examples) && found.examples.length > 0
                ? found.examples.map((ex) => ({ en: String(ex.en || ""), vi: String(ex.vi || "") }))
                : (found.example ? [{ en: String(found.example), vi: "" }] : []);

            resolved.push(Object.assign({}, found, {
                examples,
                example: found.example || (examples[0] ? examples[0].en : ""),
                _customDeckItemKey: `wid:${wid}`
            }));
        }

        for (let i = 0; i < deck.customItems.length; i++) {
            const ci = deck.customItems[i];
            const examples = Array.isArray(ci.examples) && ci.examples.length > 0
                ? ci.examples.map((ex) => ({ en: String(ex.en || ""), vi: String(ex.vi || "") }))
                : (ci.example ? [{ en: String(ci.example), vi: "" }] : []);

            resolved.push({
                id: ci.id,
                word: ci.word,
                pos: ci.pos || "n",
                ipa: ci.ipa || "",
                meaning: ci.meaning || "(Chưa có nghĩa)",
                example: ci.example || (examples[0] ? examples[0].en : ""),
                examples,
                level: "custom",
                _customDeckItemKey: `cid:${ci.id}`
            });
        }

        return resolved;
    }

    function isWordInDeck(deck, wordObj) {
        if (!deck || !wordObj) return false;
        const wid = Number(wordObj.id);
        if (Number.isInteger(wid) && wid > 0 && deck.wordIds.includes(wid)) {
            return true;
        }
        const lower = String(wordObj.word || "").trim().toLowerCase();
        if (!lower) return false;
        return getDeckExistingLowerWords(deck).has(lower);
    }

    function createDeck(name, color) {
        const cleanName = clampText(name, MAX_DECK_NAME_LENGTH);
        if (!cleanName) {
            return { ok: false, error: "Vui lòng nhập tên bộ thẻ." };
        }
        if (state.decks.length >= MAX_DECKS) {
            return { ok: false, error: `Bạn đã đạt giới hạn tối đa ${MAX_DECKS} bộ thẻ cá nhân.` };
        }

        const now = Date.now();
        const deck = {
            id: generateDeckId(),
            name: cleanName,
            color: sanitizeColor(color),
            wordIds: [],
            customItems: [],
            updatedAt: now
        };

        state.decks.unshift(deck);
        state.updatedAt = now;
        saveLocalState();
        scheduleCloudSync();

        if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        return { ok: true, deck: cloneDeck(deck) };
    }

    function renameDeck(id, name, color) {
        const idx = findDeckIndex(id);
        if (idx < 0) {
            return { ok: false, error: "Không tìm thấy bộ thẻ." };
        }
        const cleanName = clampText(name, MAX_DECK_NAME_LENGTH);
        if (!cleanName) {
            return { ok: false, error: "Tên bộ thẻ không được để trống." };
        }

        const now = Date.now();
        state.decks[idx].name = cleanName;
        if (color) {
            state.decks[idx].color = sanitizeColor(color);
        }
        state.decks[idx].updatedAt = now;
        state.updatedAt = now;
        saveLocalState();
        scheduleCloudSync();

        if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        return { ok: true, deck: cloneDeck(state.decks[idx]) };
    }

    function deleteDeck(id) {
        const idx = findDeckIndex(id);
        if (idx < 0) {
            return { ok: false, error: "Không tìm thấy bộ thẻ." };
        }

        const now = Date.now();
        state.decks.splice(idx, 1);
        if (!state.deletedIds.includes(id)) {
            state.deletedIds.push(id);
            if (state.deletedIds.length > MAX_DELETED_IDS) {
                state.deletedIds = state.deletedIds.slice(-MAX_DELETED_IDS);
            }
        }
        delete expandedDrawerState[id];
        state.updatedAt = now;
        saveLocalState();
        scheduleCloudSync();

        if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        return { ok: true };
    }

    function addWordToDeck(deckId, wordObj) {
        const idx = findDeckIndex(deckId);
        if (idx < 0) {
            return { ok: false, error: "Không tìm thấy bộ thẻ." };
        }
        if (!wordObj || typeof wordObj !== "object" || !String(wordObj.word || "").trim()) {
            return { ok: false, error: "Dữ liệu từ vựng không hợp lệ." };
        }

        const deck = state.decks[idx];
        if (getDeckCount(deck) >= MAX_WORDS_PER_DECK) {
            return { ok: false, error: `Mỗi bộ thẻ chỉ lưu tối đa ${MAX_WORDS_PER_DECK} từ.` };
        }

        const cleanWord = clampText(wordObj.word, MAX_WORD_LENGTH);
        const lower = cleanWord.toLowerCase();
        const existingLower = getDeckExistingLowerWords(deck);

        // Try matching canonical vocab ID first
        let canonicalId = null;
        const candidateId = Number(wordObj.id);
        if (Number.isInteger(candidateId) && candidateId > 0) {
            const byId = getRuntimeVocabById(candidateId);
            if (byId) canonicalId = candidateId;
        }
        if (canonicalId == null) {
            const vocabMap = getRuntimeVocabMapByLower();
            const matched = vocabMap.get(lower);
            if (matched && Number.isInteger(Number(matched.id)) && Number(matched.id) > 0) {
                canonicalId = Number(matched.id);
            }
        }

        if (canonicalId != null) {
            if (deck.wordIds.includes(canonicalId) || existingLower.has(lower)) {
                return { ok: false, duplicate: true, error: `Từ "${cleanWord}" đã có trong bộ này.` };
            }
            deck.wordIds.push(canonicalId);
        } else {
            if (existingLower.has(lower)) {
                return { ok: false, duplicate: true, error: `Từ "${cleanWord}" đã có trong bộ này.` };
            }
            const customItem = normalizeCustomItem(wordObj, deck.customItems.length);
            if (!customItem) {
                return { ok: false, error: "Không thể thêm từ này." };
            }
            deck.customItems.push(customItem);
        }

        const now = Date.now();
        deck.updatedAt = now;
        state.updatedAt = now;
        saveLocalState();
        scheduleCloudSync();

        if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        return { ok: true, duplicate: false, deck: cloneDeck(deck) };
    }

    function removeWordFromDeck(deckId, itemKey) {
        const idx = findDeckIndex(deckId);
        if (idx < 0) {
            return { ok: false, error: "Không tìm thấy bộ thẻ." };
        }
        const deck = state.decks[idx];
        let removed = false;

        const keyStr = String(itemKey == null ? "" : itemKey).trim();
        if (!keyStr) {
            return { ok: false, error: "Thiếu khóa từ cần xóa." };
        }

        if (keyStr.startsWith("wid:")) {
            const wid = Number(keyStr.slice(4));
            const pos = deck.wordIds.indexOf(wid);
            if (pos >= 0) {
                deck.wordIds.splice(pos, 1);
                removed = true;
            }
        } else if (keyStr.startsWith("cid:")) {
            const cid = keyStr.slice(4);
            const pos = deck.customItems.findIndex((c) => c.id === cid);
            if (pos >= 0) {
                deck.customItems.splice(pos, 1);
                removed = true;
            }
        } else {
            // Match numeric wordId, custom item ID, or lowercase word string
            const asNum = Number(keyStr);
            if (Number.isInteger(asNum) && asNum > 0) {
                const pos = deck.wordIds.indexOf(asNum);
                if (pos >= 0) {
                    deck.wordIds.splice(pos, 1);
                    removed = true;
                }
            }
            if (!removed) {
                const pos = deck.customItems.findIndex((c) => c.id === keyStr);
                if (pos >= 0) {
                    deck.customItems.splice(pos, 1);
                    removed = true;
                }
            }
            if (!removed) {
                const lower = keyStr.toLowerCase();
                const ciPos = deck.customItems.findIndex((c) => c.word.toLowerCase() === lower);
                if (ciPos >= 0) {
                    deck.customItems.splice(ciPos, 1);
                    removed = true;
                } else {
                    const widPos = deck.wordIds.findIndex((wid) => {
                        const v = getRuntimeVocabById(wid);
                        return v && String(v.word || "").trim().toLowerCase() === lower;
                    });
                    if (widPos >= 0) {
                        deck.wordIds.splice(widPos, 1);
                        removed = true;
                    }
                }
            }
        }

        if (!removed) {
            return { ok: false, removed: false, error: "Không tìm thấy từ trong bộ này." };
        }

        const now = Date.now();
        deck.updatedAt = now;
        state.updatedAt = now;
        saveLocalState();
        scheduleCloudSync();

        if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        return { ok: true, removed: true, deck: cloneDeck(deck) };
    }

    function bulkImportToDeck(deckId, rawText) {
        const idx = findDeckIndex(deckId);
        if (idx < 0) {
            return { ok: false, error: "Không tìm thấy bộ thẻ." };
        }

        const deck = state.decks[idx];
        const vocabMap = getRuntimeVocabMapByLower();
        const parsed = parseQuickPasteLines(rawText, vocabMap);

        if (parsed.totalParsed === 0) {
            return {
                ok: false,
                error: "Không tìm thấy dòng từ vựng hợp lệ nào để nhập.",
                addedCount: 0,
                matchedCount: 0,
                customCount: 0,
                duplicatesSkipped: parsed.duplicatesSkipped,
                truncatedByLimit: 0
            };
        }

        const existingLower = getDeckExistingLowerWords(deck);
        const existingIds = new Set(deck.wordIds);
        let duplicatesSkipped = parsed.duplicatesSkipped;
        let matchedCount = 0;
        let customCount = 0;
        let truncatedByLimit = 0;

        for (let i = 0; i < parsed.matchedWords.length; i++) {
            const mw = parsed.matchedWords[i];
            const wid = Number(mw.wordId || mw.id);
            const lower = String(mw.word || "").trim().toLowerCase();
            if (existingIds.has(wid) || existingLower.has(lower)) {
                duplicatesSkipped++;
                continue;
            }
            if (getDeckCount(deck) >= MAX_WORDS_PER_DECK) {
                truncatedByLimit++;
                continue;
            }
            deck.wordIds.push(wid);
            existingIds.add(wid);
            existingLower.add(lower);
            matchedCount++;
        }

        for (let i = 0; i < parsed.customItems.length; i++) {
            const ci = parsed.customItems[i];
            const lower = ci.word.toLowerCase();
            if (existingLower.has(lower)) {
                duplicatesSkipped++;
                continue;
            }
            if (getDeckCount(deck) >= MAX_WORDS_PER_DECK) {
                truncatedByLimit++;
                continue;
            }
            deck.customItems.push(ci);
            existingLower.add(lower);
            customCount++;
        }

        const addedCount = matchedCount + customCount;
        if (addedCount > 0) {
            const now = Date.now();
            deck.updatedAt = now;
            state.updatedAt = now;
            saveLocalState();
            scheduleCloudSync();
            if (mountedContainerEl) renderDecksPanel(mountedContainerEl);
        }

        return {
            ok: true,
            addedCount,
            matchedCount,
            customCount,
            duplicatesSkipped,
            truncatedByLimit,
            deck: cloneDeck(deck)
        };
    }

    // =====================================================
    // UI Rendering (Strict textContent — Zero Raw HTML)
    // =====================================================

    function triggerCsvDownload(deck) {
        if (typeof document === "undefined" || typeof Blob === "undefined") return;
        const vocabLookup = (id) => getRuntimeVocabById(id);
        const csvContent = "\uFEFF" + exportDeckToCsv(deck, vocabLookup);
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);

        const safeName = String(deck.name || "custom-deck")
            .toLowerCase()
            .replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+/gi, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40) || "custom-deck";

        const a = document.createElement("a");
        a.href = url;
        a.download = `${safeName}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function makeButton(label, className, onClick, ariaLabel) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = className;
        btn.textContent = label;
        if (ariaLabel) btn.setAttribute("aria-label", ariaLabel);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            onClick(e);
        });
        return btn;
    }

    function buildColorPicker(selectedColor, onChange) {
        const wrap = document.createElement("div");
        wrap.className = "custom-deck-colors";
        wrap.setAttribute("role", "radiogroup");
        wrap.setAttribute("aria-label", "Chọn màu bộ thẻ");

        for (let i = 0; i < DECK_COLORS.length; i++) {
            const color = DECK_COLORS[i];
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = "custom-deck-color-dot" + (color === selectedColor ? " is-selected" : "");
            dot.style.backgroundColor = color;
            dot.setAttribute("aria-label", `Chọn màu ${color}`);
            dot.setAttribute("aria-checked", String(color === selectedColor));
            dot.addEventListener("click", (e) => {
                e.stopPropagation();
                const allDots = wrap.querySelectorAll(".custom-deck-color-dot");
                for (let j = 0; j < allDots.length; j++) {
                    allDots[j].classList.remove("is-selected");
                    allDots[j].setAttribute("aria-checked", "false");
                }
                dot.classList.add("is-selected");
                dot.setAttribute("aria-checked", "true");
                onChange(color);
            });
            wrap.appendChild(dot);
        }
        return wrap;
    }

    function renderDeckDrawer(deck, container) {
        const mode = expandedDrawerState[deck.id];
        if (!mode) return;

        const drawer = document.createElement("div");
        drawer.className = "custom-deck-drawer";

        if (mode === "paste") {
            const hint = document.createElement("p");
            hint.className = "custom-deck-drawer-hint";
            hint.textContent = "Dán mỗi dòng 1 từ: word - nghĩa | hoặc word | pos | nghĩa | ví dụ | hoặc chỉ gõ tên từ (tự khớp kho 2.240+ từ để lấy IPA & ví dụ).";
            drawer.appendChild(hint);

            const textarea = document.createElement("textarea");
            textarea.className = "custom-deck-paste-input";
            textarea.rows = 5;
            textarea.placeholder = "reimburse - hoàn tiền\nschedule\nnegotiate | v | đàm phán | We will negotiate the contract tomorrow.";
            drawer.appendChild(textarea);

            const actions = document.createElement("div");
            actions.className = "custom-deck-drawer-actions";

            actions.appendChild(makeButton("Nhập vào bộ", "btn-primary btn-sm", () => {
                const res = bulkImportToDeck(deck.id, textarea.value);
                if (!res.ok) {
                    notifyToast(res.error);
                    return;
                }
                const parts = [`Đã thêm ${res.addedCount} từ`];
                if (res.matchedCount > 0) parts.push(`(${res.matchedCount} từ tự khớp kho sẵn)`);
                if (res.duplicatesSkipped > 0) parts.push(`bỏ qua ${res.duplicatesSkipped} từ trùng`);
                if (res.truncatedByLimit > 0) parts.push(`vượt giới hạn ${MAX_WORDS_PER_DECK} từ`);
                notifyToast(parts.join(" • "));
                expandedDrawerState[deck.id] = null;
                renderDecksPanel(container);
            }));

            actions.appendChild(makeButton("Đóng", "btn-secondary btn-sm", () => {
                expandedDrawerState[deck.id] = null;
                renderDecksPanel(container);
            }));
            drawer.appendChild(actions);
        } else if (mode === "words") {
            const words = getDeckWords(deck.id);
            if (words.length === 0) {
                const empty = document.createElement("p");
                empty.className = "custom-deck-drawer-hint";
                empty.textContent = "Bộ thẻ chưa có từ nào. Hãy bấm Dán nhanh, Nhập CSV hoặc nút Lưu vào bộ trên Flashcard.";
                drawer.appendChild(empty);
            } else {
                const list = document.createElement("div");
                list.className = "custom-deck-words-list";

                for (let i = 0; i < words.length; i++) {
                    const w = words[i];
                    const row = document.createElement("div");
                    row.className = "custom-deck-word-row";

                    const info = document.createElement("div");
                    info.className = "custom-deck-word-info";

                    const mainLine = document.createElement("div");
                    mainLine.className = "custom-deck-word-main";
                    const wordStrong = document.createElement("strong");
                    wordStrong.textContent = w.word;
                    mainLine.appendChild(wordStrong);
                    if (w.pos) {
                        const posSpan = document.createElement("span");
                        posSpan.className = "custom-deck-word-pos";
                        posSpan.textContent = ` (${w.pos})`;
                        mainLine.appendChild(posSpan);
                    }
                    if (w.ipa) {
                        const ipaSpan = document.createElement("span");
                        ipaSpan.className = "custom-deck-word-ipa";
                        ipaSpan.textContent = ` ${w.ipa}`;
                        mainLine.appendChild(ipaSpan);
                    }
                    info.appendChild(mainLine);

                    const meaningEl = document.createElement("div");
                    meaningEl.className = "custom-deck-word-meaning";
                    meaningEl.textContent = w.meaning;
                    info.appendChild(meaningEl);

                    row.appendChild(info);
                    row.appendChild(makeButton("✕", "custom-deck-word-del", () => {
                        const res = removeWordFromDeck(deck.id, w._customDeckItemKey);
                        if (res.ok) {
                            notifyToast(`Đã xóa "${w.word}" khỏi bộ "${deck.name}"`);
                        }
                    }, `Xóa ${w.word}`));
                    list.appendChild(row);
                }
                drawer.appendChild(list);
            }
        } else if (mode === "rename") {
            let nextColor = deck.color;
            const input = document.createElement("input");
            input.type = "text";
            input.className = "custom-deck-name-input";
            input.maxLength = MAX_DECK_NAME_LENGTH;
            input.value = deck.name;
            drawer.appendChild(input);

            drawer.appendChild(buildColorPicker(nextColor, (c) => {
                nextColor = c;
            }));

            const actions = document.createElement("div");
            actions.className = "custom-deck-drawer-actions";
            actions.appendChild(makeButton("Lưu tên", "btn-primary btn-sm", () => {
                const res = renameDeck(deck.id, input.value, nextColor);
                if (!res.ok) {
                    notifyToast(res.error);
                    return;
                }
                expandedDrawerState[deck.id] = null;
                notifyToast("Đã cập nhật bộ thẻ.");
                renderDecksPanel(container);
            }));
            actions.appendChild(makeButton("Hủy", "btn-secondary btn-sm", () => {
                expandedDrawerState[deck.id] = null;
                renderDecksPanel(container);
            }));
            drawer.appendChild(actions);
        } else if (mode === "confirmDelete") {
            const warn = document.createElement("p");
            warn.className = "custom-deck-drawer-warn";
            warn.textContent = `Bạn có chắc muốn xóa bộ "${deck.name}" (${getDeckCount(deck)} từ)? Hành động này không thể hoàn tác.`;
            drawer.appendChild(warn);

            const actions = document.createElement("div");
            actions.className = "custom-deck-drawer-actions";
            actions.appendChild(makeButton("Xác nhận xóa", "btn-danger btn-sm", () => {
                const deletedName = deck.name;
                const res = deleteDeck(deck.id);
                if (res.ok) {
                    notifyToast(`Đã xóa bộ "${deletedName}".`);
                }
            }));
            actions.appendChild(makeButton("Hủy", "btn-secondary btn-sm", () => {
                expandedDrawerState[deck.id] = null;
                renderDecksPanel(container);
            }));
            drawer.appendChild(actions);
        }

        return drawer;
    }

    function renderDecksPanel(targetEl) {
        const container = targetEl || mountedContainerEl || hooks.containerEl;
        if (!container || typeof document === "undefined") return;
        mountedContainerEl = container;

        container.textContent = "";

        const rootWrap = document.createElement("div");
        rootWrap.className = "custom-decks-panel";

        // 1. Header & Create Deck Form
        const createBox = document.createElement("form");
        createBox.className = "custom-deck-create-form";
        let chosenColor = DECK_COLORS[state.decks.length % DECK_COLORS.length];

        const topRow = document.createElement("div");
        topRow.className = "custom-deck-create-row";

        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.className = "custom-deck-name-input";
        nameInput.maxLength = MAX_DECK_NAME_LENGTH;
        nameInput.placeholder = "Tên bộ từ mới (vd: Từ mới đề ETS 2024)";
        nameInput.setAttribute("aria-label", "Tên bộ từ mới");
        topRow.appendChild(nameInput);

        const createBtn = document.createElement("button");
        createBtn.type = "submit";
        createBtn.className = "btn-primary btn-sm";
        createBtn.textContent = "+ Tạo bộ";
        topRow.appendChild(createBtn);

        createBox.appendChild(topRow);

        const metaRow = document.createElement("div");
        metaRow.className = "custom-deck-create-meta";
        metaRow.appendChild(buildColorPicker(chosenColor, (c) => {
            chosenColor = c;
        }));

        const counterEl = document.createElement("span");
        counterEl.className = "custom-deck-limit-badge";
        counterEl.textContent = `${state.decks.length}/${MAX_DECKS} bộ`;
        metaRow.appendChild(counterEl);

        createBox.appendChild(metaRow);

        createBox.addEventListener("submit", (e) => {
            e.preventDefault();
            const res = createDeck(nameInput.value, chosenColor);
            if (!res.ok) {
                notifyToast(res.error);
                nameInput.focus();
                return;
            }
            nameInput.value = "";
            notifyToast(`Đã tạo bộ "${res.deck.name}".`);
        });

        rootWrap.appendChild(createBox);

        // 2. Deck List
        const listWrap = document.createElement("div");
        listWrap.className = "custom-decks-list";

        if (state.decks.length === 0) {
            const emptyState = document.createElement("div");
            emptyState.className = "custom-decks-empty";
            emptyState.textContent = "Chưa có bộ từ cá nhân nào. Tạo bộ mới phía trên hoặc bấm nút Lưu vào bộ ngay trên Flashcard nhé!";
            listWrap.appendChild(emptyState);
        } else {
            for (let i = 0; i < state.decks.length; i++) {
                const deck = state.decks[i];
                const wordCount = getDeckCount(deck);

                const card = document.createElement("div");
                card.className = "custom-deck-card";
                card.style.borderLeftColor = deck.color;

                const header = document.createElement("div");
                header.className = "custom-deck-card-header";

                const titleWrap = document.createElement("div");
                titleWrap.className = "custom-deck-title-wrap";

                const colorDot = document.createElement("span");
                colorDot.className = "custom-deck-swatch";
                colorDot.style.backgroundColor = deck.color;
                titleWrap.appendChild(colorDot);

                const titleEl = document.createElement("h4");
                titleEl.className = "custom-deck-title";
                titleEl.textContent = deck.name;
                titleWrap.appendChild(titleEl);

                const countBadge = document.createElement("span");
                countBadge.className = "custom-deck-count";
                countBadge.textContent = `${wordCount}/${MAX_WORDS_PER_DECK} từ`;
                titleWrap.appendChild(countBadge);

                header.appendChild(titleWrap);
                card.appendChild(header);

                // Primary study actions
                const actionsRow = document.createElement("div");
                actionsRow.className = "custom-deck-actions";

                const studyBtn = makeButton("📖 Học Flashcard", "btn-primary btn-xs", () => {
                    const words = getDeckWords(deck.id);
                    if (words.length === 0) {
                        notifyToast("Bộ thẻ đang trống. Hãy thêm ít nhất 1 từ trước nhé!");
                        return;
                    }
                    if (hooks && typeof hooks.onStartDeckStudy === "function") {
                        hooks.onStartDeckStudy(deck.id, words, cloneDeck(deck));
                    }
                });
                actionsRow.appendChild(studyBtn);

                const quizBtn = makeButton("⚡ Làm Quiz", "btn-secondary btn-xs", () => {
                    const words = getDeckWords(deck.id);
                    if (words.length === 0) {
                        notifyToast("Bộ thẻ đang trống. Hãy thêm ít nhất 1 từ để làm bài test!");
                        return;
                    }
                    if (hooks && typeof hooks.onStartDeckQuiz === "function") {
                        hooks.onStartDeckQuiz(deck.id, words, cloneDeck(deck));
                    }
                });
                actionsRow.appendChild(quizBtn);

                actionsRow.appendChild(makeButton("📋 Dán nhanh", "btn-ghost btn-xs", () => {
                    expandedDrawerState[deck.id] = expandedDrawerState[deck.id] === "paste" ? null : "paste";
                    renderDecksPanel(container);
                }));

                // Hidden CSV file input
                const fileInput = document.createElement("input");
                fileInput.type = "file";
                fileInput.accept = ".csv,.txt,text/csv,text/plain";
                fileInput.className = "hidden";
                fileInput.addEventListener("change", () => {
                    const file = fileInput.files && fileInput.files[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                        const text = typeof reader.result === "string" ? reader.result : "";
                        const res = bulkImportToDeck(deck.id, text);
                        if (!res.ok) {
                            notifyToast(res.error);
                        } else {
                            const msg = `Nhập CSV xong: +${res.addedCount} từ`
                                + (res.duplicatesSkipped ? ` (bỏ qua ${res.duplicatesSkipped} trùng)` : "");
                            notifyToast(msg);
                        }
                        fileInput.value = "";
                    };
                    reader.onerror = () => {
                        notifyToast("Không thể đọc file CSV. Vui lòng thử lại.");
                        fileInput.value = "";
                    };
                    reader.readAsText(file, "UTF-8");
                });
                card.appendChild(fileInput);

                actionsRow.appendChild(makeButton("📥 Nhập CSV", "btn-ghost btn-xs", () => {
                    fileInput.click();
                }));

                actionsRow.appendChild(makeButton("📤 Xuất CSV", "btn-ghost btn-xs", () => {
                    if (wordCount === 0) {
                        notifyToast("Bộ thẻ chưa có từ để xuất CSV.");
                        return;
                    }
                    triggerCsvDownload(deck);
                    notifyToast(`Đã xuất CSV bộ "${deck.name}".`);
                }));

                actionsRow.appendChild(makeButton(`👁️ Xem (${wordCount})`, "btn-ghost btn-xs", () => {
                    expandedDrawerState[deck.id] = expandedDrawerState[deck.id] === "words" ? null : "words";
                    renderDecksPanel(container);
                }));

                actionsRow.appendChild(makeButton("✏️ Sửa", "btn-ghost btn-xs", () => {
                    expandedDrawerState[deck.id] = expandedDrawerState[deck.id] === "rename" ? null : "rename";
                    renderDecksPanel(container);
                }));

                actionsRow.appendChild(makeButton("🗑️ Xóa", "btn-ghost btn-xs custom-deck-del-btn", () => {
                    expandedDrawerState[deck.id] = expandedDrawerState[deck.id] === "confirmDelete" ? null : "confirmDelete";
                    renderDecksPanel(container);
                }));

                card.appendChild(actionsRow);

                const drawer = renderDeckDrawer(deck, container);
                if (drawer) card.appendChild(drawer);

                listWrap.appendChild(card);
            }
        }

        rootWrap.appendChild(listWrap);
        container.appendChild(rootWrap);
    }

    function closeQuickSavePopover() {
        if (popoverBackdropEl && popoverBackdropEl.parentNode) {
            popoverBackdropEl.parentNode.removeChild(popoverBackdropEl);
        }
        popoverBackdropEl = null;
    }

    function openQuickSavePopover(wordObj) {
        if (typeof document === "undefined" || !wordObj || !wordObj.word) return;
        closeQuickSavePopover();

        const backdrop = document.createElement("div");
        backdrop.className = "modal-backdrop custom-deck-popover-backdrop";
        backdrop.setAttribute("role", "dialog");
        backdrop.setAttribute("aria-modal", "true");
        backdrop.setAttribute("aria-label", "Lưu từ vào bộ cá nhân");

        backdrop.addEventListener("click", (e) => {
            e.stopPropagation();
            if (e.target === backdrop) closeQuickSavePopover();
        });

        const dialog = document.createElement("div");
        dialog.className = "modal-card custom-deck-popover-card";
        dialog.addEventListener("click", (e) => e.stopPropagation());

        const header = document.createElement("div");
        header.className = "modal-header";

        const titleBlock = document.createElement("div");
        const title = document.createElement("h3");
        title.textContent = "Lưu vào Bộ từ cá nhân";
        titleBlock.appendChild(title);

        const sub = document.createElement("p");
        sub.className = "modal-sub";
        sub.textContent = wordObj.meaning ? `${wordObj.word} — ${wordObj.meaning}` : String(wordObj.word);
        titleBlock.appendChild(sub);

        header.appendChild(titleBlock);
        header.appendChild(makeButton("✕", "icon-btn", closeQuickSavePopover, "Đóng"));
        dialog.appendChild(header);

        const listEl = document.createElement("div");
        listEl.className = "custom-deck-popover-list";

        function renderPopoverList() {
            listEl.textContent = "";
            if (state.decks.length === 0) {
                const empty = document.createElement("p");
                empty.className = "custom-deck-drawer-hint";
                empty.textContent = "Bạn chưa có bộ từ nào. Tạo nhanh một bộ ngay bên dưới nhé!";
                listEl.appendChild(empty);
                return;
            }

            for (let i = 0; i < state.decks.length; i++) {
                const deck = state.decks[i];
                const saved = isWordInDeck(deck, wordObj);

                const itemBtn = document.createElement("button");
                itemBtn.type = "button";
                itemBtn.className = "custom-deck-popover-item" + (saved ? " is-saved" : "");

                const left = document.createElement("span");
                left.className = "custom-deck-popover-left";

                const dot = document.createElement("span");
                dot.className = "custom-deck-swatch";
                dot.style.backgroundColor = deck.color;
                left.appendChild(dot);

                const nameSpan = document.createElement("span");
                nameSpan.className = "custom-deck-popover-name";
                nameSpan.textContent = deck.name;
                left.appendChild(nameSpan);

                itemBtn.appendChild(left);

                const statusSpan = document.createElement("span");
                statusSpan.className = "custom-deck-popover-status";
                statusSpan.textContent = saved ? "✓ Đã lưu" : `+ Lưu (${getDeckCount(deck)})`;
                itemBtn.appendChild(statusSpan);

                itemBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (saved) {
                        const removeKey = Number.isInteger(Number(wordObj.id)) && Number(wordObj.id) > 0
                            ? `wid:${Number(wordObj.id)}`
                            : String(wordObj.word);
                        const res = removeWordFromDeck(deck.id, removeKey);
                        if (res.ok) {
                            notifyToast(`Đã gỡ "${wordObj.word}" khỏi "${deck.name}".`);
                        }
                    } else {
                        const res = addWordToDeck(deck.id, wordObj);
                        if (res.ok) {
                            notifyToast(`Đã lưu "${wordObj.word}" vào "${deck.name}"!`);
                        } else {
                            notifyToast(res.error);
                        }
                    }
                    renderPopoverList();
                });

                listEl.appendChild(itemBtn);
            }
        }

        renderPopoverList();
        dialog.appendChild(listEl);

        // Quick-create deck and save immediately
        const quickForm = document.createElement("form");
        quickForm.className = "custom-deck-popover-create";

        const quickInput = document.createElement("input");
        quickInput.type = "text";
        quickInput.className = "custom-deck-name-input";
        quickInput.maxLength = MAX_DECK_NAME_LENGTH;
        quickInput.placeholder = "Hoặc tạo bộ mới & lưu ngay...";
        quickInput.setAttribute("aria-label", "Tên bộ thẻ mới");
        quickForm.appendChild(quickInput);

        const quickSubmit = document.createElement("button");
        quickSubmit.type = "submit";
        quickSubmit.className = "btn-primary btn-sm";
        quickSubmit.textContent = "+ Tạo & Lưu";
        quickForm.appendChild(quickSubmit);

        quickForm.addEventListener("submit", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const created = createDeck(quickInput.value, DECK_COLORS[state.decks.length % DECK_COLORS.length]);
            if (!created.ok) {
                notifyToast(created.error);
                quickInput.focus();
                return;
            }
            const added = addWordToDeck(created.deck.id, wordObj);
            if (added.ok) {
                notifyToast(`Đã tạo "${created.deck.name}" và lưu "${wordObj.word}"!`);
            }
            quickInput.value = "";
            renderPopoverList();
        });

        dialog.appendChild(quickForm);
        backdrop.appendChild(dialog);
        document.body.appendChild(backdrop);
        popoverBackdropEl = backdrop;

        if (!popoverEscBound) {
            popoverEscBound = true;
            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape" && popoverBackdropEl) {
                    e.preventDefault();
                    closeQuickSavePopover();
                }
            });
        }
    }

    function init(customHooks) {
        if (customHooks && typeof customHooks === "object") {
            hooks = Object.assign({}, hooks, customHooks);
        }
        state = loadLocalState();
        if (hooks.containerEl) {
            renderDecksPanel(hooks.containerEl);
        }
    }

    // Initialize in-memory state from localStorage if running in browser
    if (typeof localStorage !== "undefined") {
        state = loadLocalState();
    }

    return {
        STORAGE_KEY,
        MAX_DECKS,
        MAX_WORDS_PER_DECK,
        MAX_DECK_NAME_LENGTH,
        DECK_COLORS,
        parseQuickPasteLines,
        exportDeckToCsv,
        init,
        getDecks,
        getDeckById,
        getDeckWords,
        createDeck,
        renameDeck,
        deleteDeck,
        addWordToDeck,
        removeWordFromDeck,
        bulkImportToDeck,
        renderDecksPanel,
        openQuickSavePopover,
        closeQuickSavePopover,
        getStateForSync,
        applyCloudState,
        clearLocalState
    };
});
