import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import '../core/api.dart';
import '../core/journal.dart';
import '../main.dart' show ink, accent, paper;

enum ViewMode { timeline, calendar, media, trips }

class JournalMenu extends StatelessWidget {
  const JournalMenu({
    super.key,
    required this.journal,
    required this.view,
    required this.book,
    required this.starred,
    required this.counts,
    required this.select,
    required this.filter,
    required this.settings,
    required this.trash,
    required this.createBook,
  });
  final Journal journal;
  final ViewMode view;
  final int? book;
  final bool starred;
  final List<Json> counts;
  final ValueChanged<ViewMode> select;
  final void Function(int?, bool) filter;
  final VoidCallback settings, createBook, trash;

  @override
  Widget build(BuildContext context) {
    final total = counts.fold<int>(0, (n, c) => n + (c['total'] as int));
    final stars = counts.fold<int>(0, (n, c) => n + (c['stars'] as int));
    final books = {for (final c in counts) c['book']: c['total']};
    void close(VoidCallback action) {
      Scaffold.of(context).closeDrawer();
      action();
    }

    Widget item(
      IconData icon,
      String label,
      bool active,
      VoidCallback onTap, {
      int? count,
      Color? color,
    }) => ListTile(
      leading: Icon(icon, color: color),
      title: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
      selected: active,
      selectedTileColor: const Color(0xffdfede5),
      selectedColor: accent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      trailing: count == null ? null : Text('$count'),
      onTap: () => close(onTap),
    );
    return Drawer(
      backgroundColor: paper,
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Column(
            children: [
              Expanded(
                child: ListView(
                  padding: EdgeInsets.zero,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 24, 14, 22),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.auto_stories_rounded,
                            color: accent,
                            size: 30,
                          ),
                          const SizedBox(width: 14),
                          Flexible(
                            child: Text(
                              context.l10n.appTitle,
                              style: const TextStyle(
                                fontSize: 24,
                                fontWeight: FontWeight.bold,
                                letterSpacing: 1,
                                color: ink,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    item(
                      Icons.dashboard_outlined,
                      context.l10n.allEntries,
                      view == ViewMode.timeline && !starred && book == null,
                      () => filter(null, false),
                      count: total,
                    ),
                    item(
                      Icons.calendar_month_outlined,
                      context.l10n.calendar,
                      view == ViewMode.calendar,
                      () => select(ViewMode.calendar),
                    ),
                    item(
                      Icons.photo_library_outlined,
                      context.l10n.mediaLibrary,
                      view == ViewMode.media,
                      () => select(ViewMode.media),
                    ),
                    item(
                      Icons.route_outlined,
                      context.l10n.travel,
                      view == ViewMode.trips,
                      () => select(ViewMode.trips),
                    ),
                    item(
                      Icons.star_outline_rounded,
                      context.l10n.starredEntries,
                      view == ViewMode.timeline && starred,
                      () => filter(null, true),
                      count: stars,
                      color: const Color(0xffba841d),
                    ),
                    const Divider(height: 32),
                    Padding(
                      padding: const EdgeInsets.only(left: 16),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              context.l10n.journals,
                              style: const TextStyle(
                                color: accent,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: context.l10n.newJournal,
                            onPressed: () => close(createBook),
                            icon: const Icon(Icons.add),
                          ),
                        ],
                      ),
                    ),
                    for (final b in journal.books)
                      item(
                        Icons.book_rounded,
                        b['name'],
                        view == ViewMode.timeline && book == b['id'],
                        () => filter(b['id'], false),
                        color: Color(
                          int.tryParse(
                                (b['color'] as String? ?? '').replaceFirst(
                                  '#',
                                  'ff',
                                ),
                                radix: 16,
                              ) ??
                              accent.toARGB32(),
                        ),
                        count: books[b['id']] ?? 0,
                      ),
                  ],
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.settings_outlined),
                title: Text(context.l10n.settings),
                subtitle: Text(
                  journal.account,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => close(settings),
              ),
              const Divider(height: 1),
              item(Icons.delete_outline, context.l10n.trash, false, trash),
            ],
          ),
        ),
      ),
    );
  }
}
