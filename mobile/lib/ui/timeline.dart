import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
import '../core/journal.dart';
import '../main.dart' show accent, ink;
import 'preview.dart';

class Timeline extends StatelessWidget {
  const Timeline({
    super.key,
    required this.j,
    required this.rows,
    required this.open,
    required this.empty,
    required this.more,
    this.calendar,
  });
  final Journal j;
  final List<Json> rows;
  final ValueChanged<String> open;
  final String empty;
  final VoidCallback? more;
  final Widget? calendar;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: j.sync,
      child: ListView.builder(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(
          calendar == null ? 20 : 10,
          4,
          calendar == null ? 20 : 10,
          112,
        ),
        itemCount: rows.length + 2,
        itemBuilder: (ctx, i) {
          if (i == 0) return calendar ?? const SizedBox.shrink();
          if (i > rows.length) {
            if (rows.isEmpty) {
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 36),
                child: Center(
                  child: Text(j.syncing ? context.l10n.loadingEntries : empty),
                ),
              );
            }
            return more == null
                ? const SizedBox.shrink()
                : TextButton(
                    onPressed: more,
                    child: Text(context.l10n.earlierEntries),
                  );
          }
          final row = rows[i - 1], d = DateTime.parse(row['date']);
          final group =
              i == 1 ||
              (rows[i - 2]['date'] as String).substring(0, 7) !=
                  (row['date'] as String).substring(0, 7);
          final body = (row['text'] as String)
              .replaceAll(moment, '')
              .trim()
              .split('\n')
              .where((s) => s.trim().isNotEmpty)
              .toList();
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (group && calendar == null)
                Padding(
                  padding: const EdgeInsets.only(top: 24, bottom: 12),
                  child: Text(
                    context.l10n.monthYear(d),
                    style: const TextStyle(
                      color: accent,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              InkWell(
                onTap: () => open(row['k']),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(
                        width: 46,
                        child: Column(
                          children: [
                            Text(
                              '${d.day}',
                              style: const TextStyle(
                                color: ink,
                                fontSize: 26,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                            Text(
                              context.l10n.shortDay(d),
                              style: Theme.of(ctx).textTheme.labelSmall,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              body.isEmpty
                                  ? (row['files'] > 0
                                        ? context.l10n.attachmentEntry
                                        : context.l10n.draft)
                                  : body.first.replaceFirst(
                                      RegExp(r'^#{1,6} '),
                                      '',
                                    ),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 18,
                                color: ink,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            if (body.length > 1)
                              Text(
                                body.skip(1).join(' '),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            const SizedBox(height: 6),
                            Text(
                              [
                                if (row['star'] == 1) '★',
                                (row['date'] as String).substring(11, 16),
                                if (row['place'] != null) row['place'],
                                if (row['files'] > 0)
                                  context.l10n.attachmentCount(row['files']),
                                if (row['state'] != '')
                                  draftIssue(row['state'], context.l10n),
                              ].join(' · '),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(ctx).textTheme.labelMedium,
                            ),
                          ],
                        ),
                      ),
                      if (row['cover'] != null &&
                          decode(row['cover'])['kind'] == 'photos')
                        Padding(
                          padding: const EdgeInsets.only(left: 8),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: SizedBox.square(
                              dimension: 58,
                              child: Preview(j, row['cover']),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              const Divider(height: 1),
            ],
          );
        },
      ),
    );
  }
}
