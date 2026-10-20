# Talora Mobile Application (Flutter)

Flutter student client for Talora's `/api/v1` API.

## Prerequisites
- Flutter SDK `>=3.0.0`
- Dart SDK `>=3.0.0`

## Development
```bash
# Get Flutter dependencies
flutter pub get

# Run against a local API from the Android emulator
flutter run --dart-define=TALORA_API_BASE_URL=http://10.0.2.2:3000/api/v1
```

Set `TALORA_API_BASE_URL` for every build. Release builds reject non-HTTPS URLs:

```bash
flutter build appbundle \
  --dart-define=TALORA_API_BASE_URL=https://api.example.edu/api/v1
```

Phone verification uses Firebase Auth. Supply the public client configuration
from the Firebase project when building a configured app; Android and iOS have
separate Firebase app IDs. No Firebase configuration file or service account is
committed:

```bash
flutter run \
  --dart-define=TALORA_API_BASE_URL=http://10.0.2.2:3000/api/v1 \
  --dart-define=FIREBASE_API_KEY=your_firebase_api_key \
  --dart-define=FIREBASE_ANDROID_APP_ID=your_android_app_id \
  --dart-define=FIREBASE_IOS_APP_ID=your_ios_app_id \
  --dart-define=FIREBASE_WEB_APP_ID=your_web_app_id \
  --dart-define=FIREBASE_MESSAGING_SENDER_ID=your_sender_id \
  --dart-define=FIREBASE_PROJECT_ID=your_project_id
```

`FIREBASE_STORAGE_BUCKET`, `FIREBASE_AUTH_DOMAIN`, and
`FIREBASE_IOS_BUNDLE_ID` are optional. Firebase client values are public app
configuration, not service-account credentials; restrict the Firebase API key
to the intended app and enabled APIs. If Firebase configuration is absent, Talora
still starts, but registration clearly reports that phone verification is
unavailable for that build.

Use a trusted HTTPS URL for physical devices. Do not put API credentials, Firebase
service-account keys, or production student data in build arguments or source.

## Security and readiness

- Mobile access tokens are stored with the platform secure-storage plugin; the
  active offering selection is the only value stored in ordinary preferences.
- Android release builds require internet permission and disable cleartext HTTP.
- Students can search offerings by course, class, and term, enroll or request
  approval according to the offering policy, change the active offering, and
  withdraw from active or pending enrollment.
- Course updates, announcements, assignments, and notifications are loaded from
  the protected API. Assignment links must use HTTPS and are submitted for the
  student's group; the app only receives that group's existing submission link.
- Student registration collects both required roster identifiers, phone, account
  email, and an optional school webmail address. School mailbox access is a
  separate verification from the student-provided identifiers.
- Mobile login uses a 12-hour, server-revocable session and logout revokes that
  device session. Password changes and account role/security changes also
  invalidate existing session versions.
- Authenticated API support now accepts bearer tokens only when requests identify
  the Flutter client with `X-Talora-Client: mobile`; the web app keeps using its
  existing cookie session.
- GitHub Actions runs Flutter analysis, widget tests, and an unsigned Android
  release build. Device-level Android and iOS verification still requires their
  respective SDKs, Firebase app configuration, and test devices.
- Use synthetic data in development and tests. Never commit real student records
  or Firebase service-account credentials.
