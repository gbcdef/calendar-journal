import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/core/journal.dart';

class Service extends JournalApi {
  Service() : super('https://journal.example', 'test');
  bool offline = false, loseNextAck = false;
  int next = 1;
  final trash = <int, Json>{};
  final entries = <int, Json>{};
  final receipts = <String, Json>{};
  final tokens = <String>[];
  final reads = <List<int>>[];
  Json clone(Json value) => jsonDecode(jsonEncode(value));
  @override
  Future<dynamic> json(String path, [Object? body]) async {
    if (offline) throw const SocketException('offline');
    switch (path) {
      case 'trash':
        return trash.values.map(clone).toList();
      case 'trips':
        return [];
      case 'index':
        return {
          'user': {'name': 'reader', 'id': 1},
          'mobileSync': 1,
          'books': [
            {'id': 1, 'name': '日记'},
          ],
          'entries': [
            for (final d in entries.values) {'id': d['id'], 'rev': d['rev']},
          ],
        };
      case 'sync/read':
        final ids = (body as List).cast<int>();
        reads.add(ids);
        return [
          for (final id in ids)
            if (entries[id] != null) clone(entries[id]!),
        ];
    }
    if (path.startsWith('trash/')) {
      final id = int.parse(path.split('/')[1]);
      final value = trash[id];
      if (value == null) throw ApiError(404, '不在垃圾箱');
      if (body == null) return clone(value);
      trash.remove(id);
      if (path.endsWith('/restore')) {
        entries[id] = {...value, 'rev': value['rev'] + 1};
      }
      return entries[id] ?? {};
    }
    final d = entries[int.parse(path.split('/').last)];
    if (d == null) throw ApiError(404, '已经删除');
    return clone(d);
  }

  @override
  Future<int?> trashEntry(
    String account,
    int? id,
    int? rev,
    String writer,
    int deletedAt,
  ) async {
    if (offline) throw const SocketException('offline');
    final ack = receipts[writer];
    id ??= ack?['id'];
    if (id != null &&
        entries[id] != null &&
        entries[id]!['rev'] != (ack?['rev'] ?? rev)) {
      throw ApiError(409, '网页已更新');
    }
    final moved = entries.remove(id);
    if (moved != null) {
      trash[id!] = {...moved, 'rev': moved['rev'] + 1, 'deletedAt': deletedAt};
    }
    return id;
  }

  @override
  Future<Json> write(Json doc, String token) async {
    tokens.add(token);
    if (receipts[token] != null) return receipts[token]!;
    final id = doc['id'] ?? next++;
    if (doc['id'] != null && entries[id]?['rev'] != doc['rev']) {
      throw ApiError(409, '网页已更新');
    }
    final rev = (doc['rev'] ?? 0) + 1;
    entries[id] = {...doc, 'id': id, 'rev': rev};
    final ack = receipts[token] = {'id': id, 'rev': rev};
    if (loseNextAck) {
      loseNextAck = false;
      throw TimeoutException('lost acknowledgement');
    }
    return ack;
  }
}

