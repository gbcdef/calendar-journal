import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' show ClientException;
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:uuid/uuid.dart';

import 'api.dart';
import 'location.dart';
import 'problem.dart';

const trashDuration = Duration(days: 30);
const createBin =
    'CREATE TABLE bin(k TEXT PRIMARY KEY, doc TEXT NOT NULL, deletedAt INTEGER NOT NULL, remoteId INTEGER, writer TEXT, pending INTEGER NOT NULL, edited INTEGER NOT NULL)';
const uuid = Uuid();
String digest(String value) => sha256.convert(utf8.encode(value)).toString();
Json decode(Object? value) => jsonDecode(value as String) as Json;
// Preserve the on-disk draft labels used by previous app versions.
const pendingDraftState = '待同步';
const draftRestoredElsewhere = '这篇日记已在其他设备恢复，请核对本机修改';
const draftUpdatedElsewhere = '网页已更新，请核对两个版本';

class Journal extends ChangeNotifier {
  Journal(this.api, this.account, this.accountId, this.directory, this.db);
  final JournalApi api;
  final String account;
  final int accountId;
  final Directory directory;
  final Database db;
  bool syncing = false, closed = false, expired = false;
  JournalMessage? status;
  Object? syncError;
  List<Json> books = [];
  bool sundayFirst = false;
  final editing = <String>{};
  String? writing;
  final downloads = <String, Future<File>>{};
  Future<void>? running;
  bool trashQueuedDuringSync = false;

  static Future<Journal> open(
    JournalApi api,
    String account,
    int accountId,
    Directory root,
  ) async {
    final dir = Directory(
      p.join(root.path, digest('${api.origin}/$accountId/$account')),
    );
    await dir.create(recursive: true);
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
    final db = await openDatabase(
      p.join(dir.path, 'journal.db'),
      version: 2,
      onUpgrade: (db, old, _) async {
        if (old < 2) await db.execute(createBin);
      },
      onCreate: (db, _) async {
        await db.execute(createBin);
        await db.execute(
          'CREATE TABLE remote(id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, doc TEXT NOT NULL)',
        );
        await db.execute(
          'CREATE TABLE draft(k TEXT PRIMARY KEY, doc TEXT NOT NULL, issue TEXT)',
        );
        await db.execute(
          'CREATE TABLE outbox(k TEXT PRIMARY KEY, token TEXT NOT NULL, doc TEXT NOT NULL)',
        );
        await db.execute(
          'CREATE TABLE settings(k TEXT PRIMARY KEY, value TEXT NOT NULL)',
        );
      },
    );
    final j = Journal(api, account, accountId, dir, db);
    for (final row in await db.query('settings')) {
      if (row['k'] == 'books') {
        j.books = maps(jsonDecode(row['value'] as String));
      }
      if (row['k'] == 'sundayFirst') j.sundayFirst = row['value'] == '1';
    }
    await j.expireLocalTrash();
    // A picker may have finished copying just before the process was killed.
    // Only collect unreferenced staging files at open, before any editor exists.
    final uploads = Directory(p.join(dir.path, 'uploads'));
    if (await uploads.exists()) {
      final active = <String>{};
      for (final table in ['draft', 'outbox', 'bin']) {
        for (final row in await db.query(table, columns: ['doc'])) {
          for (final m in maps(decode(row['doc'])['media'])) {
            if (m['local'] is String) active.add(m['local']);
          }
        }
      }
      await for (final f in uploads.list()) {
        if (f is File && !active.contains(f.path)) await f.delete();
      }
    }
    return j;
  }

  void changed() {
    if (!closed) notifyListeners();
  }

  Future<void> setSundayFirst(bool enabled) async {
    await db.insert('settings', {
      'k': 'sundayFirst',
      'value': enabled ? '1' : '0',
    }, conflictAlgorithm: ConflictAlgorithm.replace);
    sundayFirst = enabled;
    changed();
  }

