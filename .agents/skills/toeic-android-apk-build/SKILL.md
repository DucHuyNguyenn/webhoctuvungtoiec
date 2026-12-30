---
name: toeic-android-apk-build
description: >-
  Package TOEIC Master into an installable Android .apk / Play Store .aab using
  the existing Capacitor configuration (capacitor.config.json and npm run
  mobile:build). Use when the user asks to build an Android APK, set up
  Capacitor Android, sign a release build, or test on an Android device.
---

# Skill: Đóng gói App Android (`.apk` / `.aab`) với Capacitor

Quy trình chuẩn biến bản web `TOEIC Master` thành ứng dụng Android gốc cài trực tiếp file `.apk` hoặc xuất bản lên Google Play (`.aab`), tận dụng sẵn `capacitor.config.json`, `scripts/build-www.js` và `assets/js/native-bridge.js`.

## 1. Kiểm tra điều kiện môi trường trước khi build

Chạy lệnh kiểm tra trước khi cài/build để báo rõ thiếu gì (tránh lỗi mơ hồ):
- Node.js `>= 18` (`node -v`)
- Java JDK 17 (`java -version` và biến `JAVA_HOME`)
- Android SDK / Android Studio (`ANDROID_HOME` hoặc `%LOCALAPPDATA%\Android\Sdk`, công cụ `adb`)

## 2. Chuẩn bị bản Web cho Native Container (Cực quan trọng!)

App Capacitor chạy web assets từ `https://localhost` bên trong WebView, nên các lời gọi tương đối `/api/...` cần trỏ đúng tới production server:

1. **Kiểm tra cấu hình `capacitor.config.json`:**
   - **Cách A (Khuyến nghị — Hybrid nhanh, luôn cập nhật API & dữ liệu mới):**
     - Giữ `webDir: "www"` cho vỏ offline-ready, và trong `assets/js/native-bridge.js` (hoặc `window.TOEIC_API_BASE`) tự động prefix mọi `fetch("/api/...")` bằng `https://webhoctuvungtoiecchomeomeo.vercel.app` khi `window.Capacitor?.isNativePlatform()` là `true`!
     - Đảm bảo `api/_cors.js` cho phép `https://localhost` và `capacitor://localhost` (xem skill `toeic-security-cors-ratelimit`).
   - **Cách B (Live Hosted Wrapper):** Cấu hình `server.url` trỏ tới `https://webhoctuvungtoiecchomeomeo.vercel.app` (nhanh nhưng phụ thuộc mạng khi mở app).
2. **Build thư mục `www/` sạch:**
   - Chạy `npm run mobile:build` (từ `scripts/build-www.js`) và xác nhận `www/` có đủ `index.html`, `login.html`, `admin.html`, `assets/`, `data/`, `manifest.json`, `sw.js` — KHÔNG chứa `.env`, `server/`, `api/`, `database/`.

## 3. Các bước khởi tạo & Build `.apk` Android

1. **Cài gói Capacitor & Plugins tương thích với `assets/js/native-bridge.js`:**
   - `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`
   - Plugins đã tích hợp sẵn trong `native-bridge.js`: `@capacitor/app`, `@capacitor/haptics`, `@capacitor/status-bar`, `@capacitor/local-notifications`.
2. **Khởi tạo & đồng bộ project Android:**
   - Nếu chưa có thư mục `android/`: chạy `npx cap add android`.
   - Đồng bộ bộ icon 3D mới (`assets/icons/icon-512.png`) vào Android adaptive icons (`mipmap-*/ic_launcher*.png` hoặc dùng `@capacitor/assets`).
   - Kiểm tra `android/app/src/main/AndroidManifest.xml` có quyền `INTERNET` (và `POST_NOTIFICATIONS` cho Android 13+ nếu dùng nhắc học hằng ngày).
   - Chạy `npm run mobile:build` → `npx cap sync android`.
3. **Xuất file Debug APK (cài thử ngay trên điện thoại):**
   - Trong `android/`: chạy `.\gradlew.bat assembleDebug`.
   - File đầu ra: `android/app/build/outputs/apk/debug/app-debug.apk`.
4. **Xuất Release APK / Play Store AAB (có chữ ký):**
   - Tạo keystore 1 lần ngoài repo (KHÔNG commit `.jks`/`.keystore` hay mật khẩu lên Git; thêm vào `.gitignore`):
     `keytool -genkey -v -keystore toeic-master-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias toeicmaster`
   - Đọc cấu hình ký từ biến môi trường hoặc `android/keystore.properties` (đã gitignore).
   - Chạy `.\gradlew.bat assembleRelease` (ra `.apk`) hoặc `.\gradlew.bat bundleRelease` (ra `.aab` cho CH Play).

## 4. Tiêu chí nghiệm thu (Verification)

- `npm test` vẫn xanh 100%, `git status` không lộ keystore hay file build tạm (`android/app/build/`, `*.keystore`, `*.jks` đã nằm trong `.gitignore`).
- Cài `app-debug.apk` lên máy thật / máy ảo Android (`adb install -r ...`) và xác minh:
  - Icon 3D TOEIC Master hiển thị sắc nét trên màn hình chính Android.
  - Đăng nhập, tải 2.240 từ từ Neon PostgreSQL, phát âm TTS US/UK, Haptics rung nhẹ, nút Back cứng Android đóng modal / xác nhận thoát đúng như `native-bridge.js`.
  - Tắt mạng (Airplane mode) vẫn mở được app và ôn Flashcard offline từ `data/vocab.json`.
