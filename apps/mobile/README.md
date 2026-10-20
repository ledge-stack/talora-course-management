# Talora Mobile Application (Flutter)

Flutter student-client prototype for Talora's `/api/v1` API.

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

Use a trusted HTTPS URL for physical devices. Do not put API credentials, Firebase
service-account keys, or production student data in build arguments or source.

## Security and readiness

- Mobile access tokens are stored with the platform secure-storage plugin; the
  active offering selection is the only value stored in ordinary preferences.
- Android release builds require internet permission and disable cleartext HTTP.
- Student registration collects both required roster identifiers, phone, account
  email, and an optional school webmail address. School mailbox access is a
  separate verification from the student-provided identifiers.
- Mobile login uses a 12-hour, server-revocable session and logout revokes that
  device session. Password changes and account role/security changes also
  invalidate existing session versions.
- Authenticated API support now accepts bearer tokens only when requests identify
  the Flutter client with `X-Talora-Client: mobile`; the web app keeps using its
  existing cookie session.
- Flutter analysis, widget/integration tests, platform Firebase configuration,
  and end-to-end feature parity have not yet been validated. Do not use this
  prototype with real student data.
- Other mobile screens still contain demo data and placeholder actions. Treat
  them as unfinished, not as working student features.
