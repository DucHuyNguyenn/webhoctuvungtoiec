# TOEIC Master — Bảng Skill Phát Triển Tính Năng (Roadmap Blueprint)

Thư mục `.agents/skills/` chứa **10 Workspace Skills** chuẩn Antigravity (tự động nhận diện ở mọi phiên làm việc sau này). Khi muốn triển khai bất kỳ hạng mục nào, chỉ cần gọi đúng tên skill (ví dụ: *"chạy skill `toeic-topic-decks`"*).

## Bảng tổng hợp 10 Skills theo thứ tự triển khai tối ưu

| STT | Tên Skill | Nhóm | Ưu tiên | Phụ thuộc | Thành phần chính tác động |
| :-: | :--- | :--- | :-: | :--- | :--- |
| 1 | [`toeic-security-cors-ratelimit`](./toeic-security-cors-ratelimit/SKILL.md) | 3. Kỹ thuật & Bảo mật | P1 | Không | `api/_cors.js`, `api/_ratelimit.js`, `api/*.js`, `server/index.js`, `tests/verify.test.js` |
| 2 | [`toeic-modularize-codebase`](./toeic-modularize-codebase/SKILL.md) | 3. Kỹ thuật & Bảo mật | P1 | Không | `assets/js/*.js`, `assets/css/*.css`, `index.html`, `sw.js`, `scripts/build-www.js` |
| 3 | [`toeic-topic-decks`](./toeic-topic-decks/SKILL.md) | 1. Học sâu TOEIC | P1 | Không | `data/vocab.json`, `database/schema.sql`, `api/_db.js`, `api/vocab.js`, `assets/js/topic-decks.js` |
| 4 | [`toeic-part5-minitest`](./toeic-part5-minitest/SKILL.md) | 1. Học sâu TOEIC | P1 | Khuyến nghị sau #2 | `data/part5.json`, `assets/js/part5-test.js`, `index.html`, `assets/css/style.css`, `sw.js` |
| 5 | [`toeic-study-plan-missions`](./toeic-study-plan-missions/SKILL.md) | 1. Học sâu TOEIC | P1 | Không | `database/schema.sql`, `api/sync.js`, `assets/js/study-plan.js`, `index.html` |
| 6 | [`toeic-mic-shadowing`](./toeic-mic-shadowing/SKILL.md) | 1. Học sâu TOEIC | P2 | Không | `assets/js/mic-shadowing.js`, `index.html`, `assets/css/style.css`, `sw.js` |
| 7 | [`toeic-google-oauth-reset`](./toeic-google-oauth-reset/SKILL.md) | 2. Giữ chân & Tài khoản | P1 | Sau #1 (CORS) | `database/schema.sql`, `api/auth.js`, `login.html`, `assets/js/login.js`, Vercel Env |
| 8 | [`toeic-badges-streak-freeze`](./toeic-badges-streak-freeze/SKILL.md) | 2. Giữ chân & Tài khoản | P2 | Khuyến nghị sau #5 | `database/schema.sql`, `api/sync.js`, `assets/js/badges.js`, `index.html` |
| 9 | [`toeic-custom-decks`](./toeic-custom-decks/SKILL.md) | 2. Giữ chân & Tài khoản | P2 | Khuyến nghị sau #3 | `database/schema.sql`, `api/sync.js`, `assets/js/custom-decks.js`, `index.html` |
| 10 | [`toeic-android-apk-build`](./toeic-android-apk-build/SKILL.md) | 3. Kỹ thuật & Bảo mật | P3 | Sau khi chốt #1–#9 | `capacitor.config.json`, `scripts/build-www.js`, `android/`, Gradle signing |

## Nguyên tắc kiến trúc chung bắt buộc cho mọi Skill

1. **Giới hạn Vercel Hobby (tối đa 12 Serverless Functions):** Repo hiện đã có 10 file trong `api/` (`admin`, `auth`, `feedback`, `health`, `leaderboard`, `presence`, `sessions`, `sync`, `tts`, `vocab`). Không tạo file endpoint mới tùy tiện — hãy ghép qua query `?action=...` trên `api/auth.js`, `api/vocab.js`, hoặc đồng bộ JSONB qua `api/sync.js` (các file helper bắt đầu bằng `_` như `api/_cors.js` không bị tính vào giới hạn 12 functions).
2. **Offline-first + Cloud Sync:** Mọi tính năng học tập phải chạy được khi khách chưa đăng nhập (`localStorage`) và tự đồng bộ PostgreSQL qua `/api/sync` khi đã đăng nhập, không làm hồi sinh dữ liệu đã xóa và dọn sạch khi đăng xuất.
3. **Không phình to `app.js`:** Viết logic tính năng mới vào file riêng `assets/js/<ten-tinh-nang>.js` (giống mô hình `word-family.js` và `account-modal.js`), chỉ gắn hook tối giản trong `assets/js/app.js`.
4. **An toàn & Kiểm thử:** Luôn dùng `textContent` chống XSS, SQL có tham số hóa, đồng bộ `CACHE_NAME` + `?v=...` giữa HTML và `sw.js`, chạy `npm test` xanh 100% trước khi commit, và push đồng bộ cả 2 remote (`origin` và `vercel-repo`).
