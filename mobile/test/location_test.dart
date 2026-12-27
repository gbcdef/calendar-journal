import 'package:calendar_journal/core/problem.dart';

import 'dart:io';

import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/core/journal.dart';
import 'package:calendar_journal/core/location.dart';
import 'package:flutter_test/flutter_test.dart';

import 'sync_test.dart' show Service, doc;

class PlaceService extends Service {
  bool reachable = true;
  final lookups = <Json>[];
  @override
  Future<dynamic> json(String path, [Object? body]) async {
    if (path != 'place') return super.json(path, body);
    lookups.add(body as Json);
    if (!reachable) throw const SocketException('unavailable');
    return {
      'placeName': '新公园',
      'address': '新街道',
      'localityName': '新城市',
      'zone': 'Asia/Tokyo',
      'choices': [
        {'name': '旧名字', 'kind': 'journal'},
      ],
    };
  }
}

void main() {
  test('WGS84 latitude first, no names, invalid or non-finite GPS', () {
    for (final s in [
      '南京路',
      'NaN 30',
      '31.4 Infinity',
      '31 181',
      '91,30',
      '30,31,32',
      '121.12,31.23',
    ]) {
      expect(parseGps(s), isNull);
    }
    expect(parseGps(' -90， 180 '), gpsPoint(-90, 180));
    expect(parseGps('0 0'), gpsPoint(0, 0));
  });
  test('offline pick replaces all old fields, retries after restart and syncs full precision', () async {
    final root = await Directory.systemTemp.createTemp('journal-place');
    addTearDown(() => root.delete(recursive: true));
    final service = PlaceService();
    service.entries[1] = {
      ...doc('散步'),
      'id': 1,
      'rev': 1,
      'hasLocation': true,
      'coordinates': {'latitude': 23, 'longitude': 112},
      'place': '旧名字',
      'address': '原地址',
    };
    var j = await Journal.open(service, 'reader', 1, root);
    await j.sync();
    final entry = (await j.entry('r1'))!;
    expect(EntryLocation.readPoint(entry), gpsPoint(23, 112));
    final point = parseGps('31.23040123456，121.47379876543')!;
    final pick = EntryLocation(point);
    pick.apply(entry);
    expect(entry.keys, isNot(contains('address')));
    expect(EntryLocation.readPoint(entry), point);
    await j.save('r1', entry);
    service.offline = true;
    await j.sync();
    expect(await j.timeline('旧名字', null, 10), isEmpty);
    expect((await j.timeline('', null, 10)).single['place'], gpsText(point));
    await j.shutdown();

    service.offline = false;
    service.reachable = false;
    j = await Journal.open(service, 'reader', 1, root);
    addTearDown(j.shutdown);
    await j.sync();
    expect(await j.hasDraft('r1'), isTrue);
    expect(service.tokens, isEmpty);
    expect(j.status, JournalMessage.draftsPendingAddress);
    service.reachable = true;
    await j.sync();
    expect(await j.hasDraft('r1'), isFalse);
    expect(service.lookups, [pick.coordinates, pick.coordinates]);
    final updated = service.entries[1]!;
    expect(updated['location'], {
      ...pick.coordinates,
      'placeName': '新公园',
      'address': '新街道',
      'localityName': '新城市',
    });
    expect(updated['zone'], 'Asia/Shanghai');
    expect(updated, isNot(contains('pendingAddress')));
    expect((await j.timeline('新公园', null, 10)).single['place'], '新公园');
    final cleared = (await j.entry('r1'))!;
    EntryLocation.clear(cleared);
    await j.save('r1', cleared);
    expect(EntryLocation.readPoint(cleared), isNull);
    expect((await j.timeline('', null, 10)).single['place'], isNull);
    await j.sync();
    expect(service.entries[1], containsPair('location', null));
  });
  test(
    'a lost receipt must be replayed before resolving a subsequent GPS edit',
    () async {
      final root = await Directory.systemTemp.createTemp(
        'journal-place-replay',
      );
      addTearDown(() => root.delete(recursive: true));
      final service = PlaceService();
      final j = await Journal.open(service, 'reader', 1, root);
      addTearDown(j.shutdown);
      await j.save('new', doc('旅行'));
      service.loseNextAck = true;
      await j.sync();
      final next = (await j.entry('new'))!;
      final pick = EntryLocation(gpsPoint(35.72, 139.68)!);
      pick.apply(next, photoTime: true);
      await j.save('new', next);
      await j.sync();
      expect(service.lookups, isEmpty);
      expect(service.tokens.toSet(), hasLength(1));
      await j.sync();
      expect(service.lookups, [pick.coordinates]);
      expect(service.entries[1]!['zone'], 'Asia/Tokyo');
      expect(service.entries[1]!['location']['placeName'], '新公园');
      expect(service.entries.length, 1);
    },
  );
}
