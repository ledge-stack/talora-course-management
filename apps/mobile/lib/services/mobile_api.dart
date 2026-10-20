import 'api_client.dart';

abstract interface class MobileApi {
  Future<dynamic> get(String endpoint);
  Future<dynamic> post(String endpoint, Map<String, dynamic> body);
  Future<dynamic> patch(String endpoint, Map<String, dynamic> body);
  Future<dynamic> delete(String endpoint, {Map<String, dynamic> body});
  Future<String?> getActiveOfferingId();
  Future<void> setActiveOfferingId(String offeringId);
  Future<void> clearActiveOfferingId();
}

class PlatformMobileApi implements MobileApi {
  const PlatformMobileApi();

  @override
  Future<dynamic> get(String endpoint) => ApiClient.get(endpoint);

  @override
  Future<dynamic> post(String endpoint, Map<String, dynamic> body) =>
      ApiClient.post(endpoint, body);

  @override
  Future<dynamic> patch(String endpoint, Map<String, dynamic> body) =>
      ApiClient.patch(endpoint, body);

  @override
  Future<dynamic> delete(String endpoint,
          {Map<String, dynamic> body = const {}}) =>
      ApiClient.delete(endpoint, body: body);

  @override
  Future<String?> getActiveOfferingId() => ApiClient.getActiveOfferingId();

  @override
  Future<void> setActiveOfferingId(String offeringId) =>
      ApiClient.setActiveOfferingId(offeringId);

  @override
  Future<void> clearActiveOfferingId() => ApiClient.clearActiveOfferingId();
}
