# Hướng dẫn cài & build App điện thoại Android / iOS (TOEIC Master)

## Cách 1: Cài trực tiếp lên iPhone & Android (PWA — Miễn phí, chạy ngay hôm nay)
Web đã đạt chuẩn PWA đầy đủ (icon PNG 192/512, `apple-touch-icon` 180px, full-screen không thanh địa chỉ, thanh tab dưới đáy kiểu app native, phát âm MP3 US/UK):

- **Trên Android (Chrome / Edge / Samsung Internet)**:
  1. Mở https://webhoctuvungtoiecchomeomeo.vercel.app/
  2. Bấm nút **"Cài App"** trên web (hoặc bấm menu `⋮` → **Cài đặt ứng dụng / Thêm vào màn hình chính**).
- **Trên iPhone / iPad (Safari)**:
  1. Mở https://webhoctuvungtoiecchomeomeo.vercel.app/ bằng **Safari**.
  2. Bấm nút **Chia sẻ (Share ↑)** ở thanh dưới cùng → chọn **Thêm vào Màn hình chính (Add to Home Screen)** → **Thêm**.

---

## Cách 2: Đóng gói file cài đặt Native `.apk` (Android) & `.ipa` (iOS) bằng Capacitor
Dự án đã có sẵn file [capacitor.config.json](../capacitor.config.json) kết nối trực tiếp tới backend Vercel + Neon PostgreSQL (`https://webhoctuvungtoiecchomeomeo.vercel.app`).

### Build Android (`.apk` / `.aab`) trên Windows/macOS:
Yêu cầu: đã cài **Android Studio** & **JDK 17+**.
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
npx cap open android
```
Trong Android Studio → menu **Build → Build Bundle(s) / APK(s) → Build APK(s)** để xuất file `.apk` cài thẳng vào điện thoại Android hoặc đăng Google Play.

### Build iOS (`.ipa`) trên macOS:
Yêu cầu: máy **Mac** đã cài **Xcode** & **CocoaPods** (iOS chỉ build được trên macOS).
```bash
npm install @capacitor/core @capacitor/cli @capacitor/ios
npx cap add ios
npx cap sync ios
npx cap open ios
```
Trong Xcode → chọn thiết bị iPhone hoặc **Product → Archive** để cài lên iPhone / đẩy lên App Store / TestFlight.