  // A draft replaces its remote entry in every view, including counts.
  static const _docs =
      '''
    WITH docs AS (
      SELECT k,doc,coalesce(issue,'$pendingDraftState') AS state FROM draft
      UNION ALL SELECT 'r'||id, doc, '' FROM remote
      WHERE NOT EXISTS (SELECT 1 FROM draft WHERE draft.k='r'||remote.id)
        AND NOT EXISTS (SELECT 1 FROM bin WHERE remoteId=remote.id)
    )
  ''';

  Future<List<Json>> counts() => db.rawQuery(
    _docs +
        r'''
    SELECT json_extract(doc,'$.book') AS book, count(*) AS total,
      count(*) FILTER (WHERE json_extract(doc,'$.star')=1) AS stars
    FROM docs GROUP BY book
  ''',
  );

  Future<List<Json>> _browse(
    String select,
    String query,
    int? book,
    bool starred,
    String date, [
    int? limit,
  ]) {
    final filters = <String>[];
    final args = <Object>[];
    if (book != null) {
      filters.add(r"json_extract(doc,'$.book')=?");
      args.add(book);
    }
    if (starred) filters.add(r"json_extract(doc,'$.star')=1");
    if (date.isNotEmpty) {
      filters.add(r"json_extract(doc,'$.date') LIKE ?");
      args.add('$date%');
    }
    if (query.isNotEmpty) {
      filters.add(
        r'''instr(lower(coalesce(json_extract(doc,'$.text'),'')||' '||
        coalesce(json_extract(doc,'$.tags'),'')||' '||
        coalesce(json_extract(doc,'$.location.placeName'), CASE WHEN json_type(doc,'$.location') IS NULL THEN json_extract(doc,'$.place') END,'')),lower(?))>0''',
      );
      args.add(query);
    }
    final where = filters.isEmpty ? '' : 'WHERE ${filters.join(' AND ')}';
    return db.rawQuery(
      '$_docs, matching AS (SELECT * FROM docs $where) $select',
      [...args, ?limit],
    );
  }

  Future<List<Json>> timeline(
    String query,
    int? book,
    int limit, {
    String day = '',
    bool starred = false,
  }) => _browse(
    r'''
      SELECT k,state,json_extract(doc,'$.date') AS date,
        substr(json_extract(doc,'$.text'),1,360) AS text,
        coalesce(json_extract(doc,'$.location.placeName'), CASE WHEN json_type(doc,'$.location') IS NULL THEN json_extract(doc,'$.place') END) AS place,
        json_extract(doc,'$.book') AS book,json_array_length(doc,'$.media') AS files,
        json_extract(doc,'$.star') AS star,json_extract(doc,'$.media[0]') AS cover
      FROM matching ORDER BY date DESC,k DESC LIMIT ?
    ''',
    query,
    book,
    starred,
    day,
    limit,
  );

  Future<List<Json>> monthDays(
    String query,
    int? book,
    bool starred,
    String month,
  ) => _browse(
    r'''
      SELECT substr(json_extract(doc,'$.date'),1,10) AS day, count(*) AS total,
        max((SELECT value FROM json_each(doc,'$.media')
          WHERE json_extract(value,'$.kind')='photos' LIMIT 1)) AS cover
      FROM matching GROUP BY day
    ''',
    query,
    book,
    starred,
    month,
  );

  Future<List<Json>> media(String query, int? book, bool starred, int limit) =>
      _browse(
        r'''
      SELECT k,json_extract(doc,'$.date') AS date, asset.value AS cover
      FROM matching, json_each(doc,'$.media') AS asset
      WHERE json_extract(asset.value,'$.src') IS NOT NULL
        OR json_extract(asset.value,'$.local') IS NOT NULL
      ORDER BY date DESC,k DESC,asset.key LIMIT ?
    ''',
        query,
        book,
        starred,
        '',
        limit,
      );

