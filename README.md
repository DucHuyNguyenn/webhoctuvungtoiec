# TOEIC Master — Flashcard & Quiz 500–900

Ứng dụng học 1.120+ từ vựng TOEIC (500–900) với Flashcard, Bài Test 40 từ đồng bộ, Sổ từ sai, hỗ trợ **PostgreSQL API**, **thêm từ mới kèm ảnh minh họa**, và tương thích cả **Vercel** lẫn **GitHub Pages**.

## Chạy trên máy với PostgreSQL 16

1. Cài dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` thành `.env` và điền mật khẩu user `postgres`:
   ```env
   DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/toeic_vocab
   PORT=3000
   ```
3. Khởi tạo database `toeic_vocab`, tạo bảng `vocab` và import 1.120 từ từ `vocab.json`:
   ```bash
   npm run db:init
   ```
4. Chạy server:
   ```bash
   npm start
   ```
   Mở trình duyệt tại `http://localhost:3000`.

## Deploy lên Vercel (Có API + PostgreSQL thật)

1. Import repo `DucHuyNguyenn/webhoctuvungtoiec` tại [vercel.com/new](https://vercel.com/new).
2. Vào tab **Storage** trong project Vercel → **Create Database** → chọn **Neon** (Postgres miễn phí) và connect vào project (Vercel sẽ tự gắn `DATABASE_URL`).
3. Redeploy — API `/api/vocab` sẽ tự tạo bảng và tự seed 1.120 từ ở lần truy cập đầu tiên.

## API Endpoints

- `GET /api/health` — Kiểm tra trạng thái server & PostgreSQL.
- `GET /api/vocab` — Lấy toàn bộ từ vựng (có thể lọc `?level=500-600`).
- `POST /api/vocab` — Thêm từ vựng mới trực tiếp vào PostgreSQL (hỗ trợ `image_url` dạng URL hoặc ảnh upload).
- `DELETE /api/vocab?id=<id>` — Xóa từ theo ID.
