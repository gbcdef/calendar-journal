import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/journal.dart';
import '../core/trips.dart';
import '../main.dart' show accent;

class TripEditor extends StatefulWidget {
  const TripEditor(this.api, this.trip, {super.key});
  final JournalApi api;
  final Trip? trip;
  @override
  State<TripEditor> createState() => _TripEditorState();
}

class _TripEditorState extends State<TripEditor> {
  late final title = TextEditingController(text: widget.trip?.title);
  final added = <PlatformFile>[];
  final removed = <String>{};
  bool busy = false;
  String? error;

  @override
  void dispose() {
    title.dispose();
    super.dispose();
  }

  Future<void> pick() async {
    try {
      // Android providers disagree on the GPX MIME type. Validate extensions here.
      final files = await FilePicker.pickFiles();
      if (!mounted || files.isEmpty) return;
      if (files.any(
        (f) => f.path == null || !f.name.toLowerCase().endsWith('.gpx'),
      )) {
        throw const FormatException('请选择可读取的 GPX 文件');
      }
      setState(() {
        error = null;
        added.addAll(files);
      });
    } catch (e) {
      if (mounted) setState(() => error = describe(e));
    }
  }

  Future<void> save() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.api.saveTrip(
        trip: widget.trip,
        title: title.text,
        removed: removed,
        added: [for (final f in added) (name: f.name, path: f.path!)],
      );
      if (mounted) Navigator.pop(context, result);
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = describe(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final originals = widget.trip?.originals ?? <Json>[];
    final kept = originals.where((f) => !removed.contains(f['name']));
    final names = [
      for (final f in kept) f['name'] as String,
      for (final f in added) f.name,
    ];
    final bytes =
        kept.fold<int>(0, (n, f) => n + (f['bytes'] as int)) +
        added.fold<int>(0, (n, f) => n + (f.lengthSync() ?? 0));
    final problem = names.isEmpty
        ? '请至少保留一份 GPX'
        : names.length > 100 || bytes > 32 * 1024 * 1024
        ? '每趟最多 100 份文件，合计 32 MiB'
        : names.map((s) => s.toUpperCase()).toSet().length != names.length
        ? '文件重名，请先移除重复项'
        : widget.trip != null && title.text.trim().isEmpty
        ? '请输入旅行名称'
        : null;
    return PopScope(
      canPop: !busy,
      child: Scaffold(
        appBar: AppBar(title: Text(widget.trip == null ? '导入旅行' : '编辑旅行')),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              TextField(
                controller: title,
                enabled: !busy,
                maxLength: 60,
                onChanged: (_) => setState(() => error = null),
                decoration: const InputDecoration(
                  labelText: '旅行名称',
                  hintText: '选填，默认使用出发日期',
                ),
              ),
              OutlinedButton.icon(
                onPressed: busy ? null : pick,
                icon: const Icon(Icons.upload_file),
                label: const Text('选择 GPX 文件'),
              ),
              for (final f in originals)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    f['name'],
                    style: TextStyle(
                      decoration: removed.contains(f['name'])
                          ? TextDecoration.lineThrough
                          : null,
                    ),
                  ),
                  trailing: TextButton(
                    onPressed: busy
                        ? null
                        : () => setState(() {
                            error = null;
                            if (!removed.remove(f['name'])) {
                              removed.add(f['name']);
                            }
                          }),
                    child: Text(removed.contains(f['name']) ? '撤销移除' : '移除'),
                  ),
                ),
              for (final f in added)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(f.name),
                  trailing: IconButton(
                    tooltip: '取消添加',
                    icon: const Icon(Icons.close),
                    onPressed: busy
                        ? null
                        : () => setState(() {
                            added.remove(f);
                            error = null;
                          }),
                  ),
                ),
              const SizedBox(height: 16),
              const Text('每趟最多 100 份、32 MiB、12 万个轨迹点。原件会保留在日迹服务器，移除的文件会单独归档。'),
              const SizedBox(height: 16),
              if (error != null || problem != null)
                Text(
                  error ?? problem!,
                  style: TextStyle(
                    color: error == null
                        ? accent
                        : Theme.of(context).colorScheme.error,
                  ),
                ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: busy || problem != null ? null : save,
                child: Text(
                  busy
                      ? '正在整理轨迹…'
                      : widget.trip == null
                      ? '导入并查看地图'
                      : '保存修改',
                ),
              ),
              const Text(
                '打开地图时，在线底图服务会收到瓦片范围和 IP。',
                style: TextStyle(fontSize: 12),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class TripFiles extends StatefulWidget {
  const TripFiles(this.api, this.trip, {super.key});
  final JournalApi api;
  final Trip trip;
  @override
  State<TripFiles> createState() => _TripFilesState();
}

class _TripFilesState extends State<TripFiles> {
  bool busy = false;
  Future<void> download([String? name, bool original = false]) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final fileName = name ?? '${widget.trip.start}_${widget.trip.title}.zip';
      final saved = await FilePicker.saveFileFromStream(
        fileName: fileName.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_'),
        mimeType: name == null ? 'application/zip' : 'application/octet-stream',
        data: widget.api.tripFile(widget.trip, name: name, original: original),
      );
      if (mounted && saved != null) message('文件已保存');
    } catch (e) {
      if (mounted) message(describe(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void message(String label) =>
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(label)));
  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !busy,
    child: Scaffold(
      appBar: AppBar(title: const Text('旅行文件')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              widget.trip.title,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            const Text('文件包含精确位置和记录时间，请谨慎分享。'),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: busy ? null : () => download(),
              icon: const Icon(Icons.archive_outlined),
              label: const Text('下载原件和全部结果 · ZIP'),
            ),
            if (busy) const LinearProgressIndicator(),
            const Divider(height: 32),
            const Text('处理结果', style: TextStyle(color: accent)),
            for (final item in tripOutputs.entries)
              ListTile(
                title: Text(item.value),
                subtitle: Text(item.key),
                trailing: const Icon(Icons.download_outlined),
                onTap: busy ? null : () => download(item.key),
              ),
            const Divider(height: 32),
            const Text('原始 GPX', style: TextStyle(color: accent)),
            for (final file in widget.trip.originals)
              ListTile(
                title: Text(file['name']),
                trailing: const Icon(Icons.download_outlined),
                onTap: busy ? null : () => download(file['name'], true),
              ),
          ],
        ),
      ),
    ),
  );
}