  Future<Json?> remote(int? id) async {
    if (id == null) return null;
    final rows = await db.query('remote', where: 'id=?', whereArgs: [id]);
    return rows.isEmpty ? null : decode(rows.first['doc']);
  }

  Future<Json?> entry(String key) => db.transaction((tx) async {
    final id = key.startsWith('r') ? int.tryParse(key.substring(1)) : null;
    if (await _inTrash(tx, key, id)) return null;
    final draft = await tx.query('draft', where: 'k=?', whereArgs: [key]);
    if (draft.isNotEmpty) return decode(draft.single['doc']);
    if (id == null) return null;
    final remote = await tx.query('remote', where: 'id=?', whereArgs: [id]);
    return remote.isEmpty ? null : decode(remote.single['doc']);
  });

  Future<bool> _inTrash(DatabaseExecutor tx, String key, int? id) async =>
      (await tx.query(
        'bin',
        columns: ['k'],
        where: id == null ? 'k=?' : 'k=? OR remoteId=?',
        whereArgs: [key, ?id],
        limit: 1,
      )).isNotEmpty;

  Future<void> save(String key, Json doc) async {
    await db.transaction((tx) async {
      if (await _inTrash(tx, key, doc['id'] as int?)) {
        throw const JournalProblem(JournalMessage.restoreFirst);
      }
      await tx.rawInsert(
        'INSERT INTO draft(k,doc) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET doc=excluded.doc',
        [key, jsonEncode(doc)],
      );
    });
    changed();
  }

  Future<void> cache(DatabaseExecutor tx, Json doc) => tx
      .rawInsert(
        'INSERT INTO remote(id,rev,doc) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,doc=excluded.doc WHERE remote.rev<=excluded.rev',
        [doc['id'], doc['rev'], jsonEncode(doc)],
      )
      .then((_) {});

  Future<void> sync() {
    if (running != null) return running!;
    final task = _sync();
    running = task;
    task.whenComplete(() {
      if (identical(running, task)) running = null;
      if (trashQueuedDuringSync && !closed) {
        trashQueuedDuringSync = false;
        unawaited(sync());
      }
    });
    return task;
  }

