import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';

class FirebaseSetup {
  FirebaseSetup._();

  static bool isConfigured = false;

  static Future<void> initialize() async {
    const apiKey = String.fromEnvironment('FIREBASE_API_KEY');
    const androidAppId = String.fromEnvironment('FIREBASE_ANDROID_APP_ID');
    const iosAppId = String.fromEnvironment('FIREBASE_IOS_APP_ID');
    const webAppId = String.fromEnvironment('FIREBASE_WEB_APP_ID');
    const senderId = String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID');
    const projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');
    const storageBucket = String.fromEnvironment('FIREBASE_STORAGE_BUCKET');
    const authDomain = String.fromEnvironment('FIREBASE_AUTH_DOMAIN');
    const iosBundleId = String.fromEnvironment('FIREBASE_IOS_BUNDLE_ID');

    final appId = switch (defaultTargetPlatform) {
      TargetPlatform.android => androidAppId,
      TargetPlatform.iOS => iosAppId,
      _ => webAppId,
    };
    if ([apiKey, appId, senderId, projectId].any((value) => value.isEmpty)) {
      return;
    }
    try {
      await Firebase.initializeApp(
        options: FirebaseOptions(
          apiKey: apiKey,
          appId: appId,
          messagingSenderId: senderId,
          projectId: projectId,
          storageBucket: storageBucket.isEmpty ? null : storageBucket,
          authDomain: authDomain.isEmpty ? null : authDomain,
          iosBundleId: iosBundleId.isEmpty ? null : iosBundleId,
        ),
      );
      isConfigured = true;
    } catch (_) {
      isConfigured = false;
    }
  }
}
