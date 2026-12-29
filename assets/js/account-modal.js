(() => {
    "use strict";

    const AUTH_TOKEN_KEY = "toeic_auth_token_v1";
    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    let modalEl = null;
    let activeTab = "profile";
    let isSubmitting = false;
    let profileDirty = false;
    let cachedUser = null;
    let toastTimer = null;
    let logoutObserver = null;
    let lastTriggerEl = null;

    function getAuthToken() {
        try {
            return localStorage.getItem(AUTH_TOKEN_KEY) || "";
        } catch {
            return "";
        }
    }

    function setAuthToken(token) {
        if (!token) return;
        try {
            localStorage.setItem(AUTH_TOKEN_KEY, token);
        } catch {
            // Ignore storage quota / private mode errors
        }
    }

    function getAuthHeaders(includeJson) {
        const headers = {};
        if (includeJson) {
            headers["Content-Type"] = "application/json";
        }
        const token = getAuthToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
        return headers;
    }

    function showToast(message) {
        const toastEl = document.getElementById("toast");
        if (!toastEl) return;
        toastEl.textContent = String(message || "");
        toastEl.classList.remove("hidden");
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toastEl.classList.add("hidden");
        }, 2400);
    }

    function setFormError(errorEl, message) {
        if (!errorEl) return;
        if (message) {
            errorEl.textContent = String(message);
            errorEl.classList.remove("hidden");
        } else {
            errorEl.textContent = "";
            errorEl.classList.add("hidden");
        }
    }

    function getAvatarLetter(name) {
        const trimmed = String(name || "").trim();
        if (!trimmed) return "U";
        const chars = Array.from(trimmed);
        return (chars[0] || "U").toUpperCase();
    }

    function applyUpdatedProfileToDOM(user) {
        if (!user) return;
        const displayName = String(user.display_name || user.username || "").trim();
        if (!displayName) return;

        const avatarChar = getAvatarLetter(displayName);
        const profileDisplayNameEl = document.getElementById("profileDisplayName");
        const profileAvatarEl = document.getElementById("profileAvatar");
        const userAvatarEl = document.getElementById("userAvatar");

        if (profileDisplayNameEl) profileDisplayNameEl.textContent = displayName;
        if (profileAvatarEl) profileAvatarEl.textContent = avatarChar;
        if (userAvatarEl) userAvatarEl.textContent = avatarChar;
    }

    async function safeParseJson(res) {
        try {
            return await res.json();
        } catch {
            return {};
        }
    }

    async function fetchCurrentUser() {
        try {
            const res = await fetch("/api/auth", {
                method: "GET",
                headers: getAuthHeaders(false),
                cache: "no-store"
            });
            if (!res.ok) return null;
            const data = await safeParseJson(res);
            if (data && data.authenticated && data.user) {
                cachedUser = data.user;
                return data.user;
            }
            return null;
        } catch {
            return null;
        }
    }

    function getModalRefs() {
        if (!modalEl) return null;
        return {
            tabProfileBtn: modalEl.querySelector("#accountTabProfileBtn"),
            tabPasswordBtn: modalEl.querySelector("#accountTabPasswordBtn"),
            profileForm: modalEl.querySelector("#accountProfileForm"),
            passwordForm: modalEl.querySelector("#accountPasswordForm"),
            displayNameInput: modalEl.querySelector("#accountDisplayNameInput"),
            emailInput: modalEl.querySelector("#accountEmailInput"),
            profileError: modalEl.querySelector("#accountProfileError"),
            profileSubmitBtn: modalEl.querySelector("#accountProfileSubmitBtn"),
            currentPwInput: modalEl.querySelector("#accountCurrentPasswordInput"),
            newPwInput: modalEl.querySelector("#accountNewPasswordInput"),
            confirmPwInput: modalEl.querySelector("#accountConfirmPasswordInput"),
            passwordError: modalEl.querySelector("#accountPasswordError"),
            passwordSubmitBtn: modalEl.querySelector("#accountPasswordSubmitBtn")
        };
    }

    function clearPasswordInputs() {
        const refs = getModalRefs();
        if (!refs) return;
        if (refs.currentPwInput) refs.currentPwInput.value = "";
        if (refs.newPwInput) refs.newPwInput.value = "";
        if (refs.confirmPwInput) refs.confirmPwInput.value = "";
    }

    function switchTab(tab) {
        const refs = getModalRefs();
        if (!refs) return;

        activeTab = tab === "password" ? "password" : "profile";
        const isProfile = activeTab === "profile";

        refs.tabProfileBtn.classList.toggle("active", isProfile);
        refs.tabProfileBtn.setAttribute("aria-selected", String(isProfile));
        refs.tabPasswordBtn.classList.toggle("active", !isProfile);
        refs.tabPasswordBtn.setAttribute("aria-selected", String(!isProfile));

        refs.profileForm.classList.toggle("hidden", !isProfile);
        refs.passwordForm.classList.toggle("hidden", isProfile);

        setFormError(refs.profileError, "");
        setFormError(refs.passwordError, "");

        const focusTarget = isProfile ? refs.displayNameInput : refs.currentPwInput;
        if (focusTarget) {
            setTimeout(() => focusTarget.focus(), 0);
        }
    }

    async function handleProfileSubmit(event) {
        event.preventDefault();
        if (isSubmitting) return;

        const refs = getModalRefs();
        if (!refs) return;

        setFormError(refs.profileError, "");

        const displayName = String(refs.displayNameInput.value || "").trim();
        const email = String(refs.emailInput.value || "").trim();

        if (displayName.length < 2 || displayName.length > 100) {
            setFormError(refs.profileError, "Tên hiển thị phải từ 2 đến 100 ký tự.");
            refs.displayNameInput.focus();
            return;
        }

        if (email && !EMAIL_REGEX.test(email)) {
            setFormError(refs.profileError, "Email không hợp lệ. Vui lòng kiểm tra lại.");
            refs.emailInput.focus();
            return;
        }

        isSubmitting = true;
        const originalBtnText = refs.profileSubmitBtn.textContent;
        refs.profileSubmitBtn.disabled = true;
        refs.profileSubmitBtn.textContent = "Đang lưu...";

        try {
            const res = await fetch("/api/auth?action=update_profile", {
                method: "POST",
                headers: getAuthHeaders(true),
                body: JSON.stringify({
                    display_name: displayName,
                    email
                })
            });
            const data = await safeParseJson(res);

            if (!res.ok) {
                setFormError(refs.profileError, data.error || "Không thể cập nhật hồ sơ. Vui lòng thử lại.");
                return;
            }

            const updatedUser = data.user || {
                ...(cachedUser || {}),
                display_name: displayName,
                email: email || null
            };
            cachedUser = updatedUser;
            applyUpdatedProfileToDOM(updatedUser);
            showToast(data.message || "Đã cập nhật hồ sơ thành công!");
            close();
        } catch {
            setFormError(refs.profileError, "Không thể kết nối máy chủ. Vui lòng thử lại.");
        } finally {
            isSubmitting = false;
            refs.profileSubmitBtn.disabled = false;
            refs.profileSubmitBtn.textContent = originalBtnText;
        }
    }

    async function handlePasswordSubmit(event) {
        event.preventDefault();
        if (isSubmitting) return;

        const refs = getModalRefs();
        if (!refs) return;

        setFormError(refs.passwordError, "");

        const currentPassword = String(refs.currentPwInput.value || "");
        const newPassword = String(refs.newPwInput.value || "");
        const confirmPassword = String(refs.confirmPwInput.value || "");

        if (!currentPassword) {
            setFormError(refs.passwordError, "Vui lòng nhập mật khẩu hiện tại.");
            refs.currentPwInput.focus();
            return;
        }

        if (newPassword.length < 6 || newPassword.length > 100) {
            setFormError(refs.passwordError, "Mật khẩu mới phải từ 6 đến 100 ký tự.");
            refs.newPwInput.focus();
            return;
        }

        if (newPassword !== confirmPassword) {
            setFormError(refs.passwordError, "Xác nhận mật khẩu mới không khớp.");
            refs.confirmPwInput.focus();
            return;
        }

        if (currentPassword === newPassword) {
            setFormError(refs.passwordError, "Mật khẩu mới phải khác mật khẩu hiện tại.");
            refs.newPwInput.focus();
            return;
        }

        isSubmitting = true;
        const originalBtnText = refs.passwordSubmitBtn.textContent;
        refs.passwordSubmitBtn.disabled = true;
        refs.passwordSubmitBtn.textContent = "Đang cập nhật...";

        try {
            const res = await fetch("/api/auth?action=change_password", {
                method: "POST",
                headers: getAuthHeaders(true),
                body: JSON.stringify({
                    current_password: currentPassword,
                    new_password: newPassword
                })
            });
            const data = await safeParseJson(res);

            if (!res.ok) {
                setFormError(refs.passwordError, data.error || "Không thể đổi mật khẩu. Vui lòng thử lại.");
                return;
            }

            if (data && data.token) {
                setAuthToken(data.token);
            }
            clearPasswordInputs();
            showToast(data.message || "Đổi mật khẩu thành công!");
            close();
        } catch {
            setFormError(refs.passwordError, "Không thể kết nối máy chủ. Vui lòng thử lại.");
        } finally {
            isSubmitting = false;
            refs.passwordSubmitBtn.disabled = false;
            refs.passwordSubmitBtn.textContent = originalBtnText;
        }
    }

    function ensureModal() {
        if (modalEl && document.body.contains(modalEl)) return modalEl;

        const existing = document.getElementById("accountManageModal");
        if (existing) {
            modalEl = existing;
            return modalEl;
        }

        const backdrop = document.createElement("div");
        backdrop.id = "accountManageModal";
        backdrop.className = "modal-backdrop hidden";
        backdrop.setAttribute("role", "dialog");
        backdrop.setAttribute("aria-modal", "true");
        backdrop.setAttribute("aria-labelledby", "accountManageModalTitle");

        // Static structure only — never interpolate user data into innerHTML
        backdrop.innerHTML = [
            '<div class="modal-card auth-modal-card">',
            '  <div class="modal-header">',
            '    <div>',
            '      <h2 id="accountManageModalTitle">Hồ sơ &amp; Mật khẩu</h2>',
            '      <p class="modal-sub">Cập nhật thông tin cá nhân hoặc đổi mật khẩu tài khoản</p>',
            '    </div>',
            '    <button class="icon-btn" id="closeAccountManageBtn" type="button" aria-label="Đóng hộp thoại">✕</button>',
            '  </div>',
            '  <div class="auth-switch-tabs" role="tablist" aria-label="Quản lý tài khoản">',
            '    <button class="auth-switch-btn active" id="accountTabProfileBtn" type="button" role="tab" aria-selected="true" aria-controls="accountProfileForm">Hồ sơ cá nhân</button>',
            '    <button class="auth-switch-btn" id="accountTabPasswordBtn" type="button" role="tab" aria-selected="false" aria-controls="accountPasswordForm">Đổi mật khẩu</button>',
            '  </div>',
            '  <form class="add-word-form" id="accountProfileForm" role="tabpanel" aria-labelledby="accountTabProfileBtn" novalidate>',
            '    <div class="form-field">',
            '      <label for="accountDisplayNameInput">Tên hiển thị <span class="req">*</span></label>',
            '      <input id="accountDisplayNameInput" name="display_name" type="text" placeholder="Nhập tên hiển thị (2–100 ký tự)" required minlength="2" maxlength="100" autocomplete="name" />',
            '    </div>',
            '    <div class="form-field">',
            '      <label for="accountEmailInput">Email (tùy chọn)</label>',
            '      <input id="accountEmailInput" name="email" type="email" placeholder="vd: ban@example.com" maxlength="120" autocomplete="email" />',
            '    </div>',
            '    <p class="form-error hidden" id="accountProfileError" role="alert"></p>',
            '    <div class="modal-actions">',
            '      <button type="button" class="btn-secondary" id="cancelAccountProfileBtn">Hủy</button>',
            '      <button type="submit" class="btn-primary" id="accountProfileSubmitBtn">Lưu hồ sơ</button>',
            '    </div>',
            '  </form>',
            '  <form class="add-word-form hidden" id="accountPasswordForm" role="tabpanel" aria-labelledby="accountTabPasswordBtn" novalidate>',
            '    <div class="form-field">',
            '      <label for="accountCurrentPasswordInput">Mật khẩu hiện tại <span class="req">*</span></label>',
            '      <input id="accountCurrentPasswordInput" name="current_password" type="password" placeholder="Nhập mật khẩu hiện tại" required autocomplete="current-password" />',
            '    </div>',
            '    <div class="form-field">',
            '      <label for="accountNewPasswordInput">Mật khẩu mới <span class="req">*</span></label>',
            '      <input id="accountNewPasswordInput" name="new_password" type="password" placeholder="Tối thiểu 6 ký tự" required minlength="6" maxlength="100" autocomplete="new-password" />',
            '    </div>',
            '    <div class="form-field">',
            '      <label for="accountConfirmPasswordInput">Xác nhận mật khẩu mới <span class="req">*</span></label>',
            '      <input id="accountConfirmPasswordInput" name="confirm_password" type="password" placeholder="Nhập lại mật khẩu mới" required minlength="6" maxlength="100" autocomplete="new-password" />',
            '    </div>',
            '    <p class="form-error hidden" id="accountPasswordError" role="alert"></p>',
            '    <div class="modal-actions">',
            '      <button type="button" class="btn-secondary" id="cancelAccountPasswordBtn">Hủy</button>',
            '      <button type="submit" class="btn-primary" id="accountPasswordSubmitBtn">Đổi mật khẩu</button>',
            '    </div>',
            '  </form>',
            '</div>'
        ].join("\n");

        document.body.appendChild(backdrop);
        modalEl = backdrop;

        backdrop.addEventListener("click", (event) => {
            if (event.target === backdrop) close();
        });

        const closeBtn = backdrop.querySelector("#closeAccountManageBtn");
        const cancelProfileBtn = backdrop.querySelector("#cancelAccountProfileBtn");
        const cancelPasswordBtn = backdrop.querySelector("#cancelAccountPasswordBtn");
        if (closeBtn) closeBtn.addEventListener("click", close);
        if (cancelProfileBtn) cancelProfileBtn.addEventListener("click", close);
        if (cancelPasswordBtn) cancelPasswordBtn.addEventListener("click", close);

        const refs = getModalRefs();
        refs.tabProfileBtn.addEventListener("click", () => switchTab("profile"));
        refs.tabPasswordBtn.addEventListener("click", () => switchTab("password"));
        refs.profileForm.addEventListener("submit", handleProfileSubmit);
        refs.passwordForm.addEventListener("submit", handlePasswordSubmit);

        const clearProfileErr = () => {
            profileDirty = true;
            setFormError(refs.profileError, "");
        };
        refs.displayNameInput.addEventListener("input", clearProfileErr);
        refs.emailInput.addEventListener("input", clearProfileErr);

        const clearPasswordErr = () => setFormError(refs.passwordError, "");
        refs.currentPwInput.addEventListener("input", clearPasswordErr);
        refs.newPwInput.addEventListener("input", clearPasswordErr);
        refs.confirmPwInput.addEventListener("input", clearPasswordErr);

        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && modalEl && !modalEl.classList.contains("hidden")) {
                event.preventDefault();
                close();
            }
        });

        return modalEl;
    }

    async function populateProfileForm() {
        const refs = getModalRefs();
        if (!refs) return;

        // Pre-fill from cached user or current DOM text while fetching fresh data
        if (cachedUser) {
            refs.displayNameInput.value = cachedUser.display_name || cachedUser.username || "";
            refs.emailInput.value = cachedUser.email || "";
        } else {
            const domName = document.getElementById("profileDisplayName");
            if (domName && domName.textContent && domName.textContent.trim() !== "Chế độ Khách") {
                refs.displayNameInput.value = domName.textContent.trim();
            }
        }

        const user = await fetchCurrentUser();
        if (!user || !modalEl || modalEl.classList.contains("hidden") || profileDirty) return;

        refs.displayNameInput.value = user.display_name || user.username || "";
        refs.emailInput.value = user.email || "";
    }

    function open(initialTab) {
        const modal = ensureModal();
        lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        profileDirty = false;

        clearPasswordInputs();
        modal.classList.remove("hidden");
        switchTab(initialTab === "password" ? "password" : "profile");
        populateProfileForm();
    }

    function close() {
        if (!modalEl) return;
        modalEl.classList.add("hidden");
        clearPasswordInputs();
        const refs = getModalRefs();
        if (refs) {
            setFormError(refs.profileError, "");
            setFormError(refs.passwordError, "");
        }
        if (lastTriggerEl && document.contains(lastTriggerEl)) {
            try {
                lastTriggerEl.focus();
            } catch {
                // Ignore focus errors
            }
        }
    }

    function syncTriggerVisibility(btn, logoutBtn) {
        if (!btn) return;
        const isLoggedOut = !logoutBtn || logoutBtn.classList.contains("hidden");
        btn.classList.toggle("hidden", isLoggedOut);
        if (isLoggedOut) {
            cachedUser = null;
        }
    }

    function initProfileTrigger() {
        const actionsContainer = document.querySelector("#profileView .profile-hero-actions");
        if (!actionsContainer) return;

        const logoutBtn = document.getElementById("profileLogoutBtn");
        let btn = document.getElementById("profileEditAccountBtn");

        if (!btn) {
            btn = document.createElement("button");
            btn.id = "profileEditAccountBtn";
            btn.type = "button";
            btn.className = "btn-secondary btn-sm hidden";
            btn.textContent = "✏️ Hồ sơ & Mật khẩu";
            btn.addEventListener("click", () => open("profile"));

            if (logoutBtn && logoutBtn.parentNode === actionsContainer) {
                actionsContainer.insertBefore(btn, logoutBtn);
            } else {
                actionsContainer.appendChild(btn);
            }
        }

        syncTriggerVisibility(btn, logoutBtn);

        if (logoutBtn && typeof MutationObserver === "function") {
            if (logoutObserver) logoutObserver.disconnect();
            logoutObserver = new MutationObserver(() => {
                syncTriggerVisibility(btn, logoutBtn);
            });
            logoutObserver.observe(logoutBtn, {
                attributes: true,
                attributeFilter: ["class"]
            });
        }
    }

    window.TOEICAccountModal = { open, close };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initProfileTrigger);
    } else {
        initProfileTrigger();
    }
})();
