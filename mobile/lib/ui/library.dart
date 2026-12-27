import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_timezone/flutter_timezone.dart';

import '../core/problem.dart';
import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
import '../core/journal.dart';
import '../main.dart' show ink, accent;
import 'calendar.dart';
import 'entry.dart';
import 'media.dart';
import 'menu.dart';
import 'settings.dart';
import 'timeline.dart';
import 'trash.dart';
import 'trips.dart';

class Library extends StatefulWidget {
  final Journal journal;
  final Future<void> Function() disconnect;
  const Library({super.key, required this.journal, required this.disconnect});
  @override
  State<Library> createState() => _LibraryState();
}

class _LibraryState extends State<Library> {
  Journal get j => widget.journal;
  final search = TextEditingController();
  int? book;
  bool starred = false, searching = false, opening = false, drawerOpen = false;
  ViewMode view = ViewMode.timeline;
  DateTime date = DateTime.now();
  int limit = 80, serial = 0;
  List<Json> rows = [], days = [], counts = [];
  Object? error;
  bool get trips => view == ViewMode.trips;
  bool get calendar => view == ViewMode.calendar;
  String get day => calendar ? dateKey(date) : '';
  String get scope => starred
      ? context.l10n.starredEntries
      : j.books.where((b) => b['id'] == book).firstOrNull?['name'] ??
            context.l10n.allEntries;

  @override
  void initState() {
    super.initState();
    j.addListener(refresh);
    refresh();
  }

  Future<void> refresh({bool recount = true}) async {
    if (opening) return;
    final n = ++serial;
    if (book != null && !j.books.any((b) => b['id'] == book)) book = null;
    final query = search.text.trim();
    try {
      final result = await Future.wait([
        if (!trips)
          view == ViewMode.media
              ? j.media(query, book, starred, limit + 1)
              : j.timeline(query, book, limit + 1, day: day, starred: starred),
        if (calendar) j.monthDays(query, book, starred, day.substring(0, 7)),
        if (recount) j.counts(),
      ]);
      if (!mounted || n != serial) return;
      setState(() {
        rows = trips ? [] : result.first;
        days = calendar ? result[1] : [];
        if (recount) counts = result.last;
        error = null;
      });
    } catch (e) {
      if (mounted && n == serial) setState(() => error = e);
    }
  }

  void update(VoidCallback action) {
    setState(() {
      action();
      limit = 80;
      rows = [];
    });
    refresh(recount: false);
  }

  void filter(int? id, bool stars, {bool timeline = true}) => update(() {
    book = id;
    starred = stars;
    if (timeline) view = ViewMode.timeline;
    searching = false;
    search.clear();
  });

  void select(ViewMode next) => update(() {
    if (next == ViewMode.trips || trips) search.clear();
    view = next;
    searching = search.text.isNotEmpty;
    FocusScope.of(context).unfocus();
  });

  void closeSearch() => update(() {
    searching = false;
    search.clear();
  });

  Future<void> settings() async {
    final logout = await Navigator.push<bool>(
      context,
      MaterialPageRoute(builder: (_) => SettingsPage(j)),
    );
    if (mounted && logout == true) await widget.disconnect();
  }

