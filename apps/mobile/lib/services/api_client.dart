import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiException implements Exception {
  const ApiException(this.statusCode);

  final int statusCode;

  @override
  String toString() => 'Talora request failed (HTTP $statusCode).';
}

class ApiClient {
  static const String _configuredBaseUrl =
      String.fromEnvironment('TALORA_API_BASE_URL');
  static const Duration _requestTimeout = Duration(seconds: 20);
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );
  static Future<void> Function()? onSessionExpired;

  static Uri get _baseUri {
    final value = _configuredBaseUrl.trim();
    if (value.isEmpty) {
      throw StateError(
        'The API URL is not configured. Set TALORA_API_BASE_URL at build time.',
      );
    }

    final uri = Uri.tryParse(value);
    if (uri == null ||
        !uri.hasAuthority ||
        uri.userInfo.isNotEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        !uri.path.endsWith('/api/v1')) {
      throw StateError('TALORA_API_BASE_URL must be an API v1 base URL.');
    }

    if (uri.scheme != 'https' &&
        (kReleaseMode ||
            uri.scheme != 'http' ||
            !(uri.host == 'localhost' ||
                uri.host == '127.0.0.1' ||
                uri.host == '10.0.2.2'))) {
      throw StateError('Talora requires HTTPS outside local development.');
    }

    return uri;
  }

  static Future<String?> getToken() => _secureStorage.read(key: 'talora_token');

  static Future<void> setToken(String token) async {
    if (token.trim().isEmpty) {
      throw ArgumentError.value(token, 'token', 'Must not be empty.');
    }
    await _secureStorage.write(key: 'talora_token', value: token);
  }

  static Future<void> clearToken() =>
      _secureStorage.delete(key: 'talora_token');

  static Future<String?> getActiveOfferingId() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('active_offering_id');
  }

  static Future<void> setActiveOfferingId(String offeringId) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('active_offering_id', offeringId);
  }

  static Future<void> clearActiveOfferingId() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('active_offering_id');
  }

  static Future<Map<String, String>> _getHeaders() async {
    final token = await getToken();
    return {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'X-Talora-Client': 'mobile',
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  static Future<bool> logout() async {
    var revoked = false;
    try {
      await post('/auth/logout', {});
      revoked = true;
    } finally {
      await clearToken();
    }
    return revoked;
  }

  static Future<Uri> _buildUri(String endpoint) async {
    final base = _baseUri;
    final suffix = endpoint.startsWith('/') ? endpoint.substring(1) : endpoint;
    final basePath = base.path.endsWith('/') ? base.path : '${base.path}/';
    var uri = base.replace(path: '$basePath$suffix');

    final activeOfferingId =
        endpoint.startsWith('/auth/') ? null : await getActiveOfferingId();
    final query = Map<String, String>.from(uri.queryParameters);
    if (activeOfferingId != null &&
        activeOfferingId.isNotEmpty &&
        !query.containsKey('offeringId')) {
      query['offeringId'] = activeOfferingId;
    }
    uri = uri.replace(queryParameters: query.isEmpty ? null : query);
    return uri;
  }

  static Future<dynamic> _decodeResponse(http.Response response) async {
    if (response.statusCode == 401) {
      await clearToken();
      await onSessionExpired?.call();
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      // Do not include server response bodies in exceptions: they can contain
      // user supplied fields or diagnostic details that should stay private.
      throw ApiException(response.statusCode);
    }
    if (response.body.isEmpty) return null;
    return json.decode(response.body);
  }

  static Future<dynamic> get(String endpoint) async {
    final response = await http
        .get(await _buildUri(endpoint), headers: await _getHeaders())
        .timeout(_requestTimeout);
    return _decodeResponse(response);
  }

  static Future<dynamic> post(
      String endpoint, Map<String, dynamic> body) async {
    final response = await http
        .post(
          await _buildUri(endpoint),
          headers: await _getHeaders(),
          body: json.encode(body),
        )
        .timeout(_requestTimeout);
    return _decodeResponse(response);
  }

  static Future<dynamic> patch(
      String endpoint, Map<String, dynamic> body) async {
    final response = await http
        .patch(
          await _buildUri(endpoint),
          headers: await _getHeaders(),
          body: json.encode(body),
        )
        .timeout(_requestTimeout);
    return _decodeResponse(response);
  }

  static Future<dynamic> delete(
    String endpoint, {
    Map<String, dynamic> body = const {},
  }) async {
    final response = await http
        .delete(
          await _buildUri(endpoint),
          headers: await _getHeaders(),
          body: json.encode(body),
        )
        .timeout(_requestTimeout);
    return _decodeResponse(response);
  }

  // Auth helpers
  static Future<dynamic> register(Map<String, dynamic> data) =>
      post('/auth/register', data);

  static Future<dynamic> verifyRegistration(Map<String, dynamic> data) =>
      post('/auth/verify', data);

  static Future<dynamic> forgotPassword(Map<String, dynamic> data) =>
      post('/auth/forgot-password', data);

  static Future<dynamic> resetPassword(Map<String, dynamic> data) =>
      post('/auth/reset-password', data);
}
