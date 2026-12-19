import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'config/app_config.dart';
import 'core/providers/core_providers.dart';
import 'routing/app_router.dart';
import 'theme/app_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ProviderScope(child: AashryaHubMobileApp()));
}

class AashryaHubMobileApp extends ConsumerStatefulWidget {
  const AashryaHubMobileApp({super.key});

  @override
  ConsumerState<AashryaHubMobileApp> createState() => _AashryaHubMobileAppState();
}

class _AashryaHubMobileAppState extends ConsumerState<AashryaHubMobileApp>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Re-sync active user session and backend delta snapshot when mobile returns to foreground.
    if (state == AppLifecycleState.resumed) {
      final notifier = ref.read(authNotifierProvider.notifier);
      notifier.bootstrap().then((_) => notifier.fetchSyncStatus());
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(goRouterProvider);

    return MaterialApp.router(
      title: AppConfig.appName,
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      routerConfig: router,
    );
  }
}
