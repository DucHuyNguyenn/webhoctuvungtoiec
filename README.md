# TOEIC Master — Flashcard, Quiz & Admin Portal (500–900)

Ứng dụng học **2.240+ từ vựng TOEIC (500–900)** full-stack với **PostgreSQL (Local & Neon on Vercel)**, phát âm **US/UK MP3**, chế độ **Nghe & Gõ từ (Dictation)**, **Lịch sử phiên học không trùng lặp**, **Tab Cá nhân & đồng bộ đám mây**, **Phân quyền Admin/User**, **Admin Portal độc lập**, **Hộp thư Góp ý** và hỗ trợ cài thành **App điện thoại Android & iOS (PWA / Capacitor)**.

## Tính năng chính

- **Học Flashcard 3D & Ôn tập SRS**: tô sáng từ mục tiêu ngay trong câu ví dụ, hiển thị **Word Family (họ từ vựng)** ngay trên mặt sau thẻ, chuỗi ngày học (Daily Streak 🔥), ảnh minh họa, phím tắt.
- **Phát âm chuẩn Mobile (US 🇺🇸 / UK 🇬🇧 + 0.75x)**: phát MP3 qua `/api/tts` bằng HTML5 `<audio>` (tương thích iOS Safari, Android Chrome, Zalo/FB WebView), phát lại tức thì 0ms và fallback Web Speech API khi offline.
- **Bài Test đa chế độ**: Trắc nghiệm 4 đáp án, **Nghe & Gõ từ (Dictation)** có gợi ý từng chữ cái, Điền khuyết (Cloze), Ghép cặp (Matching) và Blitz 60 giây; tự lưu câu sai vào **Sổ từ sai**.
- **Tab Cá nhân, Mục tiêu ngày & Backup/Restore JSON**: theo dõi tiến độ học theo mục tiêu hàng ngày, xuất/nhập dữ liệu học tập dưới dạng **JSON**, đổi hồ sơ (tên hiển thị, email) và **đổi mật khẩu** trực tiếp trong ứng dụng.
- **Lịch sử phiên học không trùng từ**: tự động lưu từng bộ 40 từ lên PostgreSQL, ưu tiên chọn từ chưa từng học khi đổi bộ mới và lưu điểm Test cao nhất.
- **Đăng nhập / Đăng ký (`login.html`) & Trang Quản trị (`admin.html`)**:
  - Theo dõi người dùng **Trực tuyến Realtime** (gộp trùng đa tab).
  - Quản lý **Danh sách User** chia 3 nhóm **Admin · User · Khách**, đổi quyền & xóa user.
  - Quản lý **Kho Từ vựng** lọc theo **Mốc TOEIC (`500–900`)** kết hợp **Loại từ (`n`, `v`, `adj`, `adv`, `n/v...`, `khác`)**.
  - **Hộp thư Góp ý (Feedback)** nhận đánh giá sao + nội dung từ người dùng.
- **App Mobile Android & iOS**: PWA full-screen có thanh tab dưới đáy, Bottom Sheet modal, icon PNG 192/512/180 và sẵn cấu hình Capacitor ([docs/MOBILE_APP_GUIDE.md](docs/MOBILE_APP_GUIDE.md)).

## Cấu trúc thư mục

```text
webhoctuvungtoiec/
├── index.html               # Trang học bài (Flashcard, Test, Sổ từ sai, Lịch sử)
├── login.html               # Màn hình Đăng nhập / Đăng ký riêng
├── admin.html               # Trang Quản trị Admin độc lập
├── manifest.json            # Cấu hình PWA
├── sw.js                    # Service Worker (network-first, bỏ qua /api/*)
├── capacitor.config.json    # Cấu hình đóng gói App Native Android / iOS
├── assets/
│   ├── css/                 # style.css, pages.css
│   ├── js/                  # app.js, account-modal.js, word-family.js, login.js, admin.js, native-bridge.js, pwa-install.js
│   └── icons/               # icon.svg, icon-192.png, icon-512.png, apple-touch-icon.png
├── data/
│   └── vocab.json           # Bộ dữ liệu gốc 2.240 từ TOEIC
├── api/                     # Vercel Serverless Functions (dùng chung với server local)
│   ├── _db.js, _auth.js
│   ├── auth.js, vocab.js, sessions.js, sync.js, leaderboard.js, presence.js, admin.js, feedback.js, tts.js, health.js
├── database/
│   ├── schema.sql           # Schema PostgreSQL (users, vocab, study_sessions, user_presence, feedback, user_learning_state)
│   └── seed.js              # Script npm run db:init
├── server/
│   └── index.js             # Local Node HTTP server (không phụ thuộc Express)
├── scripts/
│   └── build-www.js         # Build gói tĩnh www/ cho Capacitor (`npm run mobile:build`)
├── tests/
│   └── verify.test.js       # Bộ kiểm thử tự động (`npm test`)
└── docs/
    └── MOBILE_APP_GUIDE.md  # Hướng dẫn cài PWA & build .apk / .ipa
```

## Chạy trên máy với PostgreSQL 16

```bash
npm install
cp .env.example .env         # Điền mật khẩu PostgreSQL vào DATABASE_URL
npm run db:init              # Tạo DB, bảng & seed 2.240 từ
npm start                    # Chạy tại http://localhost:3000
npm test                     # Chạy bộ kiểm thử tự động (Node test runner)
npm run mobile:build         # Đóng gói thư mục www/ cho Capacitor Android / iOS
```

## Deploy lên Vercel + Neon PostgreSQL

1. Import repo vào [vercel.com/new](https://vercel.com/new).
2. Trong tab **Storage** → tạo **Neon Postgres** miễn phí và nối vào project.
3. Deploy — API sẽ tự khởi tạo toàn bộ bảng, tài khoản Admin mặc định (khi cấu hình `ADMIN_USERNAME` & `ADMIN_PASSWORD`) và 2.240 từ ở lần truy cập đầu tiên.
