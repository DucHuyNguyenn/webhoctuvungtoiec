const THEME_KEY = "toeic_theme_v1";
const AUTH_TOKEN_KEY = "toeic_auth_token_v1";

let currentAdmin = null;
let activeSection = "online"; // "online" | "users" | "vocab" | "feedback"
let pollTimer = null;
let presenceTimer = null;
let vocabPage = 1;
let vocabTotalPages = 1;
let vocabFilterLevel = "";
let vocabFilterPos = "";
let currentPageWords = [];
const selectedVocabIds = new Set();
const adminTtsAudio = new Audio();
let editingWordId = null;
let userRoleFilter = "all"; // "all" | "admin" | "user" | "guest"
let cachedUsers = [];
let cachedOnlineGuests = [];
let searchDebounce = null;
let feedbackFilterStatus = ""; // "" | "new" | "resolved"

const presenceSessionKey = (() => {
    try {
        let key = sessionStorage.getItem("toeic_presence_key");
        if (!key) {
            key = `admin_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
            sessionStorage.setItem("toeic_presence_key", key);
        }
        return key;
    } catch {
        return `admin_${Date.now().toString(36)}`;
    }
})();

const VIEW_LABELS = {
    study: "Flashcard",
    test: "Bài Test",
    wrong: "Sổ từ sai",
    history: "Lịch sử phiên",
    admin: "Trang quản trị Admin"
};

const SECTION_HEADINGS = {
    online: "Theo dõi trực tuyến Realtime",
    users: "Quản lý danh sách User",
    vocab: "Quản lý kho từ vựng PostgreSQL",
    feedback: "Hộp thư Góp ý từ người dùng"
};

const FEEDBACK_CATEGORIES = {
    bug: "Báo lỗi",
    feature: "Tính năng",
    vocab: "Từ vựng",
    other: "Khác"
};

// DOM
const themeToggle = document.getElementById("themeToggle");
const metaThemeColor = document.getElementById("metaThemeColor");
const sectionHeading = document.getElementById("sectionHeading");
const adminLastUpdated = document.getElementById("adminLastUpdated");
const refreshAdminBtn = document.getElementById("refreshAdminBtn");
const adminLogoutBtn = document.getElementById("adminLogoutBtn");

const adminAvatar = document.getElementById("adminAvatar");
const adminDisplayName = document.getElementById("adminDisplayName");
const adminUsername = document.getElementById("adminUsername");

const kpiOnlineNow = document.getElementById("kpiOnlineNow");
const kpiTotalUsers = document.getElementById("kpiTotalUsers");
const kpiTotalVocab = document.getElementById("kpiTotalVocab");
const kpiTotalSessions = document.getElementById("kpiTotalSessions");
const navOnlineCount = document.getElementById("navOnlineCount");
const navUsersCount = document.getElementById("navUsersCount");
const navVocabCount = document.getElementById("navVocabCount");
const navFeedbackCount = document.getElementById("navFeedbackCount");
const onlineSummaryPill = document.getElementById("onlineSummaryPill");
const usersSummaryPill = document.getElementById("usersSummaryPill");

const sectionOnline = document.getElementById("sectionOnline");
const sectionUsers = document.getElementById("sectionUsers");
const sectionVocab = document.getElementById("sectionVocab");
const sectionFeedback = document.getElementById("sectionFeedback");
const adminOnlineList = document.getElementById("adminOnlineList");
const adminUsersList = document.getElementById("adminUsersList");
const adminVocabList = document.getElementById("adminVocabList");
const adminFeedbackList = document.getElementById("adminFeedbackList");
const feedbackFilterBtns = document.getElementById("feedbackFilterBtns");

const adminVocabSearch = document.getElementById("adminVocabSearch");
const vocabLevelFilterBtns = document.getElementById("vocabLevelFilterBtns");
const vocabPosFilterBtns = document.getElementById("vocabPosFilterBtns");
const userRoleFilterBtns = document.getElementById("userRoleFilterBtns");
const roleCountAll = document.getElementById("roleCountAll");
const roleCountAdmin = document.getElementById("roleCountAdmin");
const roleCountUser = document.getElementById("roleCountUser");
const roleCountGuest = document.getElementById("roleCountGuest");
const posCountAll = document.getElementById("posCountAll");
const posCountN = document.getElementById("posCountN");
const posCountV = document.getElementById("posCountV");
const posCountAdj = document.getElementById("posCountAdj");
const posCountAdv = document.getElementById("posCountAdv");
const posCountMulti = document.getElementById("posCountMulti");
const posCountOther = document.getElementById("posCountOther");
const adminVocabPrevBtn = document.getElementById("adminVocabPrevBtn");
const adminVocabNextBtn = document.getElementById("adminVocabNextBtn");
const adminVocabPageInfo = document.getElementById("adminVocabPageInfo");
const adminVocabSort = document.getElementById("adminVocabSort");
const toggleUserAddedBtn = document.getElementById("toggleUserAddedBtn");
const toggleWithImageBtn = document.getElementById("toggleWithImageBtn");
const vocabBulkBar = document.getElementById("vocabBulkBar");
const bulkSelectedText = document.getElementById("bulkSelectedText");
const selectAllVocabCheck = document.getElementById("selectAllVocabCheck");
const bulkDeleteVocabBtn = document.getElementById("bulkDeleteVocabBtn");
const exportVocabCsvBtn = document.getElementById("exportVocabCsvBtn");

const openAddWordBtn = document.getElementById("openAddWordBtn");
const addWordModal = document.getElementById("addWordModal");
const addWordModalTitle = document.getElementById("addWordModalTitle");
const editWordIdInput = document.getElementById("editWordId");
const closeAddWordBtn = document.getElementById("closeAddWordBtn");
const cancelAddWordBtn = document.getElementById("cancelAddWordBtn");
const addWordForm = document.getElementById("addWordForm");
const addWordError = document.getElementById("addWordError");
const submitAddWordBtn = document.getElementById("submitAddWordBtn");

const openBulkImportBtn = document.getElementById("openBulkImportBtn");
const bulkImportModal = document.getElementById("bulkImportModal");
const closeBulkImportBtn = document.getElementById("closeBulkImportBtn");
const cancelBulkImportBtn = document.getElementById("cancelBulkImportBtn");
const bulkImportForm = document.getElementById("bulkImportForm");
const bulkImportText = document.getElementById("bulkImportText");
const bulkImportLevel = document.getElementById("bulkImportLevel");
const bulkImportPreviewCount = document.getElementById("bulkImportPreviewCount");
const bulkImportError = document.getElementById("bulkImportError");
const submitBulkImportBtn = document.getElementById("submitBulkImportBtn");
const toastEl = document.getElementById("toast");
let toastTimer = null;

function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2300);
}

function getAuthHeaders() {
    const token = localStorage.getItem(AUTH_TOKEN_KEY) || "";
    return token ? { Authorization: `Bearer ${token}` } : {};
}

function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    if (metaThemeColor) {
        metaThemeColor.setAttribute("content", theme === "dark" ? "#0b1120" : "#4f46e5");
    }
}

(() => {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
})();

themeToggle.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    applyTheme(current === "dark" ? "light" : "dark");
});

function formatSecondsAgo(isoStr) {
    if (!isoStr) return "—";
    const diffSec = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 1000));
    if (diffSec <= 4) return "Vừa xong";
    if (diffSec < 60) return `${diffSec} giây trước`;
    return `${Math.round(diffSec / 60)} phút trước`;
}

function switchSection(name) {
    activeSection = name;
    sectionHeading.textContent = SECTION_HEADINGS[name] || "Admin Portal";
    document.querySelectorAll("#adminNav .sidebar-nav-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.section === name);
    });
    sectionOnline.classList.toggle("hidden", name !== "online");
    sectionUsers.classList.toggle("hidden", name !== "users");
    sectionVocab.classList.toggle("hidden", name !== "vocab");
    sectionFeedback.classList.toggle("hidden", name !== "feedback");

    if (name === "vocab") {
        loadVocabList();
    } else if (name === "feedback") {
        loadFeedbackList();
    } else {
        loadOverview();
    }
}

document.querySelectorAll("#adminNav .sidebar-nav-btn").forEach(btn => {
    btn.addEventListener("click", () => switchSection(btn.dataset.section));
});

function renderOnlineList(onlineUsers) {
    adminOnlineList.innerHTML = "";
    onlineSummaryPill.textContent = `${onlineUsers.length} đang online`;

    if (onlineUsers.length === 0) {
        adminOnlineList.innerHTML = `<div class="admin-empty-box">Chưa có người dùng nào đang trực tuyến.</div>`;
        return;
    }

    onlineUsers.forEach(item => {
        const card = document.createElement("div");
        card.className = "admin-row-card";
        const roleClass = item.role === "admin" ? "is-admin" : item.role === "guest" ? "is-guest" : "";
        const roleLabel = item.role === "admin" ? "Admin" : item.role === "guest" ? "Khách" : "User";
        const viewLabel = VIEW_LABELS[item.current_view] || item.current_view;

        card.innerHTML = `
            <div class="admin-row-main">
                <span class="online-status-dot is-live" aria-hidden="true"></span>
                <div>
                    <div class="admin-row-title">
                        <span class="row-name"></span>
                        <span class="user-role-tag ${roleClass}">${roleLabel}</span>
                    </div>
                    <div class="admin-row-sub"></div>
                </div>
            </div>
            <span class="history-pill">${formatSecondsAgo(item.last_seen_at)}</span>
        `;
        card.querySelector(".row-name").textContent = item.display_name
            ? `${item.display_name} (@${item.username})`
            : item.username;
        card.querySelector(".admin-row-sub").textContent = `Đang ở mục ${viewLabel} · Mốc ${item.current_band}`;
        adminOnlineList.appendChild(card);
    });
}

function buildUserCard(u) {
    const isSelf = currentAdmin && Number(currentAdmin.id) === Number(u.id);
    const card = document.createElement("div");
    card.className = "admin-row-card";
    const roleClass = u.role === "admin" ? "is-admin" : "";

    card.innerHTML = `
        <div class="admin-row-main">
            <span class="online-status-dot ${u.is_online ? "is-live" : ""}"></span>
            <div>
                <div class="admin-row-title">
                    <span class="row-name"></span>
                    <span class="user-role-tag ${roleClass}">${u.role === "admin" ? "Admin" : "User"}</span>
                    ${u.is_online ? `<span class="history-pill is-mastered">Online</span>` : ""}
                </div>
                <div class="admin-row-sub"></div>
            </div>
        </div>
        <div class="admin-row-actions">
            ${isSelf ? `<span class="history-pill">Tài khoản của bạn</span>` : `
                <button class="btn-secondary btn-sm role-toggle-btn" type="button">
                    ${u.role === "admin" ? "Chuyển thành User" : "Nâng lên Admin"}
                </button>
                <button class="btn-danger-ghost btn-sm delete-user-btn" type="button">Xóa</button>
            `}
        </div>
    `;
    card.querySelector(".row-name").textContent = `${u.display_name || u.username} (@${u.username})`;
    const emailPart = u.email ? `${u.email} · ` : "";
    card.querySelector(".admin-row-sub").textContent =
        `${emailPart}${u.session_count} phiên học · ${u.vocab_added_count} từ đã thêm`;

    if (!isSelf) {
        const roleBtn = card.querySelector(".role-toggle-btn");
        roleBtn.addEventListener("click", async () => {
            roleBtn.disabled = true;
            try {
                const res = await fetch(`/api/admin?userId=${u.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                    body: JSON.stringify({ role: u.role === "admin" ? "user" : "admin" })
                });
                const data = await res.json().catch(() => ({}));
                showToast(res.ok ? (data.message || "Đã đổi quyền") : (data.error || "Không đổi được quyền"));
                if (res.ok) loadOverview();
            } catch {
                showToast("Lỗi mạng khi đổi quyền");
            } finally {
                roleBtn.disabled = false;
            }
        });

        const delBtn = card.querySelector(".delete-user-btn");
        delBtn.addEventListener("click", async () => {
            if (!confirm(`Xóa tài khoản "${u.username}"?`)) return;
            delBtn.disabled = true;
            try {
                const res = await fetch(`/api/admin?userId=${u.id}`, {
                    method: "DELETE",
                    headers: getAuthHeaders()
                });
                const data = await res.json().catch(() => ({}));
                showToast(res.ok ? (data.message || "Đã xóa tài khoản") : (data.error || "Không xóa được"));
                if (res.ok) loadOverview();
            } catch {
                showToast("Lỗi mạng khi xóa tài khoản");
            } finally {
                delBtn.disabled = false;
            }
        });
    }
    return card;
}

