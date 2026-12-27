import 'dart:convert';

import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/core/trips.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const sample = {
  'id': '1234567890abcdef12345678',
  'title': 'West Lake',
  'start': '2026-12-12',
  'end': '2026-12-14',
  'revision': 4,
  'groups': 2,
  'walking': 2.25,
  'vehicle': 1,
  'originals': [
    {'name': '原件 1.gpx', 'bytes': 123},
  ],
};

void main() {
  test(
    'read track data from both standalone players without copying their code',
    () {
      const data = '[{"mode":"walking","offset":0,"parts":[[[35,139,1000]]]}]';
      for (final next in [
        '"use strict";',
        '/// <reference types="leaflet" />',
      ]) {
        final page = utf8.encode(
          '<script>const tracks=$data;\n$next\nlegacyCode()</script>',
        );
        expect(utf8.decode(extractTripTracks(page)), data);
      }
      for (final bad in [
        'no data',
        '<script>const tracks=[];',
        '<script>const tracks=code();',
      ]) {
        expect(
          () => extractTripTracks(utf8.encode(bad)),
          throwsFormatException,
        );
      }
    },
  );

  test('travel name, date range, distance and invalid travel id', () {
    final trip = Trip(sample);
    expect(trip.matches(' LAKE ', '2026-12-12'), isTrue);
    expect(trip.matches('', '2026-12-14'), isTrue);
    expect(trip.matches('west', '2026-12-13'), isTrue);
    expect(trip.matches('west', '2026-12-15'), isFalse);
    expect(trip.matches('east', ''), isFalse);
    expect(trip.distance, 3.25);
    expect(() => Trip({...sample, 'id': '../other'}), throwsFormatException);
  });

  test(
    'remote map requests use the active locale in the URL and header',
    () async {
      const tracks =
          '[{"mode":"walking","offset":0,"parts":[[[35,139,1000]]]}]';
      var language = 'zh';
      final seen = <String?>[];
      final api = JournalApi(
        'https://journal.example',
        '',
        language: () => language,
        client: MockClient((request) async {
          expect(request.url.path, '${prefix}trips/${sample['id']}/map');
          expect(request.url.queryParameters['v'], '4');
          final lang = request.url.queryParameters['lang'];
          expect(request.headers['accept-language'], lang);
          seen.add(lang);
          return http.Response(
            '<script>const tracks=$tracks;</script>',
            200,
            headers: {'content-type': 'text/html; charset=utf-8'},
          );
        }),
      );
      addTearDown(api.client.close);
      for (final choice in ['zh', 'en']) {
        language = choice;
        expect(
          utf8.decode(await api.tripView(Trip(sample), map: true)),
          tracks,
        );
      }
      expect(seen, ['zh', 'en']);
    },
  );

  test('session, repeated removals, revision, file names and expiry', () async {
    final api = JournalApi(
      'https://journal.example',
      'calendar_journal=test',
      client: MockClient((req) async {
        expect(req.url.origin, 'https://journal.example');
        expect(req.headers['cookie'], 'calendar_journal=test');
        expect(req.headers['x-journal'], '1');
        expect(req.followRedirects, isFalse);
        if (req.url.path.endsWith('/edit')) {
          final multipart = utf8.decode(req.bodyBytes);
          expect('name="remove"'.allMatches(multipart).length, 2);
          expect(multipart, contains('name="revision"\r\n\r\n4'));
          return http.Response(
            jsonEncode({'trip': sample, 'existing': false}),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }
        if (req.url.path.endsWith('/originals')) {
          expect(req.url.queryParameters['name'], '原件 1.gpx');
          return http.Response('gpx', 200);
        }
        if (req.url.path.endsWith('/map')) return http.Response('expired', 401);
        return http.Response(
          jsonEncode([sample]),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      }),
    );
    final trip = (await api.trips()).single;
    final result = await api.saveTrip(
      trip: trip,
      title: trip.title,
      removed: {'a.gpx', 'b.gpx'},
      added: [],
    );
    expect(result.trip.id, trip.id);
    expect(
      utf8.decode(
        await api
            .tripFile(trip, name: '原件 1.gpx', original: true)
            .expand((e) => e)
            .toList(),
      ),
      'gpx',
    );
    await expectLater(
      api.tripView(trip, map: true),
      throwsA(isA<ApiError>().having((e) => e.status, 'status', 401)),
    );
  });
}
