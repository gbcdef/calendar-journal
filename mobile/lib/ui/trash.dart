import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/journal.dart';
import 'entry.dart';

class TrashPage extends StatefulWidget {
  const TrashPage({super.key, required this.journal});
  final Journal journal;
  @override
  State<TrashPage> createState() => _TrashPageState();
}

class _TrashPageState extends State<TrashPage> {
  List<Json> rows = [];
  String? error;
  bool loading = true, acting = false, opening = false;
  int generation = 0;
  @override
  void initState() {
    super.initState();
    widget.journal.addListener(reload);
    reload();
  }

  @override
  void dispose() {
    widget.journal.removeListener(reload);
    super.dispose();
  }

  void reload() {
    if (!acting) load();
  }

  Future<void> load() async {
    final n = ++generation;
    var local = <Json>[];
    try {
      local = await widget.journal.localTrash();
      if (!mounted || n != generation) return;
      if (loading) setState(() => rows = local);
      final all = await widget.journal.trashItems();
      if (mounted && n == generation) {
        setState(() {
          rows = all;
          error = null;
        });
      }
    } catch (e) {
      if (mounted && n == generation) {
        setState(() {
          rows = local;
          error = describe(e);
        });
      }
    } finally {
      if (mounted && n == generation) setState(() => loading = false);
    }
  }

  Future<void> open(Json item) async {
    if (acting || opening) return;
    setState(() => opening = true);
    try {
      final doc = await widget.journal.readTrash(item);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => EntryPage.trash(journal: widget.journal, doc: doc),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(describe(e))));
      }
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  Future<void> change(Json item, bool restore) async {
    if (acting || opening) return;
    if (!restore &&
        await showDialog<bool>(
              context: context,
              builder: (ctx) => AlertDialog(
                title: const Text('永久删除这篇日记？'),
                content: const Text('删除后无法恢复。'),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: const Text('取消'),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: const Text('永久删除'),
                  ),
                ],
              ),
            ) !=
            true) {
      return;
    }
    if (!mounted || acting || opening) return;
    setState(() => acting = true);
    try {
      await widget.journal.changeTrash(item, restore);
      await load();
    } catch (e) {
      if (mounted) setState(() => error = describe(e));
    } finally {
      if (mounted) setState(() => acting = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('垃圾箱'),
      actions: [
        IconButton(
          tooltip: '刷新',
          onPressed: acting || opening ? null : load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      bottom: opening
          ? const PreferredSize(
              preferredSize: Size.fromHeight(2),
              child: LinearProgressIndicator(minHeight: 2),
            )
          : null,
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('日记移入垃圾箱后保留 30 天。'),
          if (error != null) Text(error!),
          if (rows.isEmpty)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(loading ? '正在读取…' : '垃圾箱为空'),
            ),
          for (final item in rows)
            ListTile(
              onTap: acting || opening ? null : () => open(item),
              contentPadding: EdgeInsets.zero,
              title: Text(
                (item['text'] as String? ?? '').trim().isEmpty
                    ? '空白日记'
                    : item['text'],
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                "${(item['date'] as String).substring(0, 10)} · ${item['pending'] == true ? '等待同步' : '${DateTime.fromMillisecondsSinceEpoch(item['deletedAt']).add(trashDuration).toLocal().toString().substring(0, 10)} 到期'}",
              ),
              trailing: Wrap(
                children: [
                  IconButton(
                    tooltip: '恢复',
                    onPressed: acting || opening || item['pending'] == true
                        ? null
                        : () => change(item, true),
                    icon: const Icon(Icons.restore),
                  ),
                  IconButton(
                    tooltip: '永久删除',
                    onPressed: acting || opening || item['pending'] == true
                        ? null
                        : () => change(item, false),
                    icon: const Icon(Icons.delete_forever_outlined),
                  ),
                ],
              ),
            ),
        ],
      ),
    ),
  );
}