Json doc(String text) => {
  'text': text,
  'date': '2026-12-13T01:02:03',
  'zone': 'Asia/Shanghai',
  'book': 1,
  'media': [],
  'tags': ['散步'],
};
void main() {
  test('offline restart, lost create acknowledgement, subsequent edit and version conflict', () async {
    final root = await Directory.systemTemp.createTemp('mobile-sync');
    addTearDown(() => root.delete(recursive: true));
    final service = Service();
    var j = await Journal.open(service, 'reader', 1, root);
    await j.sync();
    await j.save('new', doc('一'));
    service.loseNextAck = true;
    await j.sync();
    expect(service.entries.length, 1);
    expect(await j.entry('new'), containsPair('text', '一'));
    await j.shutdown();

    j = await Journal.open(service, 'reader', 1, root);
    addTearDown(() => j.shutdown());
    service.offline = true;
    expect(j.books.single['name'], '日记');
    await j.save('new', doc('二'));
    await j.sync();
    expect(
      (await j.timeline('散步', 1, 10, day: '2026-12-13')).single['text'],
      '二',
    );
    service.offline = false;
    await j.sync();
    await j.sync();
    expect(service.tokens.take(2).toSet().length, 1);
    expect(service.entries.length, 1);
    expect(service.entries[1], containsPair('text', '二'));
    expect(service.entries[1], containsPair('rev', 2));

    final local = await j.entry('r1');
    await j.save('r1', {...local!, 'text': '本机'});
    service.entries[1]!.addAll({'text': '网页', 'rev': 3});
    await j.sync();
    expect(await j.issue('r1'), '网页已更新');
    expect((await j.entry('r1'))!['text'], '本机');
    expect((await j.remote(1))!['text'], '网页');
    expect(service.entries[1]!['text'], '网页');
    final calls = service.tokens.length;
    await j.sync();
    expect(service.tokens.length, calls);
    await j.resolve('r1', null);
    expect((await j.entry('r1'))!['text'], '网页');
    service.entries.clear();
    await j.sync();
    expect(await j.timeline('', null, 10), isEmpty);
  });
  test(
    'delete a blank local draft offline and reconcile a lost create receipt',
    () async {
      final root = await Directory.systemTemp.createTemp('mobile-delete');
      addTearDown(() => root.delete(recursive: true));
      final service = Service();
      final j = await Journal.open(service, 'reader', 1, root);
      addTearDown(j.shutdown);
      service.offline = true;
      await j.save('blank', doc(''));
      await j.removeEntry('blank', (await j.entry('blank'))!);
      expect(await j.timeline('', null, 10), isEmpty);

      service.offline = false;
      await j.save('new', doc('删除前'));
      service.loseNextAck = true;
      await j.sync();
      expect(service.entries, hasLength(1));
      service.offline = true;
      // The delete tap finishes even if a complete index sync is still blocked.
      final blocked = Completer<void>();
      j.running = blocked.future;
      await j
          .removeEntry('new', (await j.entry('new'))!)
          .timeout(const Duration(seconds: 1));
      expect(await j.entry('new'), isNull);
      blocked.complete();
      j.running = null;
      final blank = (await j.localTrash()).singleWhere(
        (r) => r['k'] == 'blank',
      );
      expect(await j.readTrash(blank), containsPair('text', ''));
      await expectLater(j.save('blank', doc('不能保存')), throwsFormatException);
      expect(await j.hasDraft('blank'), isFalse);
      await j.changeTrash(blank, true);
      expect((await j.timeline('', null, 10)).single['text'], '');
      final localKey = (await j.timeline('', null, 10)).single['k'];
      await j.removeEntry(localKey, (await j.entry(localKey))!);
      await j.changeTrash(
        (await j.localTrash()).singleWhere((r) => r['k'] == localKey),
        false,
      );
      service.offline = false;
      await j.sync();
      expect(service.entries, isEmpty);
      expect(await j.timeline('', null, 10), isEmpty);

      service.entries[7] = {...doc('旧版'), 'id': 7, 'rev': 1};
      await j.sync();
      final old = (await j.entry('r7'))!;
      service.entries[7]!['rev'] = 2;
      await j.removeEntry('r7', old);
      await j.sync();
      await j.removeEntry('r7', (await j.entry('r7'))!);
      expect(await j.counts(), isEmpty);
      await j.sync();
      expect(service.entries, isEmpty);
      final row = (await j.trashItems()).singleWhere((r) => r['id'] == 7);
      expect(await j.readTrash(row), containsPair('text', '旧版'));
      await expectLater(
        j.save('r7', {...old, 'text': '不能保存'}),
        throwsFormatException,
      );
      await j.changeTrash(row, true);
      expect((await j.entry('r7'))!['text'], '旧版');
      await j.save('r7', {...(await j.entry('r7'))!, 'text': '恢复后可编辑'});
      await j.sync();
      expect(service.entries[7], containsPair('text', '恢复后可编辑'));
      final other = (await j.trashItems()).singleWhere((r) => r['id'] == 1);
      await j.changeTrash(other, false);
      expect(service.trash, isEmpty);
    },
  );

  test(
    'remote trash reads sanitized full entries and scoped media URLs',
    () async {
      final root = await Directory.systemTemp.createTemp('mobile-trash-read');
      addTearDown(() => root.delete(recursive: true));
      final service = Service();
      final j = await Journal.open(service, 'reader', 1, root);
      addTearDown(j.shutdown);
      const src = '/api/calendar-journal/trash/8/media/0?v=3&asset=pic';
      service.trash[8] = {
        ...doc('完整正文'),
        'id': 8,
        'rev': 3,
        'deletedAt': DateTime.now().millisecondsSinceEpoch,
        'media': [
          {
            'identifier': 'pic',
            'kind': 'photos',
            'src': src,
            'local': '/untrusted',
          },
        ],
      };
      final item = (await j.trashItems()).single;
      final result = await j.readTrash(item);
      expect(result['text'], '完整正文');
      expect(maps(result['media']).single, {
        'identifier': 'pic',
        'kind': 'photos',
        'src': src,
      });
      expect(service.mediaUri(src).queryParameters['revision'], '3');
      expect(
        () => service.mediaUri('https://other.invalid$src'),
        throwsFormatException,
      );
      expect(
        () => service.mediaUri('/api/calendar-journal/trash/8'),
        throwsFormatException,
      );
      expect(await j.entry('r8'), isNull);
      expect(await j.hasDraft('r8'), isFalse);
      await j.changeTrash(item, false);
      await expectLater(j.readTrash(item), throwsA(isA<ApiError>()));
    },
  );

  test('scoped caches, unchanged revisions, and a server switch', () async {
    final root = await Directory.systemTemp.createTemp('mobile-profiles');
    addTearDown(() => root.delete(recursive: true));
    final api = Service();
    api.entries[7] = {...doc('只读'), 'id': 7, 'rev': 1};
    final first = await Journal.open(api, 'reader', 1, root);
    await first.sync();
    await first.sync();
    expect(api.reads, [
      [7],
    ]);
    await first.shutdown();
    final other = await Journal.open(Service(), 'other', 2, root);
    expect(await other.entry('r7'), isNull);
    await other.shutdown();
    expect(
      serverOrigin('https://journal.example:8443/'),
      'https://journal.example:8443',
    );
    expect(() => serverOrigin('http://journal.example'), throwsFormatException);
    expect(
      () =>
          api.mediaUri('https://other.example/api/calendar-journal/media/1/0'),
      throwsFormatException,
    );
  });
}