  Future<int?> newBook() async {
    String value = j.books.isEmpty ? context.l10n.myJournal : '';
    final requested = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(ctx.l10n.newJournal),
        content: TextFormField(
          initialValue: value,
          autofocus: true,
          onChanged: (s) => value = s,
          maxLength: 180,
          decoration: InputDecoration(labelText: ctx.l10n.name),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(ctx.l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, value.trim()),
            child: Text(ctx.l10n.create),
          ),
        ],
      ),
    );
    if (requested == null || requested.isEmpty) return null;
    try {
      return await j.createBook(requested);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(describe(e, context.l10n))));
      }
      return null;
    }
  }

  @override
  void dispose() {
    j.removeListener(refresh);
    search.dispose();
    super.dispose();
  }

  Future<void> open([String? key]) async {
    if (key != null && key == j.writing) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(context.l10n.confirmingSave)));
      return;
    }
    if (opening) return;
    opening = true;
    final k = key ?? uuid.v4();
    j.editing.add(k);
    try {
      final Json? doc;
      if (key == null) {
        final target = j.books.isEmpty
            ? await newBook()
            : book ?? j.books.first['id'];
        if (target == null || !mounted) return;
        final zone = (await FlutterTimezone.getLocalTimezone()).identifier;
        final now = DateTime.now().toIso8601String().substring(0, 19);
        doc = {
          'book': target,
          'date': calendar ? day + now.substring(10) : now,
          'zone': zone,
          'text': '',
          'tags': [],
          'media': [],
        };
      } else {
        doc = await j.entry(k);
      }
      if (doc == null || !mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => EntryPage(
            journal: j,
            entryKey: k,
            doc: doc!,
            create: key == null,
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(describe(e, context.l10n))));
      }
    } finally {
      opening = false;
      j.editing.remove(k);
      if (!j.closed) {
        if (mounted && j.syncing) unawaited(refresh());
        unawaited(j.sync());
      }
    }
  }

  Widget scopePicker() => PopupMenuButton<int>(
    tooltip: context.l10n.chooseJournal,
    initialValue: starred ? -1 : book ?? 0,
    itemBuilder: (_) => [
      PopupMenuItem(value: 0, child: Text(context.l10n.allEntries)),
      PopupMenuItem(value: -1, child: Text(context.l10n.starredEntries)),
      for (final b in j.books)
        PopupMenuItem(value: b['id'] as int, child: Text(b['name'])),
    ],
    onSelected: (id) => filter(id > 0 ? id : null, id == -1, timeline: false),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: Text(
            scope,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 13, color: accent),
          ),
        ),
        const Icon(Icons.arrow_drop_down, size: 18, color: accent),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final root = view == ViewMode.timeline && book == null && !starred;
    final list = rows.take(limit).toList();
    final more = rows.length <= limit
        ? null
        : () {
            limit += 80;
            refresh(recount: false);
          };
    final title = switch (view) {
      ViewMode.timeline => scope,
      ViewMode.calendar => context.l10n.calendar,
      ViewMode.media => context.l10n.mediaLibrary,
      ViewMode.trips => context.l10n.travel,
    };
    final key = searching
        ? ValueKey(search.text)
        : PageStorageKey((view, book, starred, day));
    final notice =
        !j.syncing &&
        (j.syncError != null ||
            (j.status != null && j.status != JournalMessage.synced));
    return PopScope(
      canPop: drawerOpen || (root && !searching),
      onPopInvokedWithResult: (popped, _) {
        if (popped) return;
        if (searching) {
          closeSearch();
        } else if (view != ViewMode.timeline) {
          select(ViewMode.timeline);
        } else {
          filter(null, false);
        }
      },
      child: Scaffold(
        onDrawerChanged: (open) => setState(() => drawerOpen = open),
        drawer: JournalMenu(
          trash: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => TrashPage(journal: j)),
          ),
          journal: j,
          view: view,
          book: book,
          starred: starred,
          counts: counts,
          filter: filter,
          select: select,
          settings: settings,
          createBook: () async {
            final id = await newBook();
            if (mounted && id != null) filter(id, false);
          },
        ),
        appBar: AppBar(
          leading: searching
              ? BackButton(onPressed: closeSearch)
              : Builder(
                  builder: (ctx) => IconButton(
                    tooltip: context.l10n.openMenu,
                    icon: const Icon(Icons.menu),
                    onPressed: () => Scaffold.of(ctx).openDrawer(),
                  ),
                ),
          toolbarHeight: view == ViewMode.timeline ? null : 64,
          titleSpacing: 0,
          centerTitle: false,
          title: searching
              ? TextField(
                  controller: search,
                  hintLocales: [Localizations.localeOf(context)],
                  autofocus: true,
                  onChanged: (_) => trips ? setState(() {}) : update(() {}),
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(
                    hintText: trips
                        ? context.l10n.searchTrips
                        : context.l10n.searchEntries,
                    border: InputBorder.none,
                  ),
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 21,
                        color: ink,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    if (calendar || view == ViewMode.media) scopePicker(),
                  ],
                ),
          actions: searching
              ? [
                  IconButton(
                    tooltip: context.l10n.clearSearch,
                    icon: const Icon(Icons.close),
                    onPressed: () => update(search.clear),
                  ),
                ]
              : [
                  IconButton(
                    tooltip: context.l10n.search,
                    icon: const Icon(Icons.search),
                    onPressed: () => setState(() => searching = true),
                  ),
                  IconButton(
                    tooltip: context.l10n.accountSettings,
                    icon: const Icon(Icons.account_circle_outlined),
                    onPressed: settings,
                  ),
                  const SizedBox(width: 4),
                ],
          bottom: PreferredSize(
            preferredSize: const Size.fromHeight(2),
            child: j.syncing
                ? const LinearProgressIndicator(minHeight: 2)
                : const Divider(height: 1),
          ),
        ),
        floatingActionButton: searching || trips
            ? null
            : FloatingActionButton.extended(
                backgroundColor: accent,
                foregroundColor: Colors.white,
                onPressed: () => open(),
                icon: const Icon(Icons.add),
                label: Text(
                  calendar && day != dateKey(DateTime.now())
                      ? context.l10n.writeForDate(context.l10n.monthDay(date))
                      : context.l10n.writeEntry,
                ),
              ),
        body: SafeArea(
          child: Column(
            children: [
              if (notice)
                TextButton.icon(
                  onPressed: j.expired ? settings : j.sync,
                  icon: const Icon(Icons.cloud_off_outlined),
                  label: Text(
                    syncStatus(j, context.l10n),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              Expanded(
                child: trips
                    ? TripsPage(api: j.api, query: search.text)
                    : error != null
                    ? Center(
                        child: TextButton(
                          onPressed: refresh,
                          child: Text(
                            context.l10n.retryError(
                              describe(error!, context.l10n),
                            ),
                          ),
                        ),
                      )
                    : view == ViewMode.media
                    ? MediaPage(
                        key: key,
                        journal: j,
                        rows: list,
                        open: open,
                        more: more,
                      )
                    : Timeline(
                        key: key,
                        j: j,
                        rows: list,
                        open: open,
                        more: more,
                        empty: search.text.isNotEmpty
                            ? context.l10n.noMatchingEntries
                            : calendar
                            ? context.l10n.noEntriesOnDay
                            : starred
                            ? context.l10n.noStarredEntries
                            : context.l10n.noEntries,
                        calendar: calendar
                            ? MonthCalendar(
                                journal: j,
                                date: date,
                                days: days,
                                choose: (value) => update(() => date = value),
                              )
                            : null,
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
