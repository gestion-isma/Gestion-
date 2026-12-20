# ISMAGLOBAL Android test

This project builds a debug APK for installation and interface testing on Android devices. It loads the production web application at https://gestion-p5z4.onrender.com.

Builds are started by GitHub Actions when files in this directory change. The debug package ID is `com.ismaglobal.app.debug` and is separate from the future Play Store package.

Do not use this test build for destructive operations or production data entry.
