const THEME_KEY = "toeic_theme_v1";
const AUTH_TOKEN_KEY = "toeic_auth_token_v1";

const themeToggle = document.getElementById("themeToggle");
const metaThemeColor = document.getElementById("metaThemeColor");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const authHeading = document.getElementById("authHeading");
const authSubtitle = document.getElementById("authSubtitle");
const loginForm = document.getElementById("loginForm");
const usernameInput = document.getElementById("usernameInput");
const displayNameWrap = document.getElementById("displayNameWrap");
const displayNameInput = document.getElementById("displayNameInput");
const emailWrap = document.getElementById("emailWrap");
const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const loginError = document.getElementById("loginError");
const submitBtn = document.getElementById("submitBtn");

let mode = "login"; // "login" | "register"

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

if (themeToggle) {
    themeToggle.addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        applyTheme(current === "dark" ? "light" : "dark");
    });
}

function setMode(nextMode) {
    mode = nextMode;
    const isReg = mode === "register";
    tabLogin.classList.toggle("active", !isReg);
    tabRegister.classList.toggle("active", isReg);
    displayNameWrap.classList.toggle("hidden", !isReg);
    emailWrap.classList.toggle("hidden", !isReg);
    authHeading.textContent = isReg ? "Tạo tài khoản học viên" : "Chào mừng trở lại";
    authSubtitle.textContent = isReg
        ? "Tài khoản User được thêm từ mới và lưu lịch sử các phiên học lên PostgreSQL."
        : "Đăng nhập để học từ vựng, lưu lịch sử phiên học hoặc vào trang quản trị Admin.";
    submitBtn.textContent = isReg ? "Đăng ký tài khoản" : "Đăng nhập";
    passwordInput.setAttribute("autocomplete", isReg ? "new-password" : "current-password");
    passwordInput.placeholder = isReg ? "Tối thiểu 6 ký tự..." : "Nhập mật khẩu...";
    showError("");
}

function showError(msg) {
    if (!msg) {
        loginError.textContent = "";
        loginError.classList.add("hidden");
    } else {
        loginError.textContent = msg;
        loginError.classList.remove("hidden");
    }
}

tabLogin.addEventListener("click", () => setMode("login"));
tabRegister.addEventListener("click", () => setMode("register"));

function redirectByRole(user) {
    if (user && user.role === "admin") {
        window.location.replace("admin.html");
    } else {
        window.location.replace("index.html");
    }
}

// Nếu đã đăng nhập sẵn thì chuyển thẳng đến đúng trang theo quyền
async function checkExistingSession() {
    const token = localStorage.getItem(AUTH_TOKEN_KEY) || "";
    try {
        const res = await fetch("/api/auth", {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: "no-store"
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.authenticated && data.user) {
            redirectByRole(data.user);
        }
    } catch {
        // Không có API (chế độ tĩnh)
    }
}

loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");

    const payload = {
        username: usernameInput.value.trim(),
        password: passwordInput.value
    };
    if (mode === "register") {
        payload.display_name = displayNameInput.value.trim() || payload.username;
        payload.email = emailInput.value.trim();
    }

    if (!payload.username || !payload.password) {
        showError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
        return;
    }
    if (mode === "register" && payload.password.length < 6) {
        showError("Mật khẩu phải có ít nhất 6 ký tự.");
        return;
    }

    const prevText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Đang xử lý...";

    try {
        const res = await fetch(`/api/auth?action=${mode}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showError(data.error || "Đăng nhập / đăng ký thất bại.");
            return;
        }

        if (data.token) {
            localStorage.setItem(AUTH_TOKEN_KEY, data.token);
        }
        redirectByRole(data.user);
    } catch {
        showError("Không thể kết nối tới server xác thực. Vui lòng kiểm tra server hoặc thử chế độ khách.");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
    }
});

checkExistingSession();
