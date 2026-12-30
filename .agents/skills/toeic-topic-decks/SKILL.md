---
name: toeic-topic-decks
description: >-
  Implement TOEIC Topic Decks filtering (12 workplace topics across all 2,240+ words)
  for TOEIC Master. Use when the user asks to tag vocabulary by TOEIC topics, filter
  flashcards/quizzes by topic, or add topic filters to the study app and admin portal.
---

# Skill: Lọc học theo Chủ đề TOEIC (Topic Decks)

Gắn thẻ chủ đề TOEIC chuẩn cho toàn bộ kho từ vựng (`data/vocab.json` + bảng `vocab` trong PostgreSQL) và bổ sung bộ lọc học Flashcard / Quiz theo cụm chủ đề.

## 1. Danh mục 12 Chủ đề chuẩn TOEIC (`TOPIC_CATALOG`)

Chỉ dùng đúng 12 mã `slug` sau để đồng bộ giữa JSON, PostgreSQL, Frontend và Admin:

| Slug | Nhãn tiếng Việt | Ví dụ phạm vi |
| :--- | :--- | :--- |
| `office` | Văn phòng & Hành chính | lịch họp, thiết bị, email, quy trình nội bộ |
| `hr` | Nhân sự & Tuyển dụng | ứng viên, đào tạo, đánh giá, phúc lợi |
| `finance` | Tài chính & Kế toán | ngân sách, hóa đơn, thuế, kiểm toán, ngân hàng |
| `marketing` | Marketing & Bán hàng | quảng cáo, khuyến mãi, thương hiệu, khách hàng |
| `contracts` | Hợp đồng & Pháp lý | điều khoản, đàm phán, tuân thủ, sở hữu trí tuệ |
| `logistics` | Vận chuyển & Kho bãi | giao hàng, chuỗi cung ứng, tồn kho, hải quan |
| `travel` | Du lịch & Khách sạn | đặt phòng, sân bay, công tác, sự kiện |
| `dining` | Nhà hàng & Mua sắm | thực đơn, bán lẻ, đổi trả, dịch vụ khách hàng |
| `tech` | Công nghệ & CNTT | phần mềm, bảo mật, hệ thống, dữ liệu |
| `manufacturing` | Sản xuất & Kỹ thuật | nhà máy, kiểm soát chất lượng, bảo trì, R&D |
| `corporate` | Chiến lược & Quản trị | M&A, lãnh đạo, đầu tư, bất động sản, kinh tế |
| `grammar` | Từ nối & Part 5 | giới từ, liên từ, trạng từ học thuật/ngữ pháp |

## 2. Hợp đồng Dữ liệu & DB

- **`data/vocab.json`:** Thêm trường `"topic": "<slug>"` cho mỗi từ (mặc định hợp lệ trong 12 slug trên).
- **`database/schema.sql` & `api/_db.js`:**
  - Thêm cột idempotent: `ALTER TABLE vocab ADD COLUMN IF NOT EXISTS topic VARCHAR(32) NOT NULL DEFAULT 'office';`
  - Thêm index: `CREATE INDEX IF NOT EXISTS vocab_topic_idx ON vocab (topic);`
  - Trong `api/_db.js`, thêm hàm `backfillTopicsFromVocabJson(db)` chạy 1 lần khi phát hiện từ seed chưa có `topic` hoặc cập nhật qua `app_meta` key `topic_backfill_v1`.
- **`api/vocab.js` & `api/admin.js`:**
  - Whitelist 12 `topic` hợp lệ; hỗ trợ nhận `topic` khi `POST`/`PUT`/`PATCH` và lọc `?topic=<slug>` khi `GET`.
  - Không tạo file serverless function mới.

## 3. Các bước triển khai chi tiết

1. **Phân loại 2.240+ từ trong `data/vocab.json`:**
   - Viết script Node tạm trong `scratch/` phân loại theo từ khóa + POS (`prep`/`conj`/`adv` -> `grammar`), sau đó chia 4 subagent song song (theo 4 band `500-600`..`800-900`) rà soát & chuẩn hóa 100% nhãn `topic` cho chính xác ngữ cảnh TOEIC.
   - Kiểm tra audit: 100% từ có `topic` thuộc đúng 12 slug, phân bố hợp lý, 0 từ lỗi/trùng.
2. **Cập nhật Database & API:**
   - Sửa `database/schema.sql`, `api/_db.js`, `api/vocab.js`, `api/admin.js`.
   - Khi thêm từ mới trong modal `index.html` và `admin.html`, thêm `<select id="addWordTopic">` với 12 chủ đề.
3. **Tạo module `assets/js/topic-decks.js` + UI trong `index.html` & `assets/css/style.css`:**
   - Thêm thanh chip chủ đề cuộn ngang gọn gàng (hoặc dropdown + chip "Tất cả chủ đề") ngay dưới thanh chọn Band hoặc trong `session-bar`.
   - Hiển thị số từ và % đã thuộc cho từng chủ đề; khi chọn 1 chủ đề, tạo bộ học Flashcard & Quiz trực tiếp từ các từ thuộc chủ đề đó (tôn trọng `skippedIds` và lưu tiến độ SRS/progress dùng chung theo `word.id`).
   - Hỗ trợ kết hợp lọc: **Theo Chủ đề toàn bộ** hoặc **Band + Chủ đề**.
   - Dùng `textContent` cho mọi nhãn động; đảm bảo responsive `320px–1280px` và Light/Dark mode.
4. **Cập nhật Cache-busting & Tests:**
   - Thêm `assets/js/topic-decks.js?v=XX` vào `index.html` và `sw.js`, nâng `CACHE_NAME`.
   - Bổ sung test kiểm tra mọi từ trong `data/vocab.json` có `topic` hợp lệ vào `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100% (bao gồm kiểm tra `topic` cho đủ 2.240+ từ).
- `node --check api/_db.js api/vocab.js api/admin.js assets/js/topic-decks.js assets/js/app.js assets/js/admin.js`.
- Test thực tế chọn 1 chủ đề (vd `finance`): Flashcard, 5 chế độ Quiz, và Admin filter đều hiển thị đúng tập từ của chủ đề đó; offline fallback vẫn hoạt động.