function buildGuestCard(g) {
    const card = document.createElement("div");
    card.className = "admin-row-card";
    const viewLabel = VIEW_LABELS[g.current_view] || g.current_view;

    card.innerHTML = `
        <div class="admin-row-main">
            <span class="online-status-dot is-live"></span>
            <div>
                <div class="admin-row-title">
                    <span class="row-name"></span>
                    <span class="user-role-tag is-guest">Khách</span>
                    <span class="history-pill is-mastered">Đang online</span>
                </div>
                <div class="admin-row-sub"></div>
            </div>
        </div>
        <span class="history-pill">${formatSecondsAgo(g.last_seen_at)}</span>
    `;
    card.querySelector(".row-name").textContent = g.display_name
        ? `${g.display_name} (${g.username})`
        : g.username;
    card.querySelector(".admin-row-sub").textContent = `Chưa đăng nhập · Đang xem ${viewLabel} · Mốc ${g.current_band}`;
    return card;
}

function appendUserGroup(title, count, cards, emptyMsg) {
    const block = document.createElement("div");
    block.className = "user-group-block";
    const head = document.createElement("div");
    head.className = "user-group-heading";
    head.innerHTML = `<span></span><span class="history-pill"></span>`;
    head.querySelector("span").textContent = title;
    head.querySelector(".history-pill").textContent = `${count}`;
    block.appendChild(head);

    if (cards.length === 0) {
        const empty = document.createElement("div");
        empty.className = "admin-empty-box";
        empty.textContent = emptyMsg;
        block.appendChild(empty);
    } else {
        const list = document.createElement("div");
        list.className = "admin-list";
        cards.forEach(c => list.appendChild(c));
        block.appendChild(list);
    }
    adminUsersList.appendChild(block);
}

