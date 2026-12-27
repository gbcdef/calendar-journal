import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/services.dart' show MethodChannel, PlatformException;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;

import '../core/api.dart';
import '../core/journal.dart';
import '../core/location.dart';
import '../core/photo_metadata.dart';
import '../main.dart' show accent, ink;
import 'body.dart';
import 'location_picker.dart';

const formats = {
  'photos': ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'avif'],
  'videos': ['mp4', 'mov', 'm4v', 'webm'],
  'audios': ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac'],
  'pdfAttachments': ['pdf'],
};

class EntryPage extends StatefulWidget {
  const EntryPage({
    super.key,
    required this.journal,
    required String this.entryKey,
    required this.doc,
    required this.create,
  });
  const EntryPage.trash({super.key, required this.journal, required this.doc})
    : entryKey = null,
      create = false;
  final Journal journal;
  final String? entryKey;
  final Json doc;
  final bool create;
  @override
  State<EntryPage> createState() => _EntryPageState();
}

class _EntryPageState extends State<EntryPage> {
  Journal get j => widget.journal;
  bool get readOnly => widget.entryKey == null;
  String get entryKey => widget.entryKey!;
  late Json doc;
  late List<Object> blocks;
  late bool edit;
  Paragraph? last;
  String? problem, issue;
  bool starring = false,
      dirty = false,
      saving = false,
      adding = false,
      deleting = false,
      allowPop = false;
  Future<void> pending = Future.value();
  int version = 0;
  @override
  void initState() {
    super.initState();
    doc = widget.doc;
    blocks = splitBody(doc);
    edit = widget.create;
    if (!readOnly) {
      j.issue(entryKey).then((s) {
        if (mounted) setState(() => issue = s);
      });
    }
  }

  @override
  void dispose() {
    for (final b in blocks.whereType<Paragraph>()) {
      b.dispose();
    }
    super.dispose();
  }

