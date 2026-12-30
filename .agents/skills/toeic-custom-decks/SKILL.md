---
name: toeic-custom-decks
description: >-
  Implement Personal Custom Decks allowing users to create private vocabulary
  folders, quick-paste word lists or import CSV, and practice Flashcards & Quizzes
  on their own decks with cloud sync. Use when the user asks for custom decks,
  personal word folders, or user CSV/bulk word import.
---

# Skill: Bộ từ cá nhân (Custom Decks)

Cho phép từng người học tự tạo **thư mục từ vựng riêng** (vd: *"Từ mới đề ETS 2024"*, *"Từ hay sai Part 7"*), thêm từ từ kho 2.240+ từ sẵn có HOẶC dán nhanh danh sách từ mới / nhập CSV để học Flashcard & Quiz riêng.

## 1. Hợp đồng Dữ liệu & Giới hạn an toàn

- **Cấu trúc 1 Custom Deck:**
  ```json
  {
    "id": "deck_1735500000_a1b2",
    "name": "Từ mới đề ETS 2024",
    "color": "#4f46e5",
    "wordIds": [12, 45, 88],
    "customItems": [
      {
        "id": "cw_1735500001_1",
        "word": "reimburse",
        "pos": "v",
        "ipa": "/ˌriː.ɪmˈbɜːrs/",
        "meaning": "hoàn tiền, bồi hoàn",
        "example": "The company will reimburse your travel expenses.",
        "examples": [{ "en": "The company will reimburse your travel expenses.", "vi": "Công ty sẽ hoàn lại chi phí công tác cho bạn." }],
        "level": "custom"
      }
    ],
    "updatedAt": 1735500000000
  }
  ```
- **Giới hạn hợp lý (chống phình payload sync):** Tối đa **20 bộ thẻ/user**, tối đa **200 từ/bộ**, tên bộ tối đa 60 ký tự.
- **LocalStorage key mới:** `toeic_custom_decks_v1` (mảng decks + `deletedIds` để xóa không bị hồi sinh khi sync; nhớ dọn sạch khi `logout`).
- **PostgreSQL (`database/schema.sql`, `api/_db.js`, `api/sync.js`):**
  - Thêm 1 cột JSONB vào `user_learning_state` (không cần tạo bảng mới hoặc API file mới):
    `ALTER TABLE user_learning_state ADD COLUMN IF NOT EXISTS custom_decks JSONB NOT NULL DEFAULT '[]'::jsonb;`
  - Validate & giới hạn dung lượng payload trong `api/sync.js`.

## 2. Tính năng Cốt lõi & UX

1. **Quản lý Bộ từ cá nhân (`assets/js/custom-decks.js`):**
   - Nút/tab **"Bộ của tôi"** trong modal Tra từ nhanh hoặc ngay cạnh thanh công cụ học.
   - Tạo / đổi tên / đổi màu / xóa bộ thẻ (có hộp thoại xác nhận).
   - **3 cách thêm từ siêu nhanh:**
     - **Từ nút trên mặt sau Flashcard:** Nút `📁 Lưu vào bộ` cạnh nút Gắn sao `⭐`.
     - **Dán nhanh nhiều dòng (Quick Paste):** Hỗ trợ định dạng linh hoạt `word - meaning`, `word | pos | meaning | example`, hoặc `word, meaning` (tự động nhận diện từ đã có sẵn trong 2.240 từ để điền sẵn IPA + 3 ví dụ!).
     - **Nhập / Xuất file CSV:** Đọc bằng `FileReader` (không dùng thư viện ngoài), lọc trùng không phân biệt hoa/thường trong cùng bộ.
2. **Học & Kiểm tra trên Bộ cá nhân:**
   - Thêm nguồn học `practiceSource = "custom_deck"` trong `app.js`:
     - Nút **"Học Flashcard"** và **"Làm Bài Test"** (hỗ trợ đủ MCQ, Dictation, Cloze, Matching, Blitz; nếu bộ có `< 4` từ thì tự lấy đáp án nhiễu từ `allVocab` để MCQ vẫn hoạt động trơn tru!).
     - Thanh `session-bar` hiển thị rõ tên bộ thẻ đang học + nút **"Quay về phiên 40 từ"**.
   - **Bảo mật XSS:** Toàn bộ tên bộ thẻ, từ, nghĩa, ví dụ do user nhập bắt buộc render bằng `textContent`.

## 3. Các bước triển khai chi tiết

1. Cập nhật `database/schema.sql`, `api/_db.js`, `api/sync.js` cho cột `custom_decks` + validation độ dài.
2. Tạo module `assets/js/custom-decks.js` (expose `window.ToeicCustomDecks` kèm hàm thuần `parseQuickPasteLines(rawText, vocabIndex)` để test được trong Node).
3. Gắn nút `📁` trên Flashcard và modal quản lý Bộ thẻ trong `index.html`, nối hook `practiceSource === "custom_deck"` trong `assets/js/app.js`, dọn `toeic_custom_decks_v1` khi logout.
4. Thêm style trong `assets/css/style.css` (Light/Dark + responsive 320px+), cập nhật `sw.js` (`CACHE_NAME` + `?v=...`).
5. Thêm unit test cho `parseQuickPasteLines` và chống trùng trong `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check api/sync.js assets/js/custom-decks.js assets/js/app.js`.
- Test dán 5 dòng văn bản hỗn hợp (có cả từ trùng trong kho 2.240 từ và từ hoàn toàn mới) → tạo bộ thành công, học Flashcard & Quiz MCQ/Matching mượt mà, thử nhập payload `<script>alert(1)</script>` vào tên bộ không bị chạy XSS, xóa bộ và reload không bị hồi sinh.
