---
name: toeic-part5-minitest
description: >-
  Build the timed TOEIC Part 5 Mini-Test (10/20/30 ETS-style grammar & vocabulary
  incomplete-sentence questions with Vietnamese explanations) for TOEIC Master.
  Use when the user asks to add Part 5 practice tests or timed grammar/vocab drills.
---

# Skill: Mini-Test TOEIC Part 5 (10–30 câu bấm giờ + Giải thích)

Xây dựng chế độ luyện đề **TOEIC Part 5 (Incomplete Sentences)** sát chuẩn đề ETS với ngân hàng câu hỏi có cấu trúc, đồng hồ đếm ngược, phân loại dạng bẫy (Từ loại, Giới từ/Liên từ, Từ vựng ngữ cảnh, Thì/Dạng động từ) và giải thích tiếng Việt ngắn gọn ngay sau khi làm.

## 1. Cấu trúc dữ liệu `data/part5.json`

Tạo file tĩnh `data/part5.json` (hoạt động cả offline PWA và không tốn thêm Serverless Function):

```json
{
  "id": 1,
  "band": "600-700",
  "category": "word_form",
  "question": "All employees must submit their expense reports ------- Friday afternoon.",
  "options": ["before", "during", "between", "among"],
  "answerIndex": 0,
  "explanation": "Trước mốc thời gian cụ thể 'Friday afternoon' dùng giới từ 'before' (trước khi). 'during' đi với khoảng thời gian, 'between/among' chỉ vị trí hoặc số lượng.",
  "relatedWord": "submit"
}
```

- `category` chỉ thuộc 4 nhóm: `word_form` (Từ loại), `vocab` (Từ vựng ngữ cảnh), `prep_conj` (Giới từ & Liên từ), `verb_tense` (Thì & Dạng động từ).
- Giai đoạn 1 biên soạn tối thiểu **120 câu chất lượng cao** (30 câu mỗi mốc `500-600`, `600-700`, `700-800`, `800-900`), dùng 4 subagent song song và chạy script kiểm định JSON.

## 2. Cấu trúc UI & Trải nghiệm làm bài

1. **Vị trí truy cập:**
   - Thêm nút chế độ **Part 5** trong `.quiz-mode-switch` (hoặc thẻ chọn nhanh trong tab `Bài Test`), có thanh tùy chọn trước khi bắt đầu:
     - Số câu: **10 câu (4 phút)** · **20 câu (8 phút)** · **30 câu (12 phút)** — đúng chuẩn tốc độ ~24 giây/câu của đề thi TOEIC thật.
     - Mức độ: Theo mốc hiện tại hoặc Trộn tất cả.
     - Chế độ xem giải thích: **Xem ngay sau từng câu** (Luyện tập) hoặc **Nộp bài mới chấm** (Thi thử thật).
2. **Màn hình làm bài (`assets/js/part5-test.js`):**
   - Đồng hồ đếm ngược, thanh đánh số câu nhảy nhanh (question navigator 1..30), đánh dấu cờ câu phân vân.
   - Đáp án A/B/C/D hỗ trợ phím tắt `1-4` hoặc `A-D`, `Enter` sang câu kế.
   - Khi nộp bài / xem đáp án: hiển thị tỷ lệ đúng, điểm ước lượng theo 4 nhóm kỹ năng (`Từ loại`, `Từ vựng`, `Giới từ/Liên từ`, `Động từ`), cộng XP hợp lệ (gọi `addXp` có giới hạn chuẩn của `api/leaderboard.js`), và nút **"+ Lưu từ liên quan vào Sổ từ sai"** nếu `relatedWord` khớp trong `allVocab`.
3. **Lưu lịch sử & Offline:**
   - Lưu lịch sử điểm Part 5 vào `localStorage` key `toeic_part5_history_v1` (tối đa 30 lần gần nhất).

## 3. Các bước triển khai chi tiết

1. Tạo `data/part5.json` bằng 4 subagent song song (mỗi band 30 câu), chạy script Node kiểm tra: `id` duy nhất, `options.length === 4`, `answerIndex` trong `0..3`, `question` có dấu chỗ trống `-------`, `explanation` tiếng Việt rõ ràng.
2. Tạo `assets/js/part5-test.js` tách biệt hoàn toàn với `app.js`, expose `window.ToeicPart5` với các hàm `init()`, `open()`, `stop()`.
3. Thêm markup container `#part5Box` vào `index.html`, style Light/Dark & mobile 320px+ trong `assets/css/style.css`.
4. Thêm `./data/part5.json` và `./assets/js/part5-test.js?v=XX` vào `sw.js` (`ASSETS`), nâng `CACHE_NAME` và cập nhật `scripts/build-www.js` (nếu cần copy `data/part5.json`).
5. Thêm unit test xác thực `data/part5.json` vào `tests/verify.test.js`.

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` xanh 100%, `node --check assets/js/part5-test.js assets/js/app.js`.
- Chạy thử 1 bài 10 câu (chế độ Luyện tập) và 1 bài 10 câu (chế độ Thi thử bấm giờ): hết giờ tự nộp bài, giải thích hiển thị không lỗi XSS (`textContent`), XP cộng đúng và đồng bộ bình thường.
- Kiểm tra responsive trên `360px` và `1280px` ở cả Light & Dark mode.