function renderUsersList(users, onlineGuests = cachedOnlineGuests) {
    cachedUsers = Array.isArray(users) ? users : [];
    cachedOnlineGuests = Array.isArray(onlineGuests) ? onlineGuests : [];

    const admins = cachedUsers.filter(u => u.role === "admin");
    const normalUsers = cachedUsers.filter(u => u.role !== "admin");
    const guests = cachedOnlineGuests;
    const totalAll = admins.length + normalUsers.length + guests.length;

    if (roleCountAll) roleCountAll.textContent = totalAll;
    if (roleCountAdmin) roleCountAdmin.textContent = admins.length;
    if (roleCountUser) roleCountUser.textContent = normalUsers.length;
    if (roleCountGuest) roleCountGuest.textContent = guests.length;

    usersSummaryPill.textContent = `${admins.length} Admin · ${normalUsers.length} User · ${guests.length} Khách`;
    adminUsersList.innerHTML = "";

    if (userRoleFilter === "admin") {
        appendUserGroup("Quản trị viên (Admin)", admins.length, admins.map(buildUserCard), "Chưa có tài khoản Admin nào.");
    } else if (userRoleFilter === "user") {
        appendUserGroup("Học viên đã đăng ký (User)", normalUsers.length, normalUsers.map(buildUserCard), "Chưa có tài khoản User nào đăng ký.");
    } else if (userRoleFilter === "guest") {
        appendUserGroup("Khách vãng lai đang online (Khách)", guests.length, guests.map(buildGuestCard), "Hiện chưa có khách nào đang truy cập.");
    } else {
        appendUserGroup("Quản trị viên (Admin)", admins.length, admins.map(buildUserCard), "Chưa có Admin.");
        appendUserGroup("Học viên đã đăng ký (User)", normalUsers.length, normalUsers.map(buildUserCard), "Chưa có tài khoản User nào đăng ký.");
        appendUserGroup("Khách vãng lai đang online (Khách)", guests.length, guests.map(buildGuestCard), "Hiện chưa có khách nào đang online.");
    }
}

async function loadOverview() {
    try {
        const res = await fetch("/api/admin", { headers: getAuthHeaders(), cache: "no-store" });
        if (res.status === 401 || res.status === 403) {
            clearInterval(pollTimer);
            window.location.replace("login.html");
            return;
        }
        if (!res.ok) return;

        const data = await res.json();
        const st = data.stats || {};
        kpiOnlineNow.textContent = st.online_now ?? 0;
        kpiTotalUsers.textContent = st.total_users ?? 0;
        kpiTotalVocab.textContent = st.total_vocab ?? 0;
        kpiTotalSessions.textContent = st.total_sessions ?? 0;

        navOnlineCount.textContent = (data.onlineUsers || []).length;
        navUsersCount.textContent = (data.users || []).length;
        navVocabCount.textContent = st.total_vocab ?? 0;

        const unreadFeedback = Number(st.unread_feedback ?? 0);
        navFeedbackCount.textContent = unreadFeedback;
        navFeedbackCount.classList.toggle("live", unreadFeedback > 0);
        navFeedbackCount.style.background = unreadFeedback > 0 ? "var(--amber-600, #d97706)" : "";

        const nowStr = new Date().toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });
        adminLastUpdated.textContent = `Cập nhật realtime lúc ${nowStr} · PostgreSQL`;

        const onlineUsers = data.onlineUsers || [];
        const onlineGuests = onlineUsers.filter(item => item.role === "guest");
        renderOnlineList(onlineUsers);
        renderUsersList(data.users || [], onlineGuests);
    } catch {
        // Giữ nguyên dữ liệu hiện tại nếu mạng chập chờn
    }
}

function buildVocabQueryParams(limit = 25, page = vocabPage) {
    const q = adminVocabSearch ? adminVocabSearch.value.trim() : "";
    const params = new URLSearchParams({
        resource: "vocab",
        page: String(page),
        limit: String(limit)
    });
    if (q) params.set("q", q);
    if (vocabFilterLevel) params.set("level", vocabFilterLevel);
    if (vocabFilterPos) params.set("pos", vocabFilterPos);
    if (adminVocabSort && adminVocabSort.value) {
        params.set("sort", adminVocabSort.value);
    }
    if (toggleUserAddedBtn && toggleUserAddedBtn.classList.contains("active")) {
        params.set("onlyUserAdded", "1");
    }
    if (toggleWithImageBtn && toggleWithImageBtn.classList.contains("active")) {
        params.set("onlyWithImage", "1");
    }
    return params;
}