  Future<void> _sync() async {
    if (closed) return;
    syncing = true;
    changed();
    try {
      await expireLocalTrash();
      final conflict = await _sendTrash();
      final index = await api.json('index') as Json;
      if (index['user']['name'] != account ||
          index['user']['id'] != accountId) {
        throw ApiError(401, '', reason: JournalMessage.accountChanged);
      }
      if (index['mobileSync'] != 1) {
        throw ApiError(426, '', reason: JournalMessage.serverUpgradeRequired);
      }
      expired = false;
      books = maps(index['books']);
      await db.insert('settings', {
        'k': 'books',
        'value': jsonEncode(books),
      }, conflictAlgorithm: ConflictAlgorithm.replace);
      final entries = maps(index['entries']);
      final known = {
        for (final row in await db.query('remote', columns: ['id', 'rev']))
          row['id']: row['rev'],
      };
      final ids = entries.map((e) => e['id'] as int).toSet();
      final missing = known.keys.where((id) => !ids.contains(id));
      await db.transaction((tx) async {
        // A restore on another device puts the ID back in the active index.
        // Drop the stale trash shadow before the next local edit or deletion.
        if (ids.isNotEmpty) {
          final activeIds = [jsonEncode(ids.toList())];
          const restored =
              'pending=0 AND remoteId IN (SELECT value FROM json_each(?))';
          for (final archived in await tx.query(
            'bin',
            where: '$restored AND edited=1',
            whereArgs: activeIds,
          )) {
            final doc = decode(archived['doc']);
            doc['id'] = archived['remoteId'];
            await tx.insert('draft', {
              'k': "r${archived['remoteId']}",
              'doc': jsonEncode(doc),
              'issue': draftRestoredElsewhere,
            }, conflictAlgorithm: ConflictAlgorithm.ignore);
          }
          await tx.delete('bin', where: restored, whereArgs: activeIds);
        }
        for (final id in missing) {
          await tx.delete('remote', where: 'id=?', whereArgs: [id]);
        }
      });
      // Capture local work after indexing, then pull the snapshot in bounded batches.
      final queue = await db.rawQuery(r'''
        SELECT k, json_type(doc,'$.pendingAddress') IS NOT NULL AND
          NOT EXISTS(SELECT 1 FROM outbox WHERE outbox.k=draft.k) AS lookup
        FROM draft WHERE issue IS NULL
      ''');
      var waitingForAddress = false;
      for (final row in queue) {
        final key = row['k'] as String;
        if (editing.contains(key) || closed) continue;
        writing = key;
        try {
          // Resolve offline picks before freezing an upload. Never change a
          // previous request which might already have been accepted.
          if (row['lookup'] == 1 && !await _resolveAddress(key)) {
            waitingForAddress = true;
            continue;
          }
          await _push(key);
        } on ApiError catch (e) {
          if (![400, 404, 409, 413, 415, 422].contains(e.status)) rethrow;
          await db.update(
            'draft',
            {'issue': e.message.isEmpty ? 'http:${e.status}' : e.message},
            where: 'k=?',
            whereArgs: [key],
          );
          // A definitive rejection can be corrected and submitted with a fresh key.
          await db.delete('outbox', where: 'k=?', whereArgs: [key]);
        } finally {
          writing = null;
        }
      }
      final changedIds = entries
          .where((e) => known[e['id']] != e['rev'])
          .map((e) => e['id'])
          .toList();
      for (var i = 0; i < changedIds.length && !closed; i += 24) {
        final docs = maps(
          await api.json('sync/read', changedIds.skip(i).take(24).toList()),
        );
        await db.transaction((tx) async {
          for (final d in docs) {
            await cache(tx, d);
          }
        });
        changed();
      }
      status = conflict
          ? JournalMessage.trashConflict
          : waitingForAddress
          ? JournalMessage.draftsPendingAddress
          : JournalMessage.synced;
      syncError = null;
    } catch (e) {
      expired = e is ApiError && e.status == 401;
      status = null;
      syncError = e;
    } finally {
      syncing = false;
      changed();
    }
  }

  Future<bool> _resolveAddress(String key) async {
    final rows = await db.query('draft', where: 'k=?', whereArgs: [key]);
    if (rows.isEmpty) return true;
    final raw = rows.single['doc'];
    final doc = decode(raw);
    final request = doc['pendingAddress'] as Json?;
    final point = EntryLocation.readPoint(doc);
    if (request == null || point == null) return true;
    final EntryLocation resolved;
    try {
      resolved = await EntryLocation(
        point,
        accuracy: request['accuracy'],
      ).lookup(api);
    } catch (e) {
      if (e is ApiError && e.status == 401) rethrow;
      return false;
    }
    resolved.apply(doc, photoTime: request['photoTime'] == true);
    return await db.update(
          'draft',
          {'doc': jsonEncode(doc)},
          where: 'k=? AND doc=?',
          whereArgs: [key, raw],
        ) ==
        1;
  }

