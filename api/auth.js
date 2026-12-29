const { ensureDatabaseReady, getConnectionString } = require("./_db");
const {
    hashPassword,
    verifyPassword,
    signToken,
    getAuthUser,
    setAuthCookie,
    clearAuthCookie
} = require("./_auth");
const { checkRateLimit } = require("./_ratelimit");

function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Cache-Control", "no-store");
}

async function parseJsonBody(req) {
    if (req.body && typeof req.body === "object") return req.body;
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 64 * 1024) reject(new Error("Payload quá lớn"));
        });
        req.on("end", () => {
            if (!data) return resolve({});
            try {
                resolve(JSON.parse(data));
            } catch {
                reject(new Error("JSON không hợp lệ"));
            }
        });
        req.on("error", reject);
    });
}

module.exports = async function handler(req, res) {
    setCors(res);

    if (req.method === "OPTIONS") {
        return res.status(204).end();
    }

    if (!getConnectionString()) {
        return res.status(503).json({
            error: "Chưa cấu hình DATABASE_URL cho PostgreSQL",
            code: "DB_NOT_CONFIGURED"
        });
    }

    try {
        const db = await ensureDatabaseReady();

        if (req.method === "GET") {
            const user = await getAuthUser(req, db);
            return res.status(200).json({
                authenticated: Boolean(user),
                user: user || null
            });
        }

        if (req.method === "POST") {
            const body = await parseJsonBody(req);
            const action = String((req.query && req.query.action) || body.action || "").toLowerCase();

            if ((action === "register" || action === "login") && !checkRateLimit(req, res, {
                bucket: "auth",
                limit: 20,
                windowMs: 5 * 60 * 1000
            })) {
                return;
            }

            if (action === "logout") {
                clearAuthCookie(res);
                const sessionKey = String(body.session_key || "").trim();
                if (sessionKey) {
                    await db.query("DELETE FROM user_presence WHERE session_key = $1", [sessionKey]).catch(() => {});
                }
                return res.status(200).json({ message: "Đã đăng xuất" });
            }

            if (action === "register") {
                const username = String(body.username || "").trim();
                const displayName = String(body.display_name || body.displayName || username).trim();
                const email = String(body.email || "").trim() || null;
                const password = String(body.password || "");

                if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
                    return res.status(400).json({
                        error: "Tên đăng nhập từ 3–32 ký tự, chỉ gồm chữ, số và _ . -"
                    });
                }
                if (password.length < 6 || password.length > 100) {
                    return res.status(400).json({
                        error: "Mật khẩu phải từ 6 ký tự trở lên."
                    });
                }
                if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    return res.status(400).json({ error: "Email không hợp lệ." });
                }

                const insertRes = await db.query(
                    `INSERT INTO users (username, display_name, email, password_hash, role, last_login_at)
                     VALUES ($1, $2, $3, $4, 'user', NOW())
                     RETURNING id, username, display_name, email, role, created_at, last_login_at`,
                    [username, displayName.slice(0, 100), email, hashPassword(password)]
                );

                const user = insertRes.rows[0];
                const token = signToken(user);
                setAuthCookie(res, token);

                return res.status(201).json({
                    message: "Đăng ký thành công!",
                    token,
                    user
                });
            }

            if (action === "login") {
                const identifier = String(body.username || body.identifier || "").trim();
                const password = String(body.password || "");

                if (!identifier || !password) {
                    return res.status(400).json({ error: "Vui lòng nhập tài khoản và mật khẩu." });
                }

                const found = await db.query(
                    `SELECT id, username, display_name, email, password_hash, role, created_at, last_login_at
                     FROM users
                     WHERE LOWER(username) = LOWER($1) OR LOWER(COALESCE(email, '')) = LOWER($1)
                     LIMIT 1`,
                    [identifier]
                );

                const record = found.rows[0];
                if (!record || !verifyPassword(password, record.password_hash)) {
                    return res.status(401).json({ error: "Sai tên đăng nhập hoặc mật khẩu." });
                }

                await db.query("UPDATE users SET last_login_at = NOW() WHERE id = $1", [record.id]);

                const user = {
                    id: record.id,
                    username: record.username,
                    display_name: record.display_name,
                    email: record.email,
                    role: record.role,
                    created_at: record.created_at,
                    last_login_at: new Date().toISOString()
                };
                const token = signToken(user);
                setAuthCookie(res, token);

                return res.status(200).json({
                    message: "Đăng nhập thành công!",
                    token,
                    user
                });
            }

            if (action === "update_profile") {
                const authUser = await getAuthUser(req, db);
                if (!authUser) {
                    return res.status(401).json({ error: "Vui lòng đăng nhập để cập nhật hồ sơ." });
                }

                const displayName = String(body.display_name || body.displayName || "").trim();
                const emailRaw = body.email !== undefined ? String(body.email || "").trim() : authUser.email;
                const email = emailRaw || null;

                if (displayName.length < 2 || displayName.length > 100) {
                    return res.status(400).json({ error: "Tên hiển thị phải từ 2 đến 100 ký tự." });
                }
                if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    return res.status(400).json({ error: "Email không hợp lệ." });
                }

                const upd = await db.query(
                    `UPDATE users
                     SET display_name = $1, email = $2
                     WHERE id = $3
                     RETURNING id, username, display_name, email, role, created_at, last_login_at`,
                    [displayName, email, authUser.id]
                );

                return res.status(200).json({
                    message: "Đã cập nhật hồ sơ thành công!",
                    user: upd.rows[0]
                });
            }

            if (action === "change_password") {
                const authUser = await getAuthUser(req, db);
                if (!authUser) {
                    return res.status(401).json({ error: "Vui lòng đăng nhập để đổi mật khẩu." });
                }
                if (!checkRateLimit(req, res, {
                    bucket: `pw:${authUser.id}`,
                    limit: 10,
                    windowMs: 10 * 60 * 1000
                })) {
                    return;
                }

                const currentPassword = String(body.current_password || body.currentPassword || "");
                const newPassword = String(body.new_password || body.newPassword || "");

                if (!currentPassword || !newPassword) {
                    return res.status(400).json({ error: "Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới." });
                }
                if (newPassword.length < 6 || newPassword.length > 100) {
                    return res.status(400).json({ error: "Mật khẩu mới phải từ 6 ký tự trở lên." });
                }
                if (currentPassword === newPassword) {
                    return res.status(400).json({ error: "Mật khẩu mới phải khác mật khẩu hiện tại." });
                }

                const found = await db.query(
                    "SELECT id, username, role, password_hash FROM users WHERE id = $1 LIMIT 1",
                    [authUser.id]
                );
                const record = found.rows[0];
                if (!record || !verifyPassword(currentPassword, record.password_hash)) {
                    return res.status(401).json({ error: "Mật khẩu hiện tại không chính xác." });
                }

                await db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
                    hashPassword(newPassword),
                    authUser.id
                ]);

                const token = signToken(record);
                setAuthCookie(res, token);

                return res.status(200).json({
                    message: "Đổi mật khẩu thành công!",
                    token
                });
            }

            return res.status(400).json({ error: "Hành động không hợp lệ (dùng register, login, logout, update_profile hoặc change_password)." });
        }

        return res.status(405).json({ error: "Method Not Allowed" });
    } catch (err) {
        if (err && err.code === "23505") {
            return res.status(409).json({
                error: "Tên đăng nhập hoặc email này đã được sử dụng!"
            });
        }
        console.error("[/api/auth] Error:", err);
        return res.status(500).json({ error: "Lỗi máy chủ khi xác thực tài khoản." });
    }
};
