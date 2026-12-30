(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.ToeicTopics = api;
    }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function () {
    "use strict";

    /**
     * Canonical 12 TOEIC workplace topics.
     * Slugs are synchronized across data/vocab.json, PostgreSQL, API, Study App, and Admin Portal.
     */
    const TOPIC_CATALOG = Object.freeze([
        Object.freeze({ slug: "office",        label: "Văn phòng & Hành chính",  shortLabel: "Văn phòng",  icon: "🗂️" }),
        Object.freeze({ slug: "hr",            label: "Nhân sự & Tuyển dụng",    shortLabel: "Nhân sự",    icon: "👥" }),
        Object.freeze({ slug: "finance",       label: "Tài chính & Kế toán",     shortLabel: "Tài chính",  icon: "💰" }),
        Object.freeze({ slug: "marketing",     label: "Marketing & Bán hàng",    shortLabel: "Marketing",  icon: "📣" }),
        Object.freeze({ slug: "contracts",     label: "Hợp đồng & Pháp lý",      shortLabel: "Hợp đồng",   icon: "⚖️" }),
        Object.freeze({ slug: "logistics",     label: "Vận chuyển & Kho bãi",    shortLabel: "Vận chuyển", icon: "📦" }),
        Object.freeze({ slug: "travel",        label: "Du lịch & Khách sạn",     shortLabel: "Du lịch",    icon: "✈️" }),
        Object.freeze({ slug: "dining",        label: "Nhà hàng & Mua sắm",      shortLabel: "Ẩm thực",    icon: "🍽️" }),
        Object.freeze({ slug: "tech",          label: "Công nghệ & CNTT",        shortLabel: "Công nghệ",  icon: "💻" }),
        Object.freeze({ slug: "manufacturing", label: "Sản xuất & Kỹ thuật",     shortLabel: "Sản xuất",   icon: "⚙️" }),
        Object.freeze({ slug: "corporate",     label: "Chiến lược & Quản trị",   shortLabel: "Quản trị",   icon: "🏢" }),
        Object.freeze({ slug: "grammar",       label: "Từ nối & Part 5",         shortLabel: "Part 5",     icon: "🔗" })
    ]);

    const VALID_TOPIC_SLUGS = new Set(TOPIC_CATALOG.map((item) => item.slug));

    const TOPIC_BY_SLUG = new Map(TOPIC_CATALOG.map((item) => [item.slug, item]));

    function normalizeTopicSlug(slug) {
        const clean = String(slug || "").trim().toLowerCase();
        return VALID_TOPIC_SLUGS.has(clean) ? clean : "office";
    }

    function getTopicMeta(slug) {
        const clean = String(slug || "").trim().toLowerCase();
        return TOPIC_BY_SLUG.get(clean) || null;
    }

    function isWordMastered(word, progressMap) {
        if (!word || !progressMap || typeof progressMap !== "object") return false;
        const val = progressMap[word.id];
        return val === "easy" || val === "known" || val === "mastered" || val === true;
    }

    /**
     * Compute word count, mastered count, and mastery percentage per topic (plus overall "all").
     * @param {Array<object>} allVocab
     * @param {Record<string|number, string|boolean>} [progressMap]
     * @returns {Record<string, { slug: string, label: string, shortLabel: string, icon: string, total: number, mastered: number, percent: number }>}
     */
    function getTopicStats(allVocab, progressMap) {
        const list = Array.isArray(allVocab) ? allVocab : [];
        const progress = progressMap && typeof progressMap === "object" ? progressMap : {};

        const stats = {
            all: {
                slug: "all",
                label: "Tất cả chủ đề",
                shortLabel: "Tất cả",
                icon: "📚",
                total: 0,
                mastered: 0,
                percent: 0
            }
        };

        for (let i = 0; i < TOPIC_CATALOG.length; i++) {
            const meta = TOPIC_CATALOG[i];
            stats[meta.slug] = {
                slug: meta.slug,
                label: meta.label,
                shortLabel: meta.shortLabel,
                icon: meta.icon,
                total: 0,
                mastered: 0,
                percent: 0
            };
        }

        for (let i = 0; i < list.length; i++) {
            const word = list[i];
            if (!word) continue;
            const slug = normalizeTopicSlug(word.topic);
            const bucket = stats[slug];
            const mastered = isWordMastered(word, progress);

            stats.all.total += 1;
            if (mastered) stats.all.mastered += 1;

            if (bucket) {
                bucket.total += 1;
                if (mastered) bucket.mastered += 1;
            }
        }

        const keys = Object.keys(stats);
        for (let i = 0; i < keys.length; i++) {
            const entry = stats[keys[i]];
            entry.percent = entry.total > 0 ? Math.round((entry.mastered / entry.total) * 100) : 0;
        }

        return stats;
    }

    /**
     * Filter vocabulary by topic slug and optional TOEIC band.
     * Supports:
     * - topicSlug = "all" / "" / null -> all topics
     * - bandOrAll = "all" / "" / null / undefined -> all bands
     * - Combined Band + Topic filtering when both are specified.
     * @param {Array<object>} allVocab
     * @param {string} [topicSlug="all"]
     * @param {string} [bandOrAll="all"]
     * @returns {Array<object>}
     */
    function filterVocabByTopic(allVocab, topicSlug, bandOrAll) {
        if (!Array.isArray(allVocab) || allVocab.length === 0) return [];

        const rawTopic = String(topicSlug || "all").trim().toLowerCase();
        const filterByTopic = rawTopic !== "" && rawTopic !== "all";
        if (filterByTopic && !VALID_TOPIC_SLUGS.has(rawTopic)) {
            return [];
        }

        const rawBand = String(bandOrAll || "all").trim();
        const filterByBand = rawBand !== "" && rawBand.toLowerCase() !== "all";

        const result = [];
        for (let i = 0; i < allVocab.length; i++) {
            const word = allVocab[i];
            if (!word) continue;
            if (filterByBand && word.level !== rawBand) continue;
            if (filterByTopic && normalizeTopicSlug(word.topic) !== rawTopic) continue;
            result.push(word);
        }
        return result;
    }

    function createChipButton(stat, isActive, onSelect) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "topic-chip" + (isActive ? " active" : "") + (stat.total === 0 ? " is-empty" : "");
        btn.dataset.topic = stat.slug;
        btn.setAttribute("aria-pressed", isActive ? "true" : "false");

        const titleText = `${stat.label} — ${stat.mastered}/${stat.total} từ (${stat.percent}%)`;
        btn.title = titleText;
        btn.setAttribute("aria-label", titleText);

        const iconEl = document.createElement("span");
        iconEl.className = "topic-chip-icon";
        iconEl.setAttribute("aria-hidden", "true");
        iconEl.textContent = stat.icon;
        btn.appendChild(iconEl);

        const labelEl = document.createElement("span");
        labelEl.className = "topic-chip-label";
        labelEl.textContent = stat.slug === "all" ? stat.label : stat.shortLabel;
        btn.appendChild(labelEl);

        const metaEl = document.createElement("span");
        metaEl.className = "topic-chip-meta";
        metaEl.textContent = `${stat.total} · ${stat.percent}%`;
        btn.appendChild(metaEl);

        btn.addEventListener("click", () => {
            if (typeof onSelect === "function") {
                onSelect(stat.slug);
            }
        });

        return btn;
    }

    /**
     * Render a horizontal scrollable TOEIC Topic chip bar using safe DOM APIs (textContent only).
     * @param {HTMLElement|null} containerEl
     * @param {{ allVocab?: Array<object>, progress?: Record<string, any>, activeTopic?: string, onSelect?: (slug: string) => void }} [options]
     * @returns {HTMLElement|null}
     */
    function renderTopicBar(containerEl, options) {
        if (!containerEl || typeof document === "undefined") return containerEl || null;

        const opts = options && typeof options === "object" ? options : {};
        const stats = getTopicStats(opts.allVocab, opts.progress);
        const rawActive = String(opts.activeTopic || "all").trim().toLowerCase();
        const activeSlug = VALID_TOPIC_SLUGS.has(rawActive) ? rawActive : "all";
        const onSelect = opts.onSelect;

        containerEl.setAttribute("role", "group");
        containerEl.setAttribute("aria-label", "Lọc từ vựng theo chủ đề TOEIC");

        const frag = document.createDocumentFragment();
        frag.appendChild(createChipButton(stats.all, activeSlug === "all", onSelect));

        for (let i = 0; i < TOPIC_CATALOG.length; i++) {
            const slug = TOPIC_CATALOG[i].slug;
            frag.appendChild(createChipButton(stats[slug], activeSlug === slug, onSelect));
        }

        containerEl.textContent = "";
        containerEl.appendChild(frag);
        return containerEl;
    }

    return {
        TOPIC_CATALOG,
        VALID_TOPIC_SLUGS,
        getTopicMeta,
        getTopicStats,
        filterVocabByTopic,
        renderTopicBar
    };
});
