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
- The current server middleware authenticates protected API routes with browser
  cookies and does not yet accept the mobile client's bearer token. The mobile
  authenticated flows therefore remain blocked until the dedicated mobile
  session contract is implemented and tested. Do not use this prototype with
  real student data.
- Other mobile screens still contain demo data and placeholder actions. Treat
  them as unfinished, not as working student features.
