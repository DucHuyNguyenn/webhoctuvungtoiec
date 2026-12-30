---
name: toeic-modularize-codebase
description: >-
  Safely refactor the monolithic assets/js/app.js (~6,000 lines) and
  assets/css/style.css (~7,000 lines) into focused, maintainable modules without
  introducing a bundler or breaking PWA offline cache / Capacitor builds. Use
  when splitting app.js or style.css into smaller modules.
---

# Skill: Tách gọn Codebase (`app.js` & `style.css` Modularization)

Tách dần `assets/js/app.js` và `assets/css/style.css` thành các module nhỏ gọn, rõ trách nhiệm theo chiến lược **Strangler Fig (tách từng lát cắt an toàn, giữ nguyên không cần bundler/framework)** để dễ bảo trì và tránh regression.

## 1. Nguyên tắc an toàn bắt buộc

- **Không đưa Webpack/Vite/Framework vào** (giữ đúng kiến trúc Vanilla HTML/CSS/JS chạy thẳng trên Vercel, GitHub Pages và Capacitor).
- **Tách từng nhóm chức năng một**, mỗi bước phải chạy `npm test` + kiểm tra trình duyệt xanh rồi mới tách tiếp.
- **Mọi file JS/CSS mới tách ra** phải được khai báo đồng bộ ở cả 4 nơi:
  1. `index.html` (đúng thứ tự nạp script / stylesheet kèm `?v=XX`)
  2. `sw.js` (`ASSETS` với cùng `?v=XX` + nâng `CACHE_NAME`)
  3. `scripts/build-www.js` (kiểm tra tự động copy đủ thư mục `assets/js/` và `assets/css/`)
  4. `tests/verify.test.js` (kiểm tra cú pháp và đồng bộ `?v=XX`)

## 2. Sơ đồ tách Module khuyến nghị

### A. Frontend JavaScript (`assets/js/`)

Đặt namespace chung nhẹ `window.ToeicApp = window.ToeicApp || {}` (hoặc ES modules khi đã chuyển toàn bộ) theo thứ tự phụ thuộc từ dưới lên:

1. `assets/js/storage-state.js` — Các hằng `localStorage` keys, `safeLoadJSON`, cấu hình `XP_LEVELS`, hàm tính SM-2 (`computeSm2`), hàm dọn state khi logout.
2. `assets/js/tts-audio.js` — Dual-engine phát âm (`/api/tts` US/UK + Web Speech fallback + `0.75x` slow + trạng thái `.speaking`).
3. `assets/js/cloud-sync.js` — `scheduleCloudSync`, merge deletion-safe với `/api/sync`, trạng thái pill đồng bộ đám mây.
4. `assets/js/podcast-player.js` — Floating Podcast Mini-Player & Auto-Play rảnh tay.
5. `assets/js/quiz-engine.js` — 5 chế độ Quiz (MCQ, Dictation, Cloze, Matching, 60s Blitz) + vòng tròn kết quả.
6. `assets/js/history-heatmap.js` — Lịch sử phiên 40 từ, thống kê 4 chỉ số SRS, Heatmap 28 ngày.
7. `assets/js/leaderboard-ui.js` — XP/Levels, đồng bộ `/api/leaderboard`, modal BXH.
8. `assets/js/tour-help.js` — Interactive 5-step Spotlight Tour & Help modal.
9. `assets/js/motion-fx.js` — 3D card tilt/glare, swipe stamps, floating `+XP`, micro-sparkles, tap ripple, multi-shape confetti.
10. `assets/js/app.js` — Điều phối khởi tạo (`init`), Flashcard core, Auth session & kết nối các module trên.

### B. Stylesheets (`assets/css/`)

Tách thành 5 file CSS theo lớp từ nền lên chi tiết (giữ đúng thứ tự cascade để không đổi 1px giao diện!):

1. `assets/css/tokens.css` — `:root`, `[data-theme="dark"]`, reset, typography, background aurora.
2. `assets/css/layout.css` — Header desktop/mobile 2-row, Band selector, Mode tabs dock, Session bar, Safe-area.
3. `assets/css/flashcard.css` — 3D Flashcard, ví dụ song ngữ, Word Family, SRS actions, Star/Note, Study tools.
4. `assets/css/quiz-history.css` — 5 chế độ Quiz, Matching, Blitz, Wrong Words, Session History, Heatmap.
5. `assets/css/modals-motion.css` — Tất cả Modal (Add Word, Quick Dict, Leaderboard, Help, Account, Feedback), Podcast bar, Tour Spotlight, Motion v5 & `prefers-reduced-motion`.

## 3. Quy trình thực hiện từng lát cắt (Slice-by-Slice)

1. Chọn 1 lát cắt độc lập nhất trước (khuyến nghị bắt đầu từ `motion-fx.js` hoặc `tour-help.js` cho JS; `tokens.css` cho CSS).
2. Di chuyển mã nguyên vẹn sang file mới, kiểm tra mọi biến/DOM ref chia sẻ qua `window.ToeicApp` hoặc tham số khởi tạo rõ ràng.
3. Cập nhật `index.html` + `sw.js` (`CACHE_NAME` + `?v=XX`), chạy `node --check` trên tất cả file JS và kiểm tra cân bằng dấu ngoặc `{}` cho mọi file CSS.
4. Chạy `npm test` và đối chiếu giao diện desktop (1280px) + mobile (390px) trước khi chuyển sang lát cắt tiếp theo.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, 0 lỗi console khi mở `index.html`, `login.html`, `admin.html`.
- Kiểm tra toàn bộ luồng cốt lõi vẫn hoạt động y nguyên: lật/vuốt Flashcard, nghe giọng US/UK, 5 chế độ Quiz, Podcast, Cloud Sync, Tour, Mobile header 2 hàng, và `npm run mobile:build` xuất `www/` sạch sẽ.
