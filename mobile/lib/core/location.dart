import 'package:latlong2/latlong.dart';

import 'api.dart';

LatLng? gpsPoint(num? latitude, num? longitude) {
  if (latitude == null ||
      longitude == null ||
      !latitude.isFinite ||
      !longitude.isFinite ||
      latitude.abs() > 90 ||
      longitude.abs() > 180) {
    return null;
  }
  return LatLng(latitude.toDouble(), longitude.toDouble());
}

LatLng? parseGps(String input) {
  final pair = input.trim().split(RegExp(r'[,，\s]+'));
  if (pair.length != 2) return null;
  return gpsPoint(double.tryParse(pair.first), double.tryParse(pair.last));
}

String gpsText(LatLng p) =>
    '${p.latitude.toStringAsFixed(6)}, ${p.longitude.toStringAsFixed(6)}';

/// The address belongs to exactly one WGS84 point. A new point never inherits
/// an old address or a user label from the nearby suggestions.
class EntryLocation {
  EntryLocation(this.point, {this.accuracy, this.result});
  final LatLng point;
  final double? accuracy;
  final Json? result;
  Json get coordinates => {
    'latitude': point.latitude,
    'longitude': point.longitude,
  };
  String get name =>
      result?['placeName'] ?? result?['address'] ?? gpsText(point);
  String? get address => result?['address'];

  Future<EntryLocation> lookup(JournalApi api) async {
    final data =
        await api
                .json('place', {...coordinates, 'accuracy': ?accuracy})
                .timeout(const Duration(seconds: 8))
            as Json;
    return EntryLocation(point, accuracy: accuracy, result: data);
  }

  void apply(Json doc, {bool photoTime = false}) {
    clear(doc);
    doc['location'] = {
      ...coordinates,
      'placeName': name,
      'address': ?address,
      'localityName': ?result?['localityName'],
    };
    if (result == null) {
      doc['pendingAddress'] = {'accuracy': ?accuracy, 'photoTime': photoTime};
    } else if (photoTime && result!['zone'] != null) {
      doc['zone'] = result!['zone'];
    }
  }

  static void clear(Json doc) {
    for (final key in [
      'place',
      'coordinates',
      'address',
      'hasLocation',
      'pendingAddress',
    ]) {
      doc.remove(key);
    }
    doc['location'] = null;
  }

  static LatLng? readPoint(Json doc) {
    final data = doc.containsKey('location')
        ? doc['location']
        : doc['coordinates'];
    return gpsPoint(data?['latitude'], data?['longitude']);
  }
}