  Future<void> _push(String key) async {
    final pending = await db.transaction((tx) async {
      final old = await tx.query('outbox', where: 'k=?', whereArgs: [key]);
      if (old.isNotEmpty) return old.first;
      final work = await tx.query('draft', where: 'k=?', whereArgs: [key]);
      if (work.isEmpty) return null;
      final doc = decode(work.first['doc']);
      if (doc['id'] == null &&
          (doc['text'] as String).trim().isEmpty &&
          maps(doc['media']).isEmpty) {
        return null;
      }
      final record = {'k': key, 'doc': work.first['doc'], 'token': uuid.v4()};
      await tx.insert('outbox', record);
      return record;
    });
    if (pending == null) return;
    final snapshot = decode(pending['doc']);
    final ack = await api.write({
      ...snapshot,
      'account': account,
    }, pending['token'] as String);
    final fresh = await api.json('entries/${ack['id']}') as Json;
    await db.transaction((tx) async {
      await cache(tx, fresh);
      final current = (await tx.query(
        'draft',
        where: 'k=?',
        whereArgs: [key],
      )).single;
      await tx.delete('outbox', where: 'k=?', whereArgs: [key]);
      await tx.delete('draft', where: 'k=?', whereArgs: [key]);
      if (current['doc'] != pending['doc']) {
        final d = decode(current['doc']);
        d['id'] = ack['id'];
        d['rev'] = ack['rev'];
        final confirmed = {
          for (final m in maps(fresh['media'])) m['identifier']: m,
        };
        d['media'] = maps(d['media'])
            .map((m) => confirmed[m['identifier']] ?? m)
            .toList();
        await tx.insert('draft', {
          'k': "r${ack['id']}",
          'doc': jsonEncode(d),
          if (fresh['rev'] != ack['rev']) 'issue': draftUpdatedElsewhere,
        });
      }
    });
    for (final m in maps(snapshot['media']).where((m) => m['local'] != null)) {
      final remote = maps(fresh['media'])
          .where((r) => r['identifier'] == m['identifier'])
          .firstOrNull;
      if (remote?['src'] == null) continue;
      final target = _cacheFile(remote!, remote['src'], false);
      try {
        await target.parent.create(recursive: true);
        await File(m['local']).rename(target.path);
      } on FileSystemException {
        /* The server already confirmed this media. */
      }
    }
  }

  Future<void> expireLocalTrash() async {
    final cutoff = DateTime.now()
        .subtract(trashDuration)
        .millisecondsSinceEpoch;
    await db.delete(
      'bin',
      where: 'deletedAt<=? AND pending=0',
      whereArgs: [cutoff],
    );
  }

  Future<void> removeEntry(String key, Json doc) async {
    // Commit locally while the editor holds this key. Neither a network round trip
    // nor an unrelated index download belongs on the navigation path.
    await db.transaction((tx) async {
      final queue = await tx.query(
        'outbox',
        columns: ['token'],
        where: 'k=?',
        whereArgs: [key],
      );
      final draft = await tx.query(
        'draft',
        columns: ['k'],
        where: 'k=?',
        whereArgs: [key],
      );
      final token = queue.firstOrNull?['token'];
      final remote = doc['id'] != null || token != null;
      await tx.insert('bin', {
        'k': key,
        'doc': jsonEncode(doc),
        'deletedAt': DateTime.now().millisecondsSinceEpoch,
        'remoteId': doc['id'],
        'writer': remote ? token ?? uuid.v4() : null,
        'pending': remote ? 1 : 0,
        'edited': draft.isNotEmpty || doc['id'] == null ? 1 : 0,
      });
      await tx.delete('outbox', where: 'k=?', whereArgs: [key]);
      await tx.delete('draft', where: 'k=?', whereArgs: [key]);
      if (doc['id'] != null) {
        await tx.delete('remote', where: 'id=?', whereArgs: [doc['id']]);
      }
    });
    if (syncing) trashQueuedDuringSync = true;
    changed();
  }

  Future<bool> _sendTrash() async {
    bool conflict = false;
    for (final row in await db.query('bin', where: 'pending=1')) {
      final doc = decode(row['doc']);
      try {
        final id = await api.trashEntry(
          account,
          row['remoteId'] as int?,
          doc['rev'],
          row['writer'] as String,
          row['deletedAt'] as int,
        );
        await db.update(
          'bin',
          {'remoteId': id, 'pending': 0},
          where: 'k=?',
          whereArgs: [row['k']],
        );
      } on ApiError catch (e) {
        if (e.status != 409) rethrow;
        await db.transaction((tx) async {
          if (row['edited'] == 1) {
            await tx.insert('draft', {
              'k': row['k'],
              'doc': row['doc'],
              'issue': e.message.isEmpty ? 'http:${e.status}' : e.message,
            });
          }
          await tx.delete('bin', where: 'k=?', whereArgs: [row['k']]);
        });
        conflict = true;
      }
    }
    return conflict;
  }

