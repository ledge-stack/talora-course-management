# Talora for Android and iOS

This Expo React Native workspace is the starting point for new native development. The first slice supports existing-account sign-in and the student's authorized weekly timetable. Registration and account verification currently use the website. The app keeps its bearer token in memory for the active session.

From `apps/native`, use Node.js 22.13+ or 24.3+ and run `npm ci`. The native client uses its own lockfile. Set `EXPO_PUBLIC_TALORA_API_URL` to the HTTPS origin of the Talora service. Run `npm run start` for Expo or `npm run android` with the Android SDK and an emulator configured.

The EAS `preview` profile builds an APK. The `production` profile builds an Android App Bundle for the Play Store. Link the app to the team's Expo project and set up signing before the first release. After publishing an installable build, configure `NEXT_PUBLIC_TALORA_ANDROID_DOWNLOAD_URL` in the web deployment and redeploy. Android visitors then see **Download Talora for Android** on the sign-in page.