function updateBulkSelectionUI() {
    const selectedCount = selectedVocabIds.size;
    if (vocabBulkBar) {
        vocabBulkBar.classList.toggle("hidden", selectedCount === 0);
    }
    if (bulkSelectedText) {
        bulkSelectedText.textContent = `Đã chọn ${selectedCount} từ`;
    }
    if (selectAllVocabCheck) {
        const allSelected =
            currentPageWords.length > 0 &&
            currentPageWords.every(w => selectedVocabIds.has(Number(w.id)));
        selectAllVocabCheck.checked = allSelected;
        selectAllVocabCheck.indeterminate = selectedCount > 0 && !allSelected;
    }
}

function playAdminTts(word) {
    const text = String(word || "").trim();
    if (!text) return;
    try {
        adminTtsAudio.pause();
        adminTtsAudio.currentTime = 0;
        adminTtsAudio.src = `/api/tts?text=${encodeURIComponent(text)}&accent=us`;
        const p = adminTtsAudio.play();
        if (p && typeof p.catch === "function") {
            p.catch(() => showToast("Không thể phát âm thanh"));
        }
    } catch {
        showToast("Không thể phát âm thanh");
    }
}

async function loadVocabList() {
    selectedVocabIds.clear();
    updateBulkSelectionUI();

    try {
        const params = buildVocabQueryParams(25, vocabPage);

        const res = await fetch(`/api/admin?${params.toString()}`, {
            headers: getAuthHeaders(),
            cache: "no-store"
        });
        if (!res.ok) return;
        const data = await res.json();

        const pc = data.posCounts || {};
        if (posCountAll) posCountAll.textContent = pc.all ?? 0;
        if (posCountN) posCountN.textContent = pc.n ?? 0;
        if (posCountV) posCountV.textContent = pc.v ?? 0;
        if (posCountAdj) posCountAdj.textContent = pc.adj ?? 0;
        if (posCountAdv) posCountAdv.textContent = pc.adv ?? 0;
        if (posCountMulti) posCountMulti.textContent = pc.multi ?? 0;
        if (posCountOther) posCountOther.textContent = pc.other ?? 0;

        vocabTotalPages = data.totalPages || 1;
        if (adminVocabPageInfo) {
            adminVocabPageInfo.textContent = `Trang ${data.page} / ${vocabTotalPages} (${data.total} từ)`;
        }
        if (adminVocabPrevBtn) adminVocabPrevBtn.disabled = data.page <= 1;
        if (adminVocabNextBtn) adminVocabNextBtn.disabled = data.page >= vocabTotalPages;

        currentPageWords = Array.isArray(data.words) ? data.words : [];
        updateBulkSelectionUI();

        if (!adminVocabList) return;
        adminVocabList.innerHTML = "";
        if (currentPageWords.length === 0) {
            adminVocabList.innerHTML = `<div class="admin-empty-box">Không tìm thấy từ vựng phù hợp.</div>`;
            return;
        }

        currentPageWords.forEach(w => {
            const wordId = Number(w.id);
            const card = document.createElement("div");
            card.className = "admin-row-card admin-vocab-card";

            const main = document.createElement("div");
            main.className = "admin-row-main";

            const check = document.createElement("input");
            check.type = "checkbox";
            check.className = "vocab-card-check";
            check.checked = selectedVocabIds.has(wordId);
            check.setAttribute("aria-label", `Chọn từ ${w.word || ""}`);
            check.addEventListener("change", () => {
                if (check.checked) {
                    selectedVocabIds.add(wordId);
                } else {
                    selectedVocabIds.delete(wordId);
                }
                updateBulkSelectionUI();
            });
            main.appendChild(check);

            const imgUrl = typeof w.image_url === "string" ? w.image_url.trim() : "";
            if (imgUrl) {
                const thumb = document.createElement("img");
                thumb.className = "vocab-thumb";
                thumb.src = imgUrl;
                thumb.alt = w.word || "";
                thumb.loading = "lazy";
                thumb.addEventListener("error", () => thumb.remove());
                main.appendChild(thumb);
            }

            const body = document.createElement("div");
            body.className = "vocab-card-body";

            const titleRow = document.createElement("div");
            titleRow.className = "admin-row-title";

            const wordEl = document.createElement("span");
            wordEl.className = "row-word";
            wordEl.textContent = w.word || "";
            titleRow.appendChild(wordEl);

            if (w.ipa) {
                const ipaEl = document.createElement("span");
                ipaEl.className = "vocab-ipa-inline";
                ipaEl.textContent = w.ipa;
                titleRow.appendChild(ipaEl);
            }

            const posEl = document.createElement("span");
            posEl.className = "pos-tag";
            posEl.textContent = w.pos || "n";
            titleRow.appendChild(posEl);

            const levelEl = document.createElement("span");
            levelEl.className = "level-tag";
            levelEl.textContent = w.level || "";
            titleRow.appendChild(levelEl);

            const audioBtn = document.createElement("button");
            audioBtn.type = "button";
            audioBtn.className = "vocab-audio-mini";
            audioBtn.title = `Nghe phát âm "${w.word || ""}"`;
            audioBtn.setAttribute("aria-label", `Nghe phát âm ${w.word || ""}`);
            audioBtn.textContent = "🔊";
            audioBtn.addEventListener("click", () => playAdminTts(w.word));
            titleRow.appendChild(audioBtn);

            body.appendChild(titleRow);

            const meaningEl = document.createElement("div");
            meaningEl.className = "admin-row-sub";
            meaningEl.textContent = w.meaning || "";
            body.appendChild(meaningEl);

            const exampleStr = typeof w.example === "string" ? w.example.trim() : "";
            if (exampleStr) {
                const exampleEl = document.createElement("div");
                exampleEl.className = "vocab-example-preview";
                const em = document.createElement("em");
                em.textContent = exampleStr;
                exampleEl.appendChild(em);
                body.appendChild(exampleEl);
            }

            const metaEl = document.createElement("div");
            metaEl.className = "admin-row-sub vocab-meta-line";
            const contributor = w.created_by_username ? `@${w.created_by_username}` : "Hệ thống";
            metaEl.textContent = `${contributor} · #${w.id}`;
            body.appendChild(metaEl);

            main.appendChild(body);
            card.appendChild(main);

            const actions = document.createElement("div");
            actions.className = "admin-row-actions";

            const editBtn = document.createElement("button");
            editBtn.type = "button";
            editBtn.className = "btn-secondary btn-sm edit-vocab-btn";
            editBtn.textContent = "Sửa";
            editBtn.addEventListener("click", () => openEditModal(w));

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "btn-danger-ghost btn-sm delete-vocab-btn";
            delBtn.textContent = "Xóa";
            delBtn.addEventListener("click", async () => {
                if (!confirm(`Xóa từ "${w.word}" khỏi PostgreSQL?`)) return;
                delBtn.disabled = true;
                try {
                    const delRes = await fetch(`/api/vocab?id=${w.id}`, {
                        method: "DELETE",
                        headers: getAuthHeaders()
                    });
                    if (delRes.ok) {
                        showToast(`Đã xóa từ "${w.word}"`);
                        loadVocabList();
                        loadOverview();
                    } else {
                        showToast("Không xóa được từ");
                    }
                } catch {
                    showToast("Lỗi mạng khi xóa từ");
                } finally {
                    delBtn.disabled = false;
                }
            });

            actions.appendChild(editBtn);
            actions.appendChild(delBtn);
            card.appendChild(actions);

            adminVocabList.appendChild(card);
        });
    } catch {
        // Bỏ qua lỗi mạng tạm
    }
}