  Future<List<Json>> localTrash() async {
    await expireLocalTrash();
    final cutoff = DateTime.now()
        .subtract(trashDuration)
        .millisecondsSinceEpoch;
    return [
      for (final row in await db.query(
        'bin',
        where: 'deletedAt>?',
        whereArgs: [cutoff],
        orderBy: 'deletedAt DESC',
      ))
        {
          ...decode(row['doc']),
          'id': row['remoteId'],
          'k': row['k'],
          'deletedAt': row['deletedAt'],
          'pending': row['pending'] == 1,
        },
    ];
  }

  Future<List<Json>> trashItems() async {
    final before = await localTrash();
    final remote = maps(await api.json('trash'));
    final rows = <Json>[];
    for (final server in remote) {
      final local = before.where((d) => d['id'] == server['id']).firstOrNull;
      rows.add({
        ...server,
        if (local != null) ...{'k': local['k'], 'text': local['text']},
        'pending': local?['pending'] == true,
      });
    }
    for (final local in before) {
      if (local['id'] == null || local['pending'] == true) {
        if (!rows.any((d) => d['k'] == local['k'])) rows.add(local);
      } else if (!remote.any((d) => d['id'] == local['id'])) {
        // A different device restored or purged the server item.
        await db.delete(
          'bin',
          where: 'k=? AND pending=0 AND deletedAt=?',
          whereArgs: [local['k'], local['deletedAt']],
        );
      }
    }
    rows.sort(
      (a, b) => (b['deletedAt'] as int).compareTo(a['deletedAt'] as int),
    );
    return rows;
  }

  Future<Json> readTrash(Json item) async {
    final key = item['k'];
    final id = item['id'];
    final rows = key == null
        ? <Json>[]
        : await db.query(
            'bin',
            where: 'k=? AND deletedAt>?',
            whereArgs: [
              key,
              DateTime.now().subtract(trashDuration).millisecondsSinceEpoch,
            ],
          );
    final row = rows.firstOrNull;
    final local = row == null ? null : decode(row['doc']);
    final remoteId = row == null ? id : row['remoteId'];
    if (row?['pending'] == 1 || remoteId == null) {
      if (local != null) return local;
      throw const JournalProblem(JournalMessage.missingFromTrash);
    }
    final Json server;
    try {
      server = serverEntry(await api.json('trash/$remoteId') as Json);
    } catch (e) {
      if (local != null &&
          (e is SocketException ||
              e is ClientException ||
              e is TimeoutException)) {
        return local;
      }
      rethrow;
    }
    if (local == null) return server;
    final assets = {for (final m in maps(server['media'])) m['identifier']: m};
    return {
      ...local,
      'media': [
        for (final m in maps(local['media']))
          if (m['local'] != null)
            m
          else
            {
              'identifier': m['identifier'],
              'kind': m['kind'],
              'extension': m['extension'],
              ...?assets[m['identifier']],
              'cachedSrc': m['src'],
              'cachedThumb': m['thumb'],
            },
      ],
    };
  }

