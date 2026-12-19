# Aashrya Hub — Mobile Frontend (`mobile/`)

Native Flutter (Dart) Material 3 application for Android and iOS serving **Owner** and **Tenant** workflows against the shared `backend/` REST API (`clientType: "mobile"`).

> Never a WebView wrapper; all calculations, permissions, and payment verifications happen strictly on `backend/`.

## Implemented Tech Stack & Screens

- **Framework**: Flutter & Dart (Material 3)
- **State & Navigation**: Riverpod (`flutter_riverpod`) + GoRouter (`go_router` role guards)
- **Networking & Storage**: Dio (`dio`) with bearer JWT + single-flight refresh on `401`, offline connectivity detection (`OfflineBanner`), and `flutter_secure_storage` (`EncryptedSharedPreferences` / Keychain)
- **Owner & Tenant Feature Screens**: Auth/OTP/Password Reset, Portfolio Overview, Residential/Commercial/Warehouse Properties & Units, Invitation Onboarding & Approvals, Monthly Billing & Offline Proof Submission, UPI Intent Gateway Checkout, Expenses, Maintenance Tickets + Comments, Owner–Tenant Messaging, Owner Rent Collection Setup & Settlements, Security Deposit Ledger, KYC/Agreement Document Vault, Notifications, and AI Assistant.

## Building an Installable Android APK (Phase 3)

### Prerequisites
1. Install **Flutter SDK (`>= 3.24`)**, **JDK 17**, and **Android SDK (API 34)**.
2. Ensure your `backend/` API is running at a verified **HTTPS** URL backed by Turso with real (non-demo) storage & notification providers configured.
3. For release signing, create a keystore (never commit `.jks` or `key.properties`):
   ```powershell
   keytool -genkey -v -keystore e:\aashrya-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias aashrya
   ```
   Create `mobile/android/key.properties` (`storePassword`, `keyPassword`, `keyAlias=aashrya`, `storeFile=e:/aashrya-release.jks`).

### Build Locally via PowerShell Script
```powershell
Set-Location "e:\Aashrya hub main\mobile"
.\scripts\build_apk.ps1 -ApiBaseUrl "https://<YOUR_VERIFIED_BACKEND_DOMAIN>/api/v1"
```

Alternatively, trigger **Actions -> Aashrya Hub CI -> Run workflow (`workflow_dispatch`)** on GitHub and pass your verified HTTPS `api_base_url` to download the `aashrya-hub-android-apk` artifact (`app-release.apk`).

### Install & Test on an Android Phone
1. Enable **USB Debugging** on your Android phone (or transfer `app-release.apk` directly to the phone).
2. Install via ADB:
   ```powershell
   adb install -r "e:\Aashrya hub main\mobile\build\app\outputs\flutter-apk\app-release.apk"
   ```
3. Verify on physical hardware:
   - Register/OTP verify, sign in as Owner & Tenant, test token refresh/app resume, create property/unit, generate bill, submit offline proof / UPI Intent handoff, create maintenance ticket, send message, record expense, and verify deposit ledger.
