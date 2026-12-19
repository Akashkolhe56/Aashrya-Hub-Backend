import 'package:url_launcher/url_launcher.dart';

class UpiLauncherService {
  const UpiLauncherService();

  /// Opens an installed Android/iOS UPI app using the gateway-supplied UPI Intent URI.
  /// Returns true if the platform handed off the intent; false if unsupported or unavailable.
  Future<bool> launchUpiIntent(String upiIntentUri) async {
    final uri = Uri.tryParse(upiIntentUri);
    if (uri == null) return false;
    final supported = await canLaunchUrl(uri);
    if (!supported) return false;
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}