function formatFeedbackTime(isoStr) {
    if (!isoStr) return "—";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

async function loadFeedbackList() {
    try {
        const params = new URLSearchParams();
        if (feedbackFilterStatus === "new" || feedbackFilterStatus === "resolved") {
            params.set("status", feedbackFilterStatus);
        }
        const query = params.toString();
        const url = query ? `/api/feedback?${query}` : "/api/feedback";

        const res = await fetch(url, {
            headers: getAuthHeaders(),
            cache: "no-store"
        });
        if (res.status === 401 || res.status === 403) {
            clearInterval(pollTimer);
            window.location.replace("login.html");
            return;
        }
        if (!res.ok) {
            adminFeedbackList.innerHTML = `<div class="admin-empty-box">Không thể tải danh sách góp ý.</div>`;
            return;
        }

        const data = await res.json();
        const items = data.items || [];
        adminFeedbackList.innerHTML = "";

        if (items.length === 0) {
            adminFeedbackList.innerHTML = `<div class="admin-empty-box">Chưa có góp ý nào trong mục này.</div>`;
            return;
        }

        items.forEach(item => {
            const card = document.createElement("div");
            card.className = "admin-row-card";

            const isResolved = item.status === "resolved";
            const ratingNum = Math.max(1, Math.min(5, Number(item.rating) || 5));
            const starsStr = "★".repeat(ratingNum) + "☆".repeat(5 - ratingNum);
            const catLabel = FEEDBACK_CATEGORIES[item.category] || "Khác";
            const statusLabel = isResolved ? "Đã xử lý" : "Mới";
            const statusPillClass = isResolved ? "is-mastered" : "is-score";

            card.innerHTML = `
                <div class="admin-row-main">
                    <div>
                        <div class="admin-row-title">
                            <span class="row-name"></span>
                            <span class="feedback-stars-inline"></span>
                            <span class="history-pill feedback-cat-pill"></span>
                            <span class="history-pill ${statusPillClass} feedback-status-pill"></span>
                        </div>
                        <div class="admin-row-sub feedback-time-sub"></div>
                        <div class="feedback-msg-body"></div>
                    </div>
                </div>
                <div class="admin-row-actions">
                    <button class="btn-secondary btn-sm feedback-toggle-btn" type="button">
                        ${isResolved ? "Mở lại" : "Đánh dấu đã xử lý"}
                    </button>
                    <button class="btn-danger-ghost btn-sm feedback-delete-btn" type="button">Xóa</button>
                </div>
            `;

            const displayName = (item.display_name || "").trim();
            const username = (item.username || "").trim();
            const authorLabel = displayName && username && displayName !== username
                ? `${displayName} (@${username})`
                : (displayName || (username ? `@${username}` : "Khách"));

            card.querySelector(".row-name").textContent = authorLabel;
            card.querySelector(".feedback-stars-inline").textContent = starsStr;
            card.querySelector(".feedback-cat-pill").textContent = catLabel;
            card.querySelector(".feedback-status-pill").textContent = statusLabel;
            card.querySelector(".feedback-time-sub").textContent = formatFeedbackTime(item.created_at);
            card.querySelector(".feedback-msg-body").textContent = item.message || "";

            const toggleBtn = card.querySelector(".feedback-toggle-btn");
            toggleBtn.addEventListener("click", async () => {
                toggleBtn.disabled = true;
                try {
                    const nextStatus = isResolved ? "new" : "resolved";
                    const patchRes = await fetch(`/api/feedback?id=${item.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                        body: JSON.stringify({ status: nextStatus })
                    });
                    const patchData = await patchRes.json().catch(() => ({}));
                    showToast(patchRes.ok
                        ? (patchData.message || "Đã cập nhật trạng thái góp ý")
                        : (patchData.error || "Không cập nhật được trạng thái"));
                    if (patchRes.ok) {
                        loadFeedbackList();
                        loadOverview();
                    }
                } catch {
                    showToast("Lỗi mạng khi cập nhật góp ý");
                } finally {
                    toggleBtn.disabled = false;
                }
            });

            const delBtn = card.querySelector(".feedback-delete-btn");
            delBtn.addEventListener("click", async () => {
                if (!confirm("Xóa góp ý này?")) return;
                delBtn.disabled = true;
                try {
                    const delRes = await fetch(`/api/feedback?id=${item.id}`, {
                        method: "DELETE",
                        headers: getAuthHeaders()
                    });
                    const delData = await delRes.json().catch(() => ({}));
                    showToast(delRes.ok
                        ? (delData.message || "Đã xóa góp ý")
                        : (delData.error || "Không xóa được góp ý"));
                    if (delRes.ok) {
                        loadFeedbackList();
                        loadOverview();
                    }
                } catch {
                    showToast("Lỗi mạng khi xóa góp ý");
                } finally {
                    delBtn.disabled = false;
                }
            });

            adminFeedbackList.appendChild(card);
        });
    } catch {
        showToast("Lỗi kết nối khi tải góp ý");
    }
}

if (feedbackFilterBtns) {
    feedbackFilterBtns.querySelectorAll(".filter-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            feedbackFilterStatus = btn.dataset.status || "";
            feedbackFilterBtns.querySelectorAll(".filter-chip").forEach(chip => {
                chip.classList.toggle("active", chip === btn);
            });
            loadFeedbackList();
        });
    });
}

// Add / Edit word modal
function openAddModal() {
    editingWordId = null;
    if (addWordForm) addWordForm.reset();
    if (editWordIdInput) editWordIdInput.value = "";
    if (addWordModalTitle) addWordModalTitle.textContent = "Thêm từ vựng mới";
    if (submitAddWordBtn) submitAddWordBtn.textContent = "Lưu vào PostgreSQL";
    if (addWordError) addWordError.classList.add("hidden");
    if (addWordModal) addWordModal.classList.remove("hidden");
}

function openEditModal(w) {
    if (!w) return;
    editingWordId = Number(w.id) || null;
    if (addWordForm) addWordForm.reset();
    if (editWordIdInput) editWordIdInput.value = editingWordId ? String(editingWordId) : "";
    if (addWordModalTitle) addWordModalTitle.textContent = "Chỉnh sửa từ vựng";
    if (submitAddWordBtn) submitAddWordBtn.textContent = "Cập nhật từ vựng";
    if (addWordError) addWordError.classList.add("hidden");

    const inputWord = document.getElementById("inputWord");
    const inputPos = document.getElementById("inputPos");
    const inputIpa = document.getElementById("inputIpa");
    const inputLevel = document.getElementById("inputLevel");
    const inputMeaning = document.getElementById("inputMeaning");
    const inputExample = document.getElementById("inputExample");
    const inputImageUrl = document.getElementById("inputImageUrl");

    if (inputWord) inputWord.value = w.word || "";
    if (inputPos) {
        const posVal = String(w.pos || "n").trim() || "n";
        if (inputPos.tagName === "SELECT") {
            const hasOpt = Array.from(inputPos.options).some(opt => opt.value === posVal);
            if (!hasOpt) {
                const opt = document.createElement("option");
                opt.value = posVal;
                opt.textContent = posVal;
                inputPos.appendChild(opt);
            }
        }
        inputPos.value = posVal;
    }
    if (inputIpa) inputIpa.value = w.ipa || "";
    if (inputLevel) inputLevel.value = w.level || "500-600";
    if (inputMeaning) inputMeaning.value = w.meaning || "";
    if (inputExample) inputExample.value = w.example || "";
    if (inputImageUrl) inputImageUrl.value = w.image_url || "";

    if (addWordModal) addWordModal.classList.remove("hidden");
}

function closeAddModal() {
    editingWordId = null;
    if (editWordIdInput) editWordIdInput.value = "";
    if (addWordModal) addWordModal.classList.add("hidden");
}

if (openAddWordBtn) openAddWordBtn.addEventListener("click", openAddModal);
if (closeAddWordBtn) closeAddWordBtn.addEventListener("click", closeAddModal);
if (cancelAddWordBtn) cancelAddWordBtn.addEventListener("click", closeAddModal);
if (addWordModal) {
    addWordModal.addEventListener("click", (e) => {
        if (e.target === addWordModal) closeAddModal();
    });
}

if (addWordForm) {
    addWordForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (addWordError) addWordError.classList.add("hidden");

        const payload = {
            word: (document.getElementById("inputWord")?.value || "").trim(),
            pos: (document.getElementById("inputPos")?.value || "").trim() || "n",
            ipa: (document.getElementById("inputIpa")?.value || "").trim(),
            level: document.getElementById("inputLevel")?.value || "500-600",
            meaning: (document.getElementById("inputMeaning")?.value || "").trim(),
            example: (document.getElementById("inputExample")?.value || "").trim(),
            image_url: (document.getElementById("inputImageUrl")?.value || "").trim() || null
        };

        if (!payload.word || !payload.meaning) {
            if (addWordError) {
                addWordError.textContent = "Vui lòng nhập đầy đủ Từ tiếng Anh và Nghĩa tiếng Việt.";
                addWordError.classList.remove("hidden");
            }
            return;
        }

        const editIdRaw = editWordIdInput ? editWordIdInput.value.trim() : "";
        const targetEditId = editIdRaw ? Number(editIdRaw) : editingWordId;
        const isEdit = Number.isInteger(targetEditId) && targetEditId > 0;

        if (submitAddWordBtn) submitAddWordBtn.disabled = true;
        try {
            const url = isEdit ? `/api/vocab?id=${targetEditId}` : "/api/vocab";
            const method = isEdit ? "PATCH" : "POST";
            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify(payload)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                if (addWordError) {
                    addWordError.textContent = data.error || (isEdit ? "Không thể cập nhật từ." : "Không thể lưu từ mới.");
                    addWordError.classList.remove("hidden");
                }
                return;
            }
            closeAddModal();
            const savedWord = data.word && data.word.word ? data.word.word : payload.word;
            showToast(data.message || (isEdit ? `Đã cập nhật "${savedWord}"!` : `Đã lưu "${savedWord}" vào PostgreSQL!`));
            loadVocabList();
            loadOverview();
        } catch {
            if (addWordError) {
                addWordError.textContent = "Lỗi kết nối server.";
                addWordError.classList.remove("hidden");
            }
        } finally {
            if (submitAddWordBtn) submitAddWordBtn.disabled = false;
        }
    });
}

// Bulk import modal
function parseBulkImportLines(rawText, defaultLevel = "500-600") {
    const validLevels = new Set(["500-600", "600-700", "700-800", "800-900"]);
    const fallbackLevel = validLevels.has(defaultLevel) ? defaultLevel : "500-600";
    const lines = String(rawText || "").split(/\r?\n/);
    const items = [];

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        const sep = line.includes("|") ? "|" : (line.includes("\t") ? "\t" : null);
        if (!sep) continue;

        const parts = line.split(sep).map(s => s.trim());
        if (parts.length < 2) continue;

        let word = "";
        let pos = "n";
        let ipa = "";
        let meaning = "";
        let example = "";
        let level = fallbackLevel;

        if (parts.length === 2) {
            [word, meaning] = parts;
        } else if (parts.length === 3) {
            word = parts[0];
            if (parts[1].startsWith("/") && parts[1].endsWith("/")) {
                ipa = parts[1];
                meaning = parts[2];
            } else {
                pos = parts[1] || "n";
                meaning = parts[2];
            }
        } else if (parts.length === 4) {
            [word, pos, ipa, meaning] = parts;
        } else {
            [word, pos, ipa, meaning, example] = parts;
            if (parts[5] && validLevels.has(parts[5])) {
                level = parts[5];
            }
        }

        word = String(word || "").trim();
        pos = String(pos || "n").trim().slice(0, 30) || "n";
        ipa = String(ipa || "").trim().slice(0, 120);
        meaning = String(meaning || "").trim();
        example = String(example || "").trim();

        if (word && meaning && word.length <= 120) {
            items.push({ word, pos, ipa, meaning, example, level });
        }
    }
    return items;
}

function updateBulkImportPreview() {
    if (!bulkImportText || !bulkImportPreviewCount) return;
    const defaultLevel = (bulkImportLevel && bulkImportLevel.value) || vocabFilterLevel || "500-600";
    const parsed = parseBulkImportLines(bulkImportText.value, defaultLevel);
    bulkImportPreviewCount.textContent = `${parsed.length} từ hợp lệ`;
}

function openBulkImportModal() {
    if (bulkImportError) bulkImportError.classList.add("hidden");
    if (bulkImportLevel && vocabFilterLevel) {
        bulkImportLevel.value = vocabFilterLevel;
    }
    updateBulkImportPreview();
    if (bulkImportModal) bulkImportModal.classList.remove("hidden");
}

function closeBulkImportModal() {
    if (bulkImportModal) bulkImportModal.classList.add("hidden");
}

if (openBulkImportBtn) openBulkImportBtn.addEventListener("click", openBulkImportModal);
if (closeBulkImportBtn) closeBulkImportBtn.addEventListener("click", closeBulkImportModal);
if (cancelBulkImportBtn) cancelBulkImportBtn.addEventListener("click", closeBulkImportModal);
if (bulkImportModal) {
    bulkImportModal.addEventListener("click", (e) => {
        if (e.target === bulkImportModal) closeBulkImportModal();
    });
}
if (bulkImportText) {
    bulkImportText.addEventListener("input", updateBulkImportPreview);
}
if (bulkImportLevel) {
    bulkImportLevel.addEventListener("change", updateBulkImportPreview);
}

async function handleBulkImportSubmit(e) {
    if (e) e.preventDefault();
    if (bulkImportError) bulkImportError.classList.add("hidden");

    const defaultLevel = (bulkImportLevel && bulkImportLevel.value) || vocabFilterLevel || "500-600";
    const parsedItems = parseBulkImportLines(bulkImportText ? bulkImportText.value : "", defaultLevel);
    if (parsedItems.length === 0) {
        const msg = "Không có dòng hợp lệ. Định dạng: word | pos | ipa | meaning | example (hoặc word | meaning).";
        if (bulkImportError) {
            bulkImportError.textContent = msg;
            bulkImportError.classList.remove("hidden");
        } else {
            showToast(msg);
        }
        return;
    }

    if (submitBulkImportBtn) submitBulkImportBtn.disabled = true;
    try {
        const res = await fetch("/api/vocab", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({ words: parsedItems })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const errMsg = data.error || "Không thể nhập hàng loạt từ vựng.";
            if (bulkImportError) {
                bulkImportError.textContent = errMsg;
                bulkImportError.classList.remove("hidden");
            } else {
                showToast(errMsg);
            }
            return;
        }
        const inserted = Number(data.insertedCount ?? 0);
        const skipped = Number(data.skippedCount ?? 0);
        if (bulkImportText) bulkImportText.value = "";
        updateBulkImportPreview();
        closeBulkImportModal();
        showToast(data.message || `Đã nhập ${inserted} từ mới (bỏ qua ${skipped} từ trùng)`);
        vocabPage = 1;
        loadVocabList();
        loadOverview();
    } catch {
        if (bulkImportError) {
            bulkImportError.textContent = "Lỗi kết nối server khi nhập từ.";
            bulkImportError.classList.remove("hidden");
        } else {
            showToast("Lỗi kết nối server khi nhập từ.");
        }
    } finally {
        if (submitBulkImportBtn) submitBulkImportBtn.disabled = false;
    }
}

if (bulkImportForm) {
    bulkImportForm.addEventListener("submit", handleBulkImportSubmit);
} else if (submitBulkImportBtn) {
    submitBulkImportBtn.addEventListener("click", handleBulkImportSubmit);
}

// Sort, Toggle Filters, Bulk Select, Bulk Delete & CSV Export
if (adminVocabSort) {
    adminVocabSort.addEventListener("change", () => {
        vocabPage = 1;
        loadVocabList();
    });
}

if (toggleUserAddedBtn) {
    toggleUserAddedBtn.addEventListener("click", () => {
        toggleUserAddedBtn.classList.toggle("active");
        vocabPage = 1;
        loadVocabList();
    });
}

if (toggleWithImageBtn) {
    toggleWithImageBtn.addEventListener("click", () => {
        toggleWithImageBtn.classList.toggle("active");
        vocabPage = 1;
        loadVocabList();
    });
}

if (selectAllVocabCheck) {
    selectAllVocabCheck.addEventListener("change", () => {
        const shouldSelect = selectAllVocabCheck.checked;
        currentPageWords.forEach(w => {
            const id = Number(w.id);
            if (shouldSelect) {
                selectedVocabIds.add(id);
            } else {
                selectedVocabIds.delete(id);
            }
        });
        if (adminVocabList) {
            adminVocabList.querySelectorAll(".vocab-card-check").forEach(cb => {
                cb.checked = shouldSelect;
            });
        }
        updateBulkSelectionUI();
    });
}

if (bulkDeleteVocabBtn) {
    bulkDeleteVocabBtn.addEventListener("click", async () => {
        if (selectedVocabIds.size === 0) return;
        if (!confirm(`Xóa ${selectedVocabIds.size} từ vựng đã chọn khỏi PostgreSQL?`)) return;

        bulkDeleteVocabBtn.disabled = true;
        try {
            const idsParam = [...selectedVocabIds].join(",");
            const res = await fetch(`/api/vocab?ids=${encodeURIComponent(idsParam)}`, {
                method: "DELETE",
                headers: getAuthHeaders()
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                showToast(data.message || `Đã xóa ${data.deletedCount ?? selectedVocabIds.size} từ vựng`);
                selectedVocabIds.clear();
                updateBulkSelectionUI();
                loadVocabList();
                loadOverview();
            } else {
                showToast(data.error || "Không xóa được các từ đã chọn");
            }
        } catch {
            showToast("Lỗi mạng khi xóa hàng loạt");
        } finally {
            bulkDeleteVocabBtn.disabled = false;
        }
    });
}

function escapeCsvCell(value) {
    const str = value === null || value === undefined ? "" : String(value);
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

if (exportVocabCsvBtn) {
    exportVocabCsvBtn.addEventListener("click", async () => {
        exportVocabCsvBtn.disabled = true;
        try {
            const allWords = [];
            let page = 1;
            let totalPages = 1;

            do {
                const params = buildVocabQueryParams(100, page);
                const res = await fetch(`/api/admin?${params.toString()}`, {
                    headers: getAuthHeaders(),
                    cache: "no-store"
                });
                if (!res.ok) {
                    showToast("Không thể xuất danh sách từ vựng");
                    return;
                }
                const data = await res.json();
                const batch = Array.isArray(data.words) ? data.words : [];
                allWords.push(...batch);
                totalPages = Math.max(1, Number(data.totalPages) || 1);
                if (batch.length === 0) break;
                page++;
            } while (page <= totalPages && page <= 100);

            if (allWords.length === 0) {
                showToast("Không có từ vựng nào để xuất CSV");
                return;
            }

            const header = ["id", "word", "pos", "ipa", "meaning", "example", "level", "created_by"];
            const rows = [header.join(",")];
            for (const w of allWords) {
                const createdBy = w.created_by_username || w.created_by || "Hệ thống";
                rows.push([
                    escapeCsvCell(w.id),
                    escapeCsvCell(w.word),
                    escapeCsvCell(w.pos),
                    escapeCsvCell(w.ipa),
                    escapeCsvCell(w.meaning),
                    escapeCsvCell(w.example),
                    escapeCsvCell(w.level),
                    escapeCsvCell(createdBy)
                ].join(","));
            }

            const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = "toeic-vocab-export.csv";
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
            showToast(`Đã xuất ${allWords.length} từ ra toeic-vocab-export.csv`);
        } catch {
            showToast("Lỗi mạng khi xuất CSV");
        } finally {
            exportVocabCsvBtn.disabled = false;
        }
    });
}

adminVocabSearch.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
        vocabPage = 1;
        loadVocabList();
    }, 250);
});
if (userRoleFilterBtns) {
    userRoleFilterBtns.querySelectorAll(".filter-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            userRoleFilterBtns.querySelectorAll(".filter-chip").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            userRoleFilter = btn.dataset.role || "all";
            renderUsersList(cachedUsers, cachedOnlineGuests);
        });
    });
}
if (vocabLevelFilterBtns) {
    vocabLevelFilterBtns.querySelectorAll(".filter-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            vocabLevelFilterBtns.querySelectorAll(".filter-chip").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            vocabFilterLevel = btn.dataset.level || "";
            vocabPage = 1;
            loadVocabList();
        });
    });
}
if (vocabPosFilterBtns) {
    vocabPosFilterBtns.querySelectorAll(".filter-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            vocabPosFilterBtns.querySelectorAll(".filter-chip").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            vocabFilterPos = btn.dataset.pos || "";
            vocabPage = 1;
            loadVocabList();
        });
    });
}
adminVocabPrevBtn.addEventListener("click", () => {
    if (vocabPage > 1) {
        vocabPage--;
        loadVocabList();
    }
});
adminVocabNextBtn.addEventListener("click", () => {
    if (vocabPage < vocabTotalPages) {
        vocabPage++;
        loadVocabList();
    }
});
refreshAdminBtn.addEventListener("click", () => {
    loadOverview();
    if (activeSection === "vocab") loadVocabList();
    if (activeSection === "feedback") loadFeedbackList();
    showToast("Đã làm mới dữ liệu");
});

adminLogoutBtn.addEventListener("click", async () => {
    try {
        await fetch("/api/auth?action=logout", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({ session_key: presenceSessionKey })
        });
    } catch {}
    localStorage.removeItem(AUTH_TOKEN_KEY);
    window.location.replace("login.html");
});

async function sendPresence() {
    try {
        await fetch("/api/presence", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...getAuthHeaders() },
            body: JSON.stringify({
                session_key: presenceSessionKey,
                current_view: "admin",
                current_band: "ALL"
            })
        });
    } catch {}
}

function sendOffline() {
    if (!navigator.sendBeacon) return;
    navigator.sendBeacon(
        "/api/presence",
        new Blob([JSON.stringify({ session_key: presenceSessionKey, offline: true })], { type: "application/json" })
    );
}
window.addEventListener("pagehide", sendOffline);
window.addEventListener("beforeunload", sendOffline);

async function initAdminPortal() {
    try {
        const res = await fetch("/api/auth", { headers: getAuthHeaders(), cache: "no-store" });
        if (!res.ok) {
            window.location.replace("login.html");
            return;
        }
        const data = await res.json();
        if (!data.authenticated || !data.user) {
            window.location.replace("login.html");
            return;
        }
        if (data.user.role !== "admin") {
            window.location.replace("index.html");
            return;
        }

        currentAdmin = data.user;
        const name = currentAdmin.display_name || currentAdmin.username;
        adminAvatar.textContent = name.charAt(0).toUpperCase();
        adminDisplayName.textContent = name;
        adminUsername.textContent = `@${currentAdmin.username}`;

        await sendPresence();
        await loadOverview();

        presenceTimer = setInterval(() => {
            if (document.visibilityState === "visible") sendPresence();
        }, 10000);
        pollTimer = setInterval(() => {
            if (document.visibilityState === "visible") loadOverview();
        }, 3000);
    } catch {
        window.location.replace("login.html");
    }
}

initAdminPortal();
