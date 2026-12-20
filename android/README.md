# ISMAGLOBAL Android (Trusted Web Activity)

Application ID: `com.ismaglobal.app`  
Web origin: `https://gestion-p5z4.onrender.com`

## Architecture
This Android package wraps the existing ISMAGLOBAL PWA as a Trusted Web Activity (TWA). The website remains the source of truth; no database migration or production-data modification is required.

## Before building
1. Confirm the production website is live and the PWA manifest/icons are reachable over HTTPS.
2. Install Node.js, Java JDK and Android SDK on the build machine.
3. Install Bubblewrap: `npm install -g @bubblewrap/cli`.
4. From the repository root run: `bubblewrap doctor`, then `bubblewrap update` or initialize using `twa-manifest.json` as instructed by the installed Bubblewrap version.
5. Generate a signing keystore locally. Keep it in a secure backup outside Git. Never commit the keystore, passwords, or signing secrets.
6. Build a signed Android App Bundle (AAB) for Play Console and an APK for device testing.

## Digital Asset Links (required for full-screen TWA)
After the release signing certificate is created, obtain its SHA-256 fingerprint and publish:
`public/.well-known/assetlinks.json`

Use the exact package name `com.ismaglobal.app` and the SHA-256 fingerprint of the certificate used to sign the Play Store app. If Play App Signing is enabled, include the Play app-signing certificate fingerprint (and, if needed for local testing, the upload certificate separately). Do not publish placeholder fingerprints.

Expected JSON structure:
```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "com.ismaglobal.app",
      "sha256_cert_fingerprints": ["REPLACE_WITH_REAL_SHA256_FINGERPRINT"]
    }
  }
]
```

Verify the final URL returns JSON with HTTP 200:
`https://gestion-p5z4.onrender.com/.well-known/assetlinks.json`

## Security and release checklist
- Keep signing keys and passwords out of GitHub and chat.
- Test login, logout, session expiry, password recovery, billing, navigation and file/print flows on Android.
- Verify tenant isolation and role restrictions remain enforced by the server.
- Confirm privacy policy, Data safety answers, app access instructions and Play Store listing before submission.
- Do not claim Play Store publication until Google Play review approves the release.

## Versioning
Start at versionName `1.0.0`, versionCode `1`. Increment versionCode for every Play Store upload.
