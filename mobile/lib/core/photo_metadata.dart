import 'package:latlong2/latlong.dart';
import 'package:native_exif/native_exif.dart';

import 'location.dart';

typedef PhotoMetadata = ({DateTime? date, LatLng? gps, int? gpsPhoto});

/// Paths contain only photos in the current selection, in picker order.
Future<PhotoMetadata> readPhotoBatch(Iterable<String> paths) async {
  DateTime? date;
  for (final (index, path) in paths.indexed) {
    Exif? exif;
    try {
      exif = await Exif.fromPath(path);
      if (index == 0) {
        try {
          date = await exif.getOriginalDate();
        } catch (_) {
          // A malformed timestamp does not invalidate coordinates.
        }
      }
      final coordinates = await exif.getLatLong();
      final gps = gpsPoint(coordinates?.latitude, coordinates?.longitude);
      if (gps != null) return (date: date, gps: gps, gpsPhoto: index + 1);
    } catch (_) {
      // A photo without readable EXIF should not end the search.
    } finally {
      await exif?.close();
    }
  }
  return (date: date, gps: null, gpsPhoto: null);
}
