import 'dart:async';
import 'package:dio/dio.dart';
import '../../config/app_config.dart';
import '../storage/secure_token_storage.dart';

class ApiException implements Exception {
  ApiException({
    required this.message,
    required this.code,
    this.statusCode,
    this.isOffline = false,
  });

  final String message;
  final String code;
  final int? statusCode;
  final bool isOffline;

  @override
  String toString() => 'ApiException($code, $statusCode): $message';
}

class ApiClient {
  ApiClient({
    required SecureTokenStorage tokenStorage,
    this.onConnectivityChanged,
    Dio? dio,
  })  : _tokenStorage = tokenStorage,
        _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: AppConfig.apiBaseUrl,
                connectTimeout: const Duration(seconds: 15),
                receiveTimeout: const Duration(seconds: 25),
                headers: const {'Content-Type': 'application/json'},
              ),
            ) {
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _tokenStorage.readAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onResponse: (response, handler) {
          onConnectivityChanged?.call(false);
          handler.next(response);
        },
        onError: (error, handler) async {
          if (_isNetworkOffline(error)) {
            onConnectivityChanged?.call(true);
          }

          final status = error.response?.statusCode;
          final path = error.requestOptions.path;
          final alreadyRetried = error.requestOptions.extra['_retried'] == true;

          if (status == 401 &&
              !alreadyRetried &&
              !path.contains('/auth/login') &&
              !path.contains('/auth/refresh')) {
            final refreshed = await _refreshSession();
            if (refreshed) {
              final token = await _tokenStorage.readAccessToken();
              final req = error.requestOptions;
              req.extra['_retried'] = true;
              if (token != null) {
                req.headers['Authorization'] = 'Bearer $token';
              }
              try {
                final retryRes = await _dio.fetch<dynamic>(req);
                return handler.resolve(retryRes);
              } on DioException catch (retryErr) {
                return handler.next(retryErr);
              }
            }
          }
          handler.next(error);
        },
      ),
    );
  }

  final SecureTokenStorage _tokenStorage;
  final void Function(bool isOffline)? onConnectivityChanged;
  final Dio _dio;
  Completer<bool>? _refreshCompleter;

  static bool _isNetworkOffline(DioException error) {
    return error.type == DioExceptionType.connectionError ||
        error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.sendTimeout ||
        error.type == DioExceptionType.receiveTimeout;
  }

  Future<bool> _refreshSession() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }
    _refreshCompleter = Completer<bool>();
    try {
      final refreshToken = await _tokenStorage.readRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        _refreshCompleter!.complete(false);
        return false;
      }

      final res = await Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl)).post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {
          'refreshToken': refreshToken,
          'clientType': 'mobile',
        },
      );

      final data = res.data?['data'] as Map<String, dynamic>?;
      final nextAccess = data?['accessToken'] as String?;
      final nextRefresh = data?['refreshToken'] as String?;
      if (nextAccess != null && nextRefresh != null) {
        await _tokenStorage.saveTokens(accessToken: nextAccess, refreshToken: nextRefresh);
        _refreshCompleter!.complete(true);
        return true;
      }
      await _tokenStorage.clearTokens();
      _refreshCompleter!.complete(false);
      return false;
    } catch (_) {
      await _tokenStorage.clearTokens();
      _refreshCompleter!.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) async {
    return _unwrap(() => _dio.get<Map<String, dynamic>>(path, queryParameters: query));
  }

  Future<Map<String, dynamic>> post(String path, {Object? data}) async {
    return _unwrap(() => _dio.post<Map<String, dynamic>>(path, data: data ?? const {}));
  }

  Future<Map<String, dynamic>> patch(String path, {Object? data}) async {
    return _unwrap(() => _dio.patch<Map<String, dynamic>>(path, data: data ?? const {}));
  }

  Future<Map<String, dynamic>> put(String path, {Object? data}) async {
    return _unwrap(() => _dio.put<Map<String, dynamic>>(path, data: data ?? const {}));
  }

  Future<Map<String, dynamic>> delete(String path) async {
    return _unwrap(() => _dio.delete<Map<String, dynamic>>(path));
  }

  Future<Map<String, dynamic>> uploadMultipart(
    String path, {
    required String filePath,
    required String fileName,
    required Map<String, String> fields,
  }) async {
    final formData = FormData.fromMap({
      ...fields,
      'file': await MultipartFile.fromFile(filePath, filename: fileName),
    });
    return _unwrap(
      () => _dio.post<Map<String, dynamic>>(
        path,
        data: formData,
        options: Options(contentType: 'multipart/form-data'),
      ),
    );
  }

  Future<Map<String, dynamic>> _unwrap(
    Future<Response<Map<String, dynamic>>> Function() fn,
  ) async {
    try {
      final response = await fn();
      final body = response.data ?? <String, dynamic>{};
      if (body['success'] == true) {
        final payload = body['data'];
        if (payload is Map<String, dynamic>) return payload;
        return {'result': payload};
      }
      final err = body['error'] as Map<String, dynamic>?;
      throw ApiException(
        message: (err?['message'] as String?) ?? 'Request failed',
        code: (err?['code'] as String?) ?? 'API_ERROR',
        statusCode: response.statusCode,
      );
    } on DioException catch (e) {
      final offline = _isNetworkOffline(e);
      final body = e.response?.data;
      if (body is Map<String, dynamic> && body['error'] is Map<String, dynamic>) {
        final err = body['error'] as Map<String, dynamic>;
        throw ApiException(
          message: (err['message'] as String?) ?? e.message ?? 'Request error',
          code: (err['code'] as String?) ?? 'HTTP_ERROR',
          statusCode: e.response?.statusCode,
          isOffline: offline,
        );
      }
      throw ApiException(
        message: offline
            ? 'No connection to Aashrya Hub backend. Check internet/server reachability.'
            : (e.message ?? 'Unable to connect to Aashrya Hub server.'),
        code: offline ? 'OFFLINE_NETWORK_ERROR' : 'NETWORK_ERROR',
        statusCode: e.response?.statusCode,
        isOffline: offline,
      );
    }
  }
}