  void alert(String s) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s)));
    }
  }

  void change() {
    if (!mounted || deleting || readOnly) return;
    doc['text'] = joinBody(blocks);
    final n = ++version;
    final snapshot = jsonEncode(doc);
    setState(() {
      dirty = true;
      saving = true;
    });
    pending = pending.then((_) async {
      if (n != version) return;
      try {
        await j.save(entryKey, decode(snapshot));
        if (mounted && n == version) {
          setState(() {
            saving = false;
            problem = null;
          });
        }
      } catch (e) {
        if (mounted) {
          setState(() {
            saving = false;
            problem = describe(e);
          });
        }
      }
    });
  }

  Future<void> leave() async {
    if (adding || starring || deleting || allowPop) return;
    await pending;
    if (!mounted) return;
    if (problem != null) {
      alert('本机保存失败，请重试');
      change();
      return;
    }
    closePage();
  }

  void closePage() {
    setState(() => allowPop = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) Navigator.of(context).pop();
    });
  }

  Future<void> deleteEntry() async {
    if (adding || starring || deleting) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('移入垃圾箱？'),
        content: const Text('30 天内可在垃圾箱中恢复这篇日记。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true) return;
    setState(() => deleting = true);
    try {
      await pending;
      await j.removeEntry(entryKey, doc);
      if (mounted) closePage();
    } catch (e) {
      if (mounted) setState(() => deleting = false);
      alert(describe(e));
    }
  }

  Future<void> toggleStar() async {
    if (starring) return;
    setState(() => starring = true);
    try {
      // A revision-only update must never overwrite a pending local draft.
      if (dirty || doc['id'] == null || await j.hasDraft(entryKey)) {
        alert('请先同步这篇日记，再调整星标');
        return;
      }
      final next = await j.api.setStar(
        doc['id'],
        doc['rev'],
        doc['star'] != true,
      );
      await j.cache(j.db, next);
      j.changed();
      if (!mounted) return;
      for (final b in blocks.whereType<Paragraph>()) {
        b.dispose();
      }
      doc = next;
      blocks = splitBody(doc);
      last = null;
    } catch (error) {
      alert(describe(error));
      unawaited(j.sync());
    } finally {
      if (mounted) setState(() => starring = false);
    }
  }

  Future<void> chooseDate({bool timeOnly = false}) async {
    final old = DateTime.parse("${doc['date']}Z");
    final date = timeOnly
        ? old
        : await showDatePicker(
            context: context,
            initialDate: old,
            firstDate: DateTime(1),
            lastDate: DateTime(9999, 12, 31),
            helpText: '日记日期',
            confirmText: '下一步',
          );
    if (date == null || !mounted) return;
    final t = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(old),
      helpText: '日记时间',
      initialEntryMode: TimePickerEntryMode.input,
      builder: (ctx, child) => MediaQuery(
        data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (t == null || !mounted) return;
    // Preserve the entry's wall clock and zone, independent of the phone's DST.
    final value = DateTime.utc(
      date.year,
      date.month,
      date.day,
      t.hour,
      t.minute,
      old.second,
    ).toIso8601String().substring(0, 19);
    if (value == doc['date']) return;
    doc['date'] = value;
    change();
  }

  String? get placeName {
    final String? name = doc.containsKey('location')
        ? (doc['location']?['placeName'] ?? doc['location']?['address'])
        : (doc['place'] ?? doc['address']);
    final point = EntryLocation.readPoint(doc);
    if (name != null && name.trim().isNotEmpty) return name;
    return point == null ? null : gpsText(point);
  }

  Future<void> chooseLocation() async {
    final choice = await Navigator.push<LocationChoice>(
      context,
      MaterialPageRoute(
        builder: (_) => LocationPicker(
          api: j.api,
          initial: EntryLocation.readPoint(doc),
          canRemove: placeName != null || doc['hasLocation'] == true,
        ),
      ),
    );
    if (!mounted || choice == null) return;
    final location = choice.location;
    if (location == null) {
      EntryLocation.clear(doc);
    } else {
      location.apply(doc);
    }
    change();
  }

  Future<void> photoPosition(
    double lat,
    double lon, {
    required bool photoTime,
  }) async {
    final point = gpsPoint(lat, lon);
    if (point == null) return;
    final pick = EntryLocation(point);
    pick.apply(doc, photoTime: photoTime);
    change();
    try {
      final resolved = await pick.lookup(j.api);
      if (!mounted) return;
      resolved.apply(doc, photoTime: photoTime);
      change();
    } catch (_) {
      alert('坐标已保存，联网后将自动查询地址');
    }
  }

  Future<String?> input(String title, String initial) async {
    var value = initial;
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: TextFormField(
          initialValue: initial,
          onChanged: (s) => value = s,
          autofocus: true,
          maxLength: 600,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, value.trim()),
            child: const Text('完成'),
          ),
        ],
      ),
    );
  }

  Paragraph get active => last != null && blocks.contains(last)
      ? last!
      : blocks.whereType<Paragraph>().last;
  void format(String before, [String after = '']) {
    final b = active, c = b.controller, s = c.selection;
    final start = s.isValid ? s.start : c.text.length,
        end = s.isValid ? s.end : c.text.length;
    final selected = c.text.substring(start, end);
    c.value = TextEditingValue(
      text: c.text.replaceRange(start, end, '$before$selected$after'),
      selection: TextSelection(
        baseOffset: start + before.length,
        extentOffset: end + before.length,
      ),
    );
    b.focus.requestFocus();
    change();
  }

  Future<bool> requestPhotoLocation() async {
    if (defaultTargetPlatform != TargetPlatform.android) return false;
    try {
      return await const MethodChannel('journal/photo')
              .invokeMethod<bool>('requestMediaLocation') ??
          false;
    } on PlatformException {
      return false;
    }
  }

  Future<void> photoMetadata(Iterable<String> paths) async {
    final (:date, :gps, :gpsPhoto) = await readPhotoBatch(paths);
    if (!mounted) return;
    if (date == null && gps == null) {
      alert('首张照片没有拍摄时间，本批照片也没有可用位置，已保留日记信息');
      return;
    }
    final use = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('采用照片信息？'),
        content: Text(
          [
            if (date != null)
              '首张时间  ${date.toIso8601String().substring(0, 19).replaceFirst('T', ' ')}',
            if (gps != null)
              '第 $gpsPhoto 张位置  ${gps.latitude.toStringAsFixed(5)}, ${gps.longitude.toStringAsFixed(5)}'
            else
              '本批照片没有可用的拍摄位置，将保留日记位置',
          ].join('\n'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('保留日记信息'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('采用'),
          ),
        ],
      ),
    );
    if (use != true || !mounted) return;
    if (date != null) {
      doc['date'] = date.toIso8601String().substring(0, 19);
      change();
    }
    if (gps != null) {
      await photoPosition(
        gps.latitude,
        gps.longitude,
        photoTime: date != null && gpsPhoto == 1,
      );
    }
  }

  Future<void> attach({required bool photos}) async {
    if (adding) return;
    setState(() => adding = true);
    try {
      final remaining =
          60 - maps(doc['media']).where((m) => m['local'] != null).length;
      if (remaining <= 0) throw const FormatException('一次最多添加 60 个附件');
      final List<({String name, String? path})> files;
      final withLocation = photos && await requestPhotoLocation();
      if (!mounted) return;
      if (photos && !withLocation) {
        final images = await ImagePicker().pickMultiImage(limit: remaining);
        files = [
          for (final image in images) (name: image.name, path: image.path),
        ];
      } else {
        final picked = await FilePicker.pickFiles(
          // Android PICK_IMAGES always removes GPS. Image-only GET_CONTENT
          // lets the system gallery honour ACCESS_MEDIA_LOCATION.
          type: photos ? FileType.image : FileType.custom,
          allowedExtensions: photos
              ? null
              : formats.values.expand((v) => v).toList(),
        );
        files = [for (final file in picked) (name: file.name, path: file.path)];
      }
      if (!mounted || files.isEmpty) return;
      if (files.length > remaining) {
        throw FormatException('还可添加 $remaining 个附件，请重新选择');
      }
      final dir = Directory(p.join(j.directory.path, 'uploads'));
      await dir.create(recursive: true);
      final assets = <Json>[];
      for (final f in files) {
        final ext = p.extension(f.name).toLowerCase().replaceFirst('.', '');
        final kind = formats.entries
            .where((e) => e.value.contains(ext))
            .firstOrNull
            ?.key;
        if (kind == null ||
            f.path == null ||
            (await File(f.path!).length()) > 1024 * 1024 * 1024) {
          throw const FormatException('无法读取附件或文件过大');
        }
        final id = uuid.v4().replaceAll('-', '').toUpperCase();
        final dest = await File(f.path!).copy(p.join(dir.path, '$id.$ext'));
        assets.add({
          'identifier': id,
          'name': f.name,
          'local': dest.path,
          'kind': kind,
        });
      }
      final b = active, c = b.controller;
      final at = c.selection.isValid ? c.selection.end : c.text.length;
      final content = c.text;
      c.text = content.substring(0, at);
      final next = Paragraph(content.substring(at));
      blocks.insertAll(blocks.indexOf(b) + 1, [
        for (final m in assets) InlineAsset(m, marker(m)),
        next,
      ]);
      doc['media'] = [...maps(doc['media']), ...assets];
      last = next;
      change();
      final paths = assets
          .where((m) => m['kind'] == 'photos')
          .map((m) => m['local'] as String);
      if (paths.isNotEmpty) await photoMetadata(paths);
    } catch (e) {
      alert(describe(e));
    } finally {
      if (mounted) setState(() => adding = false);
    }
  }

  void remove(Json media) {
    final id = media['identifier'];
    blocks.removeWhere((b) => b is InlineAsset && b.media['identifier'] == id);
    doc['media'] = maps(doc['media'])
        .where((m) => m['identifier'] != id)
        .toList();
    change();
  }

  Future<void> review() async {
    await pending;
    Json? latest;
    try {
      if (doc['id'] != null) {
        latest = await j.api.json("entries/${doc['id']}") as Json;
      }
    } on ApiError catch (e) {
      if (e.status != 404) {
        alert(e.message);
        return;
      }
    } catch (e) {
      alert(describe(e));
      return;
    }
    if (!mounted) return;
    final server = latest;
    final action = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('核对版本'),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('服务器', style: TextStyle(fontWeight: FontWeight.bold)),
              Text(server?['text'] ?? '服务器上没有这篇日记'),
              const Divider(),
              const Text('本机草稿', style: TextStyle(fontWeight: FontWeight.bold)),
              Text(joinBody(blocks)),
              const Divider(),
              Text(
                server != null
                    ? '采用本机草稿将按当前版本更新，保留服务端附件和本机新附件。'
                    : '可将本机正文和已保存在手机的新附件另存为新日记。',
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('继续核对'),
          ),
          if (server != null)
            TextButton(
              onPressed: () => Navigator.pop(ctx, 'server'),
              child: const Text('采用服务器版本'),
            ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, 'local'),
            child: Text(server == null ? '另存为新日记' : '采用本机草稿'),
          ),
        ],
      ),
    );
    if (action == null || !mounted) return;
    if (action == 'server') {
      await j.cache(j.db, server!);
      await j.resolve(entryKey, null);
    } else {
      final local = maps(doc['media']).where((m) => m['local'] != null);
      final media = [
        ...maps(server?['media']),
        ...local.where(
          (m) =>
              !maps(server?['media'])
                  .any((s) => s['identifier'] == m['identifier']),
        ),
      ];
      final ids = media.map((m) => m['identifier']).toSet();
      doc['text'] = joinBody(blocks)
          .replaceAllMapped(moment, (m) => ids.contains(m[1]) ? m[0]! : '');
      doc['media'] = media;
      if (server != null) {
        doc['rev'] = server['rev'];
      } else {
        doc.remove('rev');
        doc.remove('id');
      }
      await j.resolve(entryKey, doc);
    }
    await leave();
  }

  Widget toolbar() => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    child: Row(
      children: [
        IconButton(
          tooltip: '从相册添加照片',
          onPressed: adding ? null : () => attach(photos: true),
          icon: const Icon(Icons.add_photo_alternate_outlined),
        ),
        IconButton(
          tooltip: '添加文件',
          onPressed: adding ? null : () => attach(photos: false),
          icon: const Icon(Icons.attach_file),
        ),
        IconButton(
          tooltip: '选择位置',
          onPressed: adding ? null : chooseLocation,
          icon: const Icon(Icons.add_location_alt_outlined),
        ),
        IconButton(
          tooltip: '标题',
          onPressed: () => format('## '),
          icon: const Icon(Icons.title),
        ),
        IconButton(
          tooltip: '加粗',
          onPressed: () => format('**', '**'),
          icon: const Icon(Icons.format_bold),
        ),
        IconButton(
          tooltip: '斜体',
          onPressed: () => format('*', '*'),
          icon: const Icon(Icons.format_italic),
        ),
        IconButton(
          tooltip: '列表',
          onPressed: () => format('- '),
          icon: const Icon(Icons.format_list_bulleted),
        ),
        IconButton(
          tooltip: '引用',
          onPressed: () => format('> '),
          icon: const Icon(Icons.format_quote),
        ),
        IconButton(
          tooltip: '标签',
          onPressed: () async {
            final s = await input('标签（用逗号分隔）', (doc['tags'] as List).join('，'));
            if (s != null) {
              doc['tags'] = s
                  .split(RegExp('[,，]'))
                  .map((v) => v.trim())
                  .where((v) => v.isNotEmpty)
                  .toSet()
                  .toList();
              change();
            }
          },
          icon: const Icon(Icons.sell_outlined),
        ),
      ],
    ),
  );
  @override
  Widget build(BuildContext context) {
    final d = DateTime.parse("${doc['date']}Z");
    final used = blocks
        .whereType<InlineAsset>()
        .map((b) => b.media['identifier'])
        .toSet();
    final loose = maps(doc['media'])
        .where((m) => !used.contains(m['identifier']));
    final bookName =
        j.books.where((b) => b['id'] == doc['book']).firstOrNull?['name'] ??
        '日记本';
    return PopScope(
      canPop: readOnly || allowPop,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) leave();
      },
      child: AbsorbPointer(
        absorbing: deleting,
        child: Scaffold(
          appBar: AppBar(
            leading: BackButton(onPressed: readOnly ? null : leave),
            title: Text(
              edit || dirty
                  ? (saving
                        ? '正在保存…'
                        : problem != null
                        ? '本机保存失败'
                        : dirty
                        ? '本机已保存'
                        : '写日记')
                  : readOnly
                  ? '$bookName · 只读'
                  : bookName,
              style: const TextStyle(fontSize: 16),
            ),
            actions: readOnly
                ? null
                : [
                    IconButton(
                      tooltip: '删除日记',
                      onPressed: adding || starring || deleting
                          ? null
                          : deleteEntry,
                      icon: const Icon(Icons.delete_outline),
                    ),
                    if (edit)
                      TextButton(
                        onPressed: adding
                            ? null
                            : () async {
                                await pending;
                                if (mounted) setState(() => edit = false);
                              },
                        child: const Text('预览'),
                      ),
                    if (edit)
                      FilledButton.tonal(
                        onPressed: adding ? null : leave,
                        child: const Text('完成'),
                      )
                    else ...[
                      IconButton(
                        tooltip: doc['star'] == true ? '取消星标' : '添加星标',
                        onPressed: starring ? null : toggleStar,
                        icon: starring
                            ? const SizedBox.square(
                                dimension: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : doc['star'] == true
                            ? const Icon(
                                Icons.star_rounded,
                                color: Color(0xffba841d),
                              )
                            : const Icon(Icons.star_outline_rounded),
                      ),
                      IconButton(
                        tooltip: '编辑日记',
                        onPressed: starring
                            ? null
                            : () => setState(() => edit = true),
                        icon: const Icon(Icons.edit_outlined),
                      ),
                    ],
                    const SizedBox(width: 8),
                  ],
          ),
          body: SafeArea(
            child: Column(
              children: [
                if (issue != null)
                  MaterialBanner(
                    content: Text(issue!),
                    actions: [
                      TextButton(onPressed: review, child: const Text('核对版本')),
                    ],
                  ),
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(24, 16, 24, 60),
                    children: [
                      Align(
                        alignment: Alignment.centerLeft,
                        child: edit
                            ? PopupMenuButton<int>(
                                onSelected: (id) {
                                  doc['book'] = id;
                                  change();
                                },
                                itemBuilder: (_) => [
                                  for (final b in j.books)
                                    PopupMenuItem(
                                      value: b['id'] as int,
                                      child: Text(b['name']),
                                    ),
                                ],
                                child: Chip(
                                  label: Text(bookName),
                                  avatar: const Icon(
                                    Icons.book_outlined,
                                    size: 16,
                                  ),
                                ),
                              )
                            : InkWell(
                                onTap: readOnly || starring || adding
                                    ? null
                                    : chooseDate,
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 6,
                                  ),
                                  child: Text(
                                    '${d.year} 年',
                                    style: const TextStyle(
                                      color: accent,
                                      letterSpacing: 1.5,
                                    ),
                                  ),
                                ),
                              ),
                      ),
                      InkWell(
                        onTap: readOnly || adding || starring
                            ? null
                            : chooseDate,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            '${d.month}月${d.day}日',
                            style: const TextStyle(
                              fontSize: 38,
                              fontWeight: FontWeight.w600,
                              color: ink,
                            ),
                          ),
                        ),
                      ),
                      InkWell(
                        onTap: readOnly || adding || starring
                            ? null
                            : () => chooseDate(timeOnly: true),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Row(
                            children: [
                              Text(
                                '星期${'一二三四五六日'[d.weekday - 1]}  ·  ${(doc['date'] as String).substring(11, 16)}',
                                style: const TextStyle(color: accent),
                              ),
                              if (!readOnly) ...[
                                const SizedBox(width: 8),
                                const Icon(
                                  Icons.edit_calendar_outlined,
                                  size: 16,
                                  color: accent,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      if (readOnly && placeName != null)
                        Text(placeName!, style: const TextStyle(color: accent)),
                      if (!readOnly)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            onPressed: adding || starring
                                ? null
                                : chooseLocation,
                            icon: const Icon(
                              Icons.location_on_outlined,
                              size: 18,
                            ),
                            label: Text(placeName ?? '添加地点'),
                          ),
                        ),
                      if (!readOnly && doc['pendingAddress'] != null)
                        const Text(
                          '地址待查询，联网后自动更新',
                          style: TextStyle(color: accent, fontSize: 12),
                        ),
                      if ((doc['tags'] as List).isNotEmpty)
                        Text(
                          (doc['tags'] as List).map((s) => '#$s').join('   '),
                          style: const TextStyle(color: accent),
                        ),
                      const SizedBox(height: 16),
                      const Divider(),
                      const SizedBox(height: 12),
                      for (final block in blocks)
                        if (block is InlineAsset)
                          Attachment(
                            j,
                            block.media,
                            key: ObjectKey(block),
                            remove: edit ? () => remove(block.media) : null,
                          )
                        else if (block is Paragraph && edit)
                          TextField(
                            key: ObjectKey(block),
                            controller: block.controller,
                            focusNode: block.focus,
                            onTap: () => last = block,
                            onChanged: (_) {
                              last = block;
                              change();
                            },
                            minLines: blocks.length == 1 ? 6 : 1,
                            maxLines: null,
                            textCapitalization: TextCapitalization.sentences,
                            keyboardType: TextInputType.multiline,
                            style: const TextStyle(
                              fontSize: 18,
                              height: 1.6,
                              color: ink,
                            ),
                            decoration: InputDecoration(
                              border: InputBorder.none,
                              hintText: blocks.first == block ? '写下此刻…' : null,
                              isCollapsed: true,
                            ),
                          )
                        else if (block is Paragraph &&
                            block.controller.text.trim().isNotEmpty)
                          ReadingText(
                            block.controller.text,
                            origin: j.api.origin,
                          ),
                      for (final m in loose)
                        Attachment(j, m, remove: edit ? () => remove(m) : null),
                    ],
                  ),
                ),
                if (edit)
                  Material(
                    color: const Color(0xffeef1ec),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: toolbar(),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