  Future<void> changeTrash(Json item, bool restore) async {
    if (item['pending'] == true) {
      throw const JournalProblem(JournalMessage.waitForTrashSync);
    }
    final key = item['k'];
    final id = item['id'];
    final records = key == null
        ? []
        : await db.query('bin', where: 'k=?', whereArgs: [key]);
    final local = records.firstOrNull;
    final expired =
        (item['deletedAt'] as int) + trashDuration.inMilliseconds <=
        DateTime.now().millisecondsSinceEpoch;
    if (expired || (id == null && local == null)) {
      throw const JournalProblem(JournalMessage.trashExpired);
    }
    Json? restored;
    if (id != null) {
      final result = await api.json(
        "trash/$id/${restore ? 'restore' : 'purge'}",
        {'rev': item['rev']},
      );
      if (restore) restored = serverEntry(result as Json);
    }
    await db.transaction((tx) async {
      if (restored != null) await cache(tx, restored);
      if (restore && local != null && local['edited'] == 1) {
        final doc = decode(local['doc']);
        if (restored != null) {
          doc['id'] = id;
          doc['rev'] = restored['rev'];
          final assets = {
            for (final m in maps(restored['media'])) m['identifier']: m,
          };
          doc['media'] = [
            for (final m in maps(doc['media'])) assets[m['identifier']] ?? m,
          ];
        }
        await tx.insert('draft', {
          'k': id == null ? uuid.v4() : 'r$id',
          'doc': jsonEncode(doc),
        });
      }
      if (key != null) await tx.delete('bin', where: 'k=?', whereArgs: [key]);
      if (!restore && id != null) {
        await tx.delete('remote', where: 'id=?', whereArgs: [id]);
      }
    });
    changed();
  }

  Future<int> createBook(String name) async {
    final result = await api.json('books', {'name': name, 'color': '#15ae90'});
    await running;
    await sync();
    final id = result['id'] as int;
    if (!books.any((b) => b['id'] == id)) {
      throw const JournalProblem(JournalMessage.journalAlreadyCreated);
    }
    return id;
  }

  Future<bool> hasDraft(String key) async => (await db.query(
    'draft',
    columns: ['k'],
    where: 'k=?',
    whereArgs: [key],
  )).isNotEmpty;

  Future<String?> issue(String key) async {
    final row = await db.query(
      'draft',
      columns: ['issue'],
      where: 'k=?',
      whereArgs: [key],
    );
    return row.isEmpty ? null : row.first['issue'] as String?;
  }

  Future<void> resolve(String key, Json? doc) async {
    await db.transaction((tx) async {
      await tx.delete('draft', where: 'k=?', whereArgs: [key]);
      await tx.delete('outbox', where: 'k=?', whereArgs: [key]);
      if (doc != null) {
        await tx.insert('draft', {'k': key, 'doc': jsonEncode(doc)});
      }
    });
    changed();
  }

  File _cacheFile(Json media, String path, bool preview) {
    final ext = preview
        ? 'jpg'
        : (media['extension'] ??
              {
                'photos': 'jpg',
                'videos': 'mp4',
                'audios': 'm4a',
                'pdfAttachments': 'pdf',
              }[media['kind']]);
    return File(p.join(directory.path, 'cache', '${digest(path)}.$ext'));
  }

  Future<File> attachment(Json media, {bool preview = false}) async {
    if (media['local'] != null) return File(media['local']);
    if (media['cachedSrc'] case final String src) {
      final original = _cacheFile(media, src, false);
      if (await original.exists()) return original;
      if (preview) {
        final cached = _cacheFile(media, media['cachedThumb'] ?? src, true);
        if (await cached.exists()) return cached;
      }
    }
    final path = (preview ? media['thumb'] : null) ?? media['src'];
    if (path == null) {
      throw const JournalProblem(JournalMessage.missingOriginal);
    }
    final target = _cacheFile(media, path, preview);
    if (preview && media['kind'] == 'photos' && media['src'] != null) {
      final original = _cacheFile(media, media['src'], false);
      if (await original.exists()) return original;
    }
    if (await target.exists()) return target;
    return downloads
        .putIfAbsent(target.path, () async {
          await target.parent.create(recursive: true);
          await api.download(path, target);
          return target;
        })
        .whenComplete(() => downloads.remove(target.path));
  }

  Future<void> shutdown() async {
    closed = true;
    api.client.close();
    await running;
    await db.close();
  }
}
