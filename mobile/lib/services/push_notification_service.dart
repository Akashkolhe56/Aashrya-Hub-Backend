import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import '../config/app_config.dart';

class PushNotificationService {
  PushNotificationService();

  Future<String?> initializeAndGetToken() async {
    if (!AppConfig.enableFcm) {
      debugPrint('[PushNotificationService] FCM disabled via config (ENABLE_FCM=false).');
      return null;
    }

    final messaging = FirebaseMessaging.instance;
    final settings = await messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );

    if (settings.authorizationStatus == AuthorizationStatus.denied) {
      return null;
    }

    return messaging.getToken();
  }
}
