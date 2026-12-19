import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../network/api_client.dart';
import '../storage/secure_token_storage.dart';
import '../../shared/models/domain_models.dart';

final tokenStorageProvider = Provider<SecureTokenStorage>((ref) {
  return SecureTokenStorage();
});

final isOfflineProvider = StateProvider<bool>((ref) => false);

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(
    tokenStorage: ref.watch(tokenStorageProvider),
    onConnectivityChanged: (offline) {
      ref.read(isOfflineProvider.notifier).state = offline;
    },
  );
});

class AuthState {
  const AuthState({
    this.user,
    this.isBootstrapping = true,
  });

  final AuthUser? user;
  final bool isBootstrapping;

  bool get isAuthenticated => user != null;

  AuthState copyWith({
    AuthUser? user,
    bool clearUser = false,
    bool? isBootstrapping,
  }) {
    return AuthState(
      user: clearUser ? null : (user ?? this.user),
      isBootstrapping: isBootstrapping ?? this.isBootstrapping,
    );
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier(this._api, this._storage) : super(const AuthState()) {
    bootstrap();
  }

  final ApiClient _api;
  final SecureTokenStorage _storage;

  Future<void> bootstrap() async {
    try {
      final token = await _storage.readAccessToken();
      if (token == null || token.isEmpty) {
        state = state.copyWith(clearUser: true, isBootstrapping: false);
        return;
      }
      final res = await _api.get('/auth/me');
      final user = AuthUser.fromJson((res['user'] as Map<String, dynamic>?) ?? const {});
      state = state.copyWith(user: user, isBootstrapping: false);
    } catch (_) {
      await _storage.clearTokens();
      state = state.copyWith(clearUser: true, isBootstrapping: false);
    }
  }

  Future<AuthUser> login({
    required String identifier,
    required String password,
  }) async {
    final res = await _api.post('/auth/login', data: {
      'identifier': identifier.trim(),
      'password': password,
      'clientType': 'mobile',
    });

    final user = AuthUser.fromJson((res['user'] as Map<String, dynamic>?) ?? const {});
    if (user.role == UserRole.superAdmin) {
      throw ApiException(
        message: 'Super Admin access is restricted to the private web console.',
        code: 'ROLE_FORBIDDEN_ON_MOBILE',
        statusCode: 403,
      );
    }

    final accessToken = res['accessToken'] as String?;
    final refreshToken = res['refreshToken'] as String?;
    if (accessToken == null || refreshToken == null) {
      throw ApiException(
        message: 'Authentication tokens missing from server response.',
        code: 'INVALID_AUTH_PAYLOAD',
      );
    }

    await _storage.saveTokens(accessToken: accessToken, refreshToken: refreshToken);
    state = state.copyWith(user: user, isBootstrapping: false);
    return user;
  }

  Future<String?> register({
    required String fullName,
    required String role,
    String? email,
    String? phone,
    required String password,
  }) async {
    final hasEmail = email != null && email.trim().isNotEmpty;
    final res = await _api.post('/auth/register', data: {
      'fullName': fullName.trim(),
      'role': role,
      if (hasEmail) 'email': email.trim(),
      if (phone != null && phone.trim().isNotEmpty) 'phone': phone.trim(),
      'password': password,
      'verificationChannel': hasEmail ? 'EMAIL' : 'PHONE',
      'clientType': 'mobile',
    });

    final verification = res['verification'] as Map<String, dynamic>?;
    return verification?['demoOtp'] as String?;
  }

  Future<void> verifyOtp({
    required String channel,
    required String target,
    required String otpCode,
  }) async {
    await _api.post('/auth/otp/verify', data: {
      'targetType': channel == 'email' ? 'EMAIL' : 'PHONE',
      'targetValue': target.trim(),
      'purpose': 'REGISTER',
      'code': otpCode.trim(),
      'clientType': 'mobile',
    });
  }

  Future<Map<String, dynamic>?> fetchSyncStatus() async {
    if (state.user == null) return null;
    try {
      return await _api.get('/sync/status');
    } catch (_) {
      return null;
    }
  }

  Future<void> logout() async {
    try {
      await _api.post('/auth/logout', data: const {});
    } catch (_) {
      // Ignore network errors while revoking local session credentials.
    } finally {
      await _storage.clearTokens();
      state = state.copyWith(clearUser: true, isBootstrapping: false);
    }
  }
}

final authNotifierProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(ref.watch(apiClientProvider), ref.watch(tokenStorageProvider));
});
