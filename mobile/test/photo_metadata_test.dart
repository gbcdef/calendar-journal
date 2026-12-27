import 'package:calendar_journal/core/location.dart';
import 'package:calendar_journal/core/photo_metadata.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final messenger =
      TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger;
  const channel = MethodChannel('native_exif');
  final opened = <String>[];
  final closed = <String>[];
  final dates = <String>[];
  setUp(() {
    opened.clear();
    closed.clear();
    dates.clear();
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'initPath') {
        opened.add(call.arguments);
        return opened.length - 1;
      }
      final name = opened[call.arguments['id']];
      switch (call.method) {
        case 'getAttribute':
          dates.add(name);
          return name == 'time' ? '2025:12:20 13:45:12' : null;
        case 'getAttributes':
          if (name == 'broken') throw PlatformException(code: 'unreadable');
          if (name == 'time' || name == 'empty') return null;
          return {
            'GPSLatitude': name == 'invalid' ? 91.0 : 31.25,
            'GPSLatitudeRef': 'N',
            'GPSLongitude': 121.5,
            'GPSLongitudeRef': 'E',
          };
        case 'close':
          closed.add(name);
          return null;
        default:
          throw MissingPluginException();
      }
    });
  });
  tearDown(() {
    messenger.setMockMethodCallHandler(channel, null);
    expect(closed, opened);
  });

  test('take time from first photo and stop at first usable GPS', () async {
    final result = await readPhotoBatch([
      'time',
      'invalid',
      'broken',
      'gps',
      'unused',
    ]);
    expect(result.date, DateTime(2025, 12, 20, 13, 45, 12));
    expect(result.gps, gpsPoint(31.25, 121.5));
    expect(result.gpsPhoto, 4);
    expect(opened, ['time', 'invalid', 'broken', 'gps']);
    expect(dates, ['time']);
  });
  test('missing time never comes from a later photo', () async {
    final result = await readPhotoBatch(['empty', 'gps']);
    expect(result.date, isNull);
    expect(result.gpsPhoto, 2);
    expect(dates, ['empty']);
  });
  test('first photo wins and a new selection inherits nothing', () async {
    expect((await readPhotoBatch(['gps', 'unused'])).gpsPhoto, 1);
    final result = await readPhotoBatch(['time', 'empty']);
    expect(result.gps, isNull);
    expect(result.gpsPhoto, isNull);
    expect(result.date, isNotNull);
    expect(opened, ['gps', 'time', 'empty']);
  });
}
