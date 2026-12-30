---
name: toeic-security-cors-ratelimit
description: >-
  Harden API security by replacing wildcard CORS (*) with an explicit origin
  allowlist helper and upgrading the in-memory rate limiter to support Upstash
  Redis or PostgreSQL-backed persistence across serverless cold starts. Use when
  hardening production security, fixing CORS, or upgrading rate limiting.
---

# Skill: Bảo mật CORS Allowlist & Distributed Rate Limiter

Khắc phục triệt để 2 khoản nợ kỹ thuật bảo mật còn lại trong `AGENTS.md`: thay `Access-Control-Allow-Origin: *` bằng **CORS allowlist chặt chẽ**, và nâng cấp `api/_ratelimit.js` hỗ trợ **store phân tán (Upstash Redis REST / PostgreSQL fallback)** để không bị reset sau mỗi serverless cold start.

## 1. Thiết kế `api/_cors.js` (Helper — không tốn Vercel Function slot)

1. Đọc danh sách origin cho phép từ `process.env.ALLOWED_ORIGINS` (phân tách dấu phẩy), kết hợp danh sách mặc định an toàn:
   - `https://webhoctuvungtoiecchomeomeo.vercel.app`
   - `https://duchuynguyenn.github.io`
   - `http://localhost:3000`, `http://127.0.0.1:3000`
   - `capacitor://localhost`, `http://localhost`, `https://localhost` (bắt buộc giữ để app Android/iOS Capacitor gọi API không bị chặn!).
   - Cho phép preview deployments của đúng project Vercel (`/^https:\/\/webhoctuvungtoiecchomeomeo-[a-z0-9-]+\.vercel\.app$/`) nếu bật `ALLOW_VERCEL_PREVIEWS=true`.
2. Tạo hàm `applyCors(req, res, { methods, credentials = true })`:
   - Nếu `req.headers.origin` nằm trong allowlist: set `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Access-Control-Allow-Credentials: true`.
   - Nếu request không có header `Origin` (same-origin / curl / health check): không phát wildcard `*`.
   - Nếu `Origin` lạ gửi `OPTIONS` hoặc mutating request: không set `Access-Control-Allow-Origin`, trả `403` cho các route nhạy cảm (`auth`, `sync`, `admin`, `feedback`, `leaderboard`).
3. Thay toàn bộ header `Access-Control-Allow-Origin: *` trong `api/*.js` và `server/index.js` bằng `applyCors(req, res, ...)`.

## 2. Nâng cấp `api/_ratelimit.js` (Distributed Store + Fail-Safe Fallback)

Hỗ trợ 3 tầng ưu tiên tự động (không cần cài thêm npm package nặng — dùng `fetch` native của Node 18+ cho Upstash REST):

1. **Tầng 1 — Upstash Redis REST** (nếu có `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`):
   - Dùng pipeline `INCR key` + `PEXPIRE key windowMs NX` + `PTTL key` qua REST API (`timeout 1500ms`).
2. **Tầng 2 — PostgreSQL fallback** (tùy chọn cho các endpoint quan trọng như `auth` login/register/forgot khi chưa có Upstash):
   - Bảng nhẹ `rate_limit_buckets (bucket_key VARCHAR(160) PRIMARY KEY, count INT NOT NULL, reset_at TIMESTAMPTZ NOT NULL)` với 1 câu `INSERT ... ON CONFLICT DO UPDATE` nguyên tử và dọn bản ghi hết hạn định kỳ.
3. **Tầng 3 — In-memory Map fallback:**
   - Nếu Upstash/DB lỗi tạm thời hoặc chạy offline/test, fallback mượt về Map trong RAM (không bao giờ làm sập API thật vì lỗi rate limiter).
4. **Giữ tương thích ngược:** Đảm bảo export cả hàm async mới (`checkRateLimitAsync`) và giữ chữ ký `checkRateLimit` (hoặc cập nhật có kiểm soát ở toàn bộ caller + `tests/verify.test.js`).

## 3. Các bước triển khai chi tiết

1. Tạo `api/_cors.js` và cập nhật `.env.example` với `ALLOWED_ORIGINS`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
2. Quét toàn bộ `api/*.js` và `server/index.js` để thay `Access-Control-Allow-Origin: *` bằng `applyCors`.
3. Nâng cấp `api/_ratelimit.js` (thêm Upstash REST client + PG bucket helper + giữ giới hạn dọn RAM chống memory leak).
4. Cập nhật `database/schema.sql` (nếu dùng PG bucket) và viết unit test đầy đủ cho `api/_cors.js` (origin hợp lệ, Capacitor origin, origin lạ bị từ chối) + `api/_ratelimit.js` trong `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check` trên tất cả file trong `api/` và `server/index.js`.
- Grep toàn bộ `api/` và `server/` xác nhận không còn `Access-Control-Allow-Origin", "*"` trên các endpoint xác thực/đồng bộ/admin.
- Test trực tiếp với header `Origin: https://evil.example.com` vs `Origin: https://webhoctuvungtoiecchomeomeo.vercel.app` và `Origin: https://localhost` (Capacitor).
