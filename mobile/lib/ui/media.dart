import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import '../core/api.dart';
import '../core/journal.dart';
import '../main.dart' show accent;
import 'preview.dart';

class MediaPage extends StatelessWidget {
  const MediaPage({
    super.key,
    required this.journal,
    required this.rows,
    required this.open,
    required this.more,
  });
  final Journal journal;
  final List<Json> rows;
  final ValueChanged<String> open;
  final VoidCallback? more;

  @override
  Widget build(BuildContext context) {
    final groups = <String, List<Json>>{};
    for (final row in rows) {
      final month = (row['date'] as String).substring(0, 7);
      (groups[month] ??= []).add(row);
    }
    return RefreshIndicator(
      onRefresh: journal.sync,
      child: CustomScrollView(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          if (rows.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Text(
                  journal.syncing
                      ? context.l10n.loadingMedia
                      : context.l10n.noMedia,
                ),
              ),
            ),
          for (final group in groups.entries) ...[
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 12),
                child: Text(
                  context.l10n.monthYear(DateTime.parse('${group.key}-01')),
                  style: const TextStyle(
                    color: accent,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              sliver: SliverGrid.builder(
                gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
                  maxCrossAxisExtent: 150,
                  crossAxisSpacing: 4,
                  mainAxisSpacing: 4,
                ),
                itemCount: group.value.length,
                itemBuilder: (ctx, i) {
                  final row = group.value[i];
                  final asset = decode(row['cover']);
                  final date = DateTime.parse(row['date']);
                  return Semantics(
                    button: true,
                    label: context.l10n.openDatedEntry(
                      context.l10n.displayDate(date),
                    ),
                    child: GestureDetector(
                      onTap: () => open(row['k']),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(8),
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Preview(journal, row['cover']),
                            const DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.center,
                                  end: Alignment.bottomCenter,
                                  colors: [Colors.transparent, Colors.black54],
                                ),
                              ),
                            ),
                            Positioned(
                              left: 8,
                              bottom: 5,
                              child: Text(
                                context.l10n.monthDay(date),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 12,
                                ),
                              ),
                            ),
                            if (asset['kind'] == 'videos' &&
                                asset['thumb'] != null)
                              const Center(
                                child: Icon(
                                  Icons.play_circle_fill,
                                  color: Colors.white,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
          if (more != null)
            SliverToBoxAdapter(
              child: TextButton(
                onPressed: more,
                child: Text(context.l10n.earlierMedia),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: 104)),
        ],
      ),
    );
  }
}
