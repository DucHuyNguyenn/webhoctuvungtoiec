---
name: toeic-google-oauth-reset
description: >-
  Add 1-tap Google Sign-In (Google Identity Services with server-side token
  verification) and Forgot/Reset Password flow via expiring email token inside
  api/auth.js for TOEIC Master. Use when the user asks for Google login or
  password recovery.
---

# Skill: Đăng nhập 1 chạm Google & Quên mật khẩu

Bổ sung **Đăng nhập bằng Google** (tự động tạo hoặc liên kết tài khoản) và **Quên / Đặt lại mật khẩu qua Email** ngay trong `api/auth.js` (không tạo thêm file serverless function để giữ dưới ngưỡng 12 functions của Vercel Hobby).

## 1. Biến môi trường cần cấu hình (`.env` & Vercel Environment Variables)

Không bao giờ hardcode secret trong code:
- `GOOGLE_CLIENT_ID`: OAuth 2.0 Web Client ID từ Google Cloud Console (dùng chung cho client GIS và verify `aud` phía server).
- `RESEND_API_KEY` (hoặc `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`): gửi email mã/link đặt lại mật khẩu.
- `EMAIL_FROM`: địa chỉ người gửi hợp lệ (vd: `TOEIC Master <no-reply@yourdomain.com>`).
- `APP_PUBLIC_URL`: URL gốc của web (vd: `https://webhoctuvungtoiecchomeomeo.vercel.app`) để tạo link reset an toàn (không tin header `Host`/`Origin` giả mạo).

## 2. Mở rộng Database (`database/schema.sql` & `api/_db.js`)

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(120) DEFAULT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique_idx
    ON users (google_sub) WHERE google_sub IS NOT NULL;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS prt_user_expires_idx
    ON password_reset_tokens (user_id, expires_at DESC);
```

## 3. Luồng Backend trong `api/auth.js` (qua `?action=...`)

1. **`GET /api/auth?action=config`:** Trả `{ googleEnabled: Boolean(GOOGLE_CLIENT_ID), googleClientId, resetEnabled: Boolean(RESEND_API_KEY) }` để frontend chỉ hiển thị nút Google khi đã cấu hình.
2. **`POST /api/auth?action=google`:**
   - Nhận `{ idToken }` từ Google Identity Services.
   - Rate-limit chặt (`checkRateLimit`).
   - Xác thực `idToken` phía server (verify chữ ký JWT qua Google JWKS hoặc `https://oauth2.googleapis.com/tokeninfo?id_token=...`, kiểm tra chặt `aud === GOOGLE_CLIENT_ID`, `email_verified === true`, `exp > now`).
   - Tìm user theo `google_sub` → nếu chưa có, tìm theo `LOWER(email)` để liên kết → nếu vẫn chưa có, tạo user mới (`role = 'user'`, `username` sinh sạch không trùng, `password_hash` sinh từ random bytes 32 byte bằng `hashPassword` để không thể login bằng password rỗng).
   - Cấp JWT cookie + token như login thường.
3. **`POST /api/auth?action=forgot`:**
   - Nhận `{ email }`, áp dụng rate-limit chặt (tối đa 5 lần / 15 phút / IP).
   - **Chống dò email (account enumeration):** Luôn trả cùng 1 thông báo thành công tiếng Việt dù email có tồn tại hay không.
   - Nếu email tồn tại: sinh `rawToken = crypto.randomBytes(32).toString('hex')`, chỉ lưu `SHA-256(rawToken)` vào `password_reset_tokens` với `expires_at = NOW() + 15 minutes`, gửi link `${APP_PUBLIC_URL}/login.html?resetToken=${rawToken}`.
4. **`POST /api/auth?action=reset`:**
   - Nhận `{ token, newPassword }` (validate mật khẩu tối thiểu 6–8 ký tự).
   - Hash `token` bằng SHA-256, kiểm tra tồn tại + `used_at IS NULL` + `expires_at > NOW()`.
   - Trong 1 transaction DB: cập nhật `users.password_hash`, đánh dấu `used_at = NOW()`, và thu hồi mọi token reset cũ khác của user đó.

## 4. Giao diện (`login.html`, `assets/js/login.js`, `assets/css/pages.css`)

- Thêm nút Google Sign-In chuẩn (ẩn tự động nếu `googleEnabled === false`).
- Thêm link **"Quên mật khẩu?"** mở form nhập email + màn hình đặt mật khẩu mới khi URL có `?resetToken=...` (xóa token khỏi thanh địa chỉ bằng `history.replaceState` sau khi đọc).
- Cập nhật `sw.js` (`CACHE_NAME` + `?v=...`).

## 5. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check api/auth.js assets/js/login.js`.
- Test đơn vị: token hết hạn bị từ chối `400`, token dùng lại lần 2 bị từ chối `400`, sai `aud` Google token bị từ chối `401`, `forgot` với email không tồn tại vẫn trả thông báo giống hệt email tồn tại.
- Kiểm tra trên `login.html` khi chưa set `GOOGLE_CLIENT_ID`: giao diện vẫn sạch đẹp, không lỗi console.
