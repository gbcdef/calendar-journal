import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/ui/location_picker.dart';
import 'package:calendar_journal/ui/place_search.dart';
import 'package:flutter/services.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import 'localized_app.dart';

import 'sync_test.dart' show Service;

const region = '中国 · 浙江省 · 杭州市 · 西湖区';
const origin = LatLng(31.23, 121.47);
const target = LatLng(30.25, 120.14);

class SearchService extends Service {
  final requests = <Object?>[];
  @override
  Future<dynamic> json(String path, [Object? body]) async {
    if (path == 'place') return {'placeName': '原地点'};
    expect(path, 'place/search');
    requests.add(body);
    return <Json>[
      {
        'placeName': '西湖',
        'region': region,
        'address': region,
        'latitude': target.latitude,
        'longitude': target.longitude,
        'zoom': 13,
      },
      {
        'placeName': '西湖公园',
        'region': '中国 · 福建省 · 福州市',
        'latitude': 26.09,
        'longitude': 119.29,
        'zoom': 16,
      },
    ];
  }
}

Future<void> query(WidgetTester tester) async {
  await tester.enterText(find.byType(TextField), '西湖');
  await tester.pump();
  await tester.tap(find.text('搜索'));
  await tester.pumpAndSettle();
  expect(find.text(region), findsOneWidget);
  expect(find.text('西湖公园'), findsOneWidget);
}

void main() {
  testWidgets(
    'use current GPS before the saved location and clear outdated results',
    (tester) async {
      final service = SearchService();
      await tester.pumpWidget(
        chineseApp(
          home: PlaceSearch(
            api: service,
            origin: () async => origin,
            fallback: target,
          ),
        ),
      );
      await query(tester);
      expect(service.requests.single, {
        'query': '西湖',
        'near': {'latitude': 31.23, 'longitude': 121.47},
      });
      await tester.enterText(find.byType(TextField), '公园');
      await tester.pump();
      expect(find.text(region), findsNothing);
    },
  );

  testWidgets(
    'fallback to pin, move to selected result and wait for confirmation',
    (tester) async {
      tester.view.physicalSize = const Size(360, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final service = SearchService();
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('flutter.baseflow.com/geolocator'),
        (call) async => false,
      );
      LocationChoice? choice;
      await tester.pumpWidget(
        chineseApp(
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                choice = await Navigator.push<LocationChoice>(
                  context,
                  MaterialPageRoute(
                    builder: (_) => LocationPicker(
                      api: service,
                      initial: origin,
                      canRemove: true,
                    ),
                  ),
                );
              },
              child: const Text('选点'),
            ),
          ),
        ),
      );
      Future<void> tap(String label) async {
        await tester.tap(find.text(label));
        await tester.pumpAndSettle();
      }

      await tap('选点');
      final map = tester
          .widget<FlutterMap>(find.byType(FlutterMap))
          .mapController!;
      await tap('搜索地点或地址');
      await query(tester);
      expect(service.requests.single, {
        'query': '西湖',
        'near': {'latitude': 31.23, 'longitude': 121.47},
      });
      expect(map.camera.center, origin);
      await tap(region);
      expect(map.camera.center, target);
      expect(map.camera.zoom, 13);
      expect(choice, isNull);
      await tap('使用此位置');
      expect(choice?.location?.point, target);
      expect(choice?.location?.name, '西湖');
    },
  );
}
