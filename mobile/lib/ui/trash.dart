import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import 'messages.dart';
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
  Object? error;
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
          error = e;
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
            .showSnackBar(SnackBar(content: Text(describe(e, context.l10n))));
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
                title: Text(ctx.l10n.permanentDeletePrompt),
                content: Text(ctx.l10n.permanentDeleteWarning),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(ctx, false),
                    child: Text(ctx.l10n.cancel),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: Text(ctx.l10n.permanentDelete),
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
      if (mounted) setState(() => error = e);
    } finally {
      if (mounted) setState(() => acting = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(context.l10n.trash),
      actions: [
        IconButton(
          tooltip: context.l10n.refresh,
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
          Text(context.l10n.trashRetention),
          if (error != null) Text(describe(error!, context.l10n)),
          if (rows.isEmpty)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                loading ? context.l10n.loading : context.l10n.trashEmpty,
              ),
            ),
          for (final item in rows)
            ListTile(
              onTap: acting || opening ? null : () => open(item),
              contentPadding: EdgeInsets.zero,
              title: Text(
                (item['text'] as String? ?? '').trim().isEmpty
                    ? context.l10n.blankEntry
                    : item['text'],
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                [
                  context.l10n.displayDate(DateTime.parse(item['date'])),
                  item['pending'] == true
                      ? context.l10n.waitingToSync
                      : context.l10n.expiryDate(
                          context.l10n.displayDate(
                            DateTime.fromMillisecondsSinceEpoch(
                              item['deletedAt'],
                            ).add(trashDuration).toLocal(),
                          ),
                        ),
                ].join(' · '),
              ),
              trailing: Wrap(
                children: [
                  IconButton(
                    tooltip: context.l10n.restore,
                    onPressed: acting || opening || item['pending'] == true
                        ? null
                        : () => change(item, true),
                    icon: const Icon(Icons.restore),
                  ),
                  IconButton(
                    tooltip: context.l10n.permanentDelete,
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
