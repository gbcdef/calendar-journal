import 'dart:typed_data';

import 'package:flutter/foundation.dart' show Factory;
import 'package:flutter/gestures.dart'
    show EagerGestureRecognizer, OneSequenceGestureRecognizer;
import 'package:flutter/services.dart' show StandardMessageCodec;
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
import '../core/trips.dart';
import '../main.dart' show accent, ink;
import 'calendar.dart';
import 'trip_files.dart';

class TripsPage extends StatefulWidget {
  const TripsPage({super.key, required this.api, required this.query});
  final JournalApi api;
  final String query;
  @override
  State<TripsPage> createState() => _TripsPageState();
}

class _TripsPageState extends State<TripsPage> {
  List<Trip>? trips;
  String day = '';
  Object? error;
  int serial = 0;
  @override
  void initState() {
    super.initState();
    refresh();
  }

  Future<void> refresh() async {
    final current = ++serial;
    try {
      final all = await widget.api.trips();
      if (mounted && current == serial) {
        setState(() {
          trips = all;
          error = null;
        });
      }
    } catch (e) {
      if (mounted && current == serial) setState(() => error = e);
    }
  }

  Future<void> filter() async {
    final date = await showDialog<DateTime>(
      context: context,
      builder: (dialog) => DatePickerDialog(
        initialDate: DateTime.tryParse(day) ?? DateTime.now(),
        firstDate: DateTime(1),
        lastDate: DateTime(9999, 12, 31),
        helpText: dialog.l10n.findByTripDate,
      ),
    );
    if (mounted && date != null) setState(() => day = dateKey(date));
  }

  void files(Trip trip) => Navigator.push(
    context,
    MaterialPageRoute(builder: (_) => TripFiles(widget.api, trip)),
  );

  Future<Trip?> edit([Trip? trip]) async {
    final saved = await Navigator.push<SavedTrip>(
      context,
      MaterialPageRoute(builder: (_) => TripEditor(widget.api, trip)),
    );
    if (!mounted || saved == null) return null;
    serial++;
    setState(() {
      trips = [saved.trip, ...?trips?.where((t) => t.id != saved.trip.id)]
        ..sort((a, b) => b.start.compareTo(a.start));
      error = null;
      if (trip == null) day = '';
    });
    if (trip == null) open(saved.trip, existing: saved.existing);
    return saved.trip;
  }

  void open(Trip trip, {bool existing = false}) {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => _MapPage(
          api: widget.api,
          trip: trip,
          existing: existing,
          files: files,
          edit: edit,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final all = trips;
    if (all == null) {
      return error == null
          ? const Center(child: CircularProgressIndicator())
          : _Retry(describe(error!, context.l10n), refresh);
    }
    final shown = all.where((t) => t.matches(widget.query, day)).toList();
    final total = all.fold<num>(0, (n, t) => n + t.distance);
    return RefreshIndicator(
      onRefresh: refresh,
      child: ListView.builder(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 36),
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: shown.length + 1,
        itemBuilder: (context, i) {
          if (i == 0) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context.l10n.tripCount(all.length),
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          Text(
                            context.l10n.distanceTotal(
                              total.toStringAsFixed(2),
                            ),
                            style: const TextStyle(color: accent),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: context.l10n.findByDate,
                      onPressed: filter,
                      icon: const Icon(Icons.date_range_outlined),
                    ),
                    FilledButton.icon(
                      onPressed: () => edit(),
                      icon: const Icon(Icons.add),
                      label: Text(context.l10n.importGpx),
                    ),
                  ],
                ),
                if (day.isNotEmpty)
                  InputChip(
                    label: Text(context.l10n.displayDate(DateTime.parse(day))),
                    onPressed: filter,
                    onDeleted: () => setState(() => day = ''),
                  ),
                if (error != null)
                  _Retry(describe(error!, context.l10n), refresh),
                if (shown.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: 72,
                      horizontal: 24,
                    ),
                    child: Center(
                      child: Text(
                        all.isEmpty
                            ? context.l10n.firstTrip
                            : context.l10n.noTrips,
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
                const SizedBox(height: 16),
              ],
            );
          }
          final trip = shown[i - 1];
          return Card(
            margin: const EdgeInsets.only(bottom: 18),
            clipBehavior: Clip.antiAlias,
            color: Colors.white,
            child: InkWell(
              onTap: () => open(trip),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _TripPreview(
                    key: ValueKey((trip.id, trip.revision)),
                    api: widget.api,
                    trip: trip,
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          trip.start == trip.end
                              ? context.l10n.displayDate(
                                  DateTime.parse(trip.start),
                                )
                              : '${context.l10n.displayDate(DateTime.parse(trip.start))} – ${context.l10n.displayDate(DateTime.parse(trip.end))}',
                          style: const TextStyle(color: accent),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          trip.title,
                          style: const TextStyle(
                            fontSize: 21,
                            fontWeight: FontWeight.bold,
                            color: ink,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 14,
                          runSpacing: 4,
                          children: [
                            Text(
                              '${trip.distance.toStringAsFixed(2)} km',
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            Text(
                              context.l10n.distanceWalking(
                                trip.walking.toStringAsFixed(2),
                              ),
                            ),
                            Text(
                              context.l10n.distanceVehicle(
                                trip.vehicle.toStringAsFixed(2),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${context.l10n.tripOriginals(trip.originals.length)} · ${context.l10n.tripGroups(trip.groups)}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  const Divider(height: 18),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6, 0, 6, 6),
                    child: Row(
                      children: [
                        IconButton(
                          tooltip: context.l10n.tripFiles,
                          icon: const Icon(Icons.folder_open_outlined),
                          onPressed: () => files(trip),
                        ),
                        IconButton(
                          tooltip: context.l10n.editTrip,
                          icon: const Icon(Icons.edit_outlined),
                          onPressed: () => edit(trip),
                        ),
                        const Spacer(),
                        TextButton.icon(
                          onPressed: () => open(trip),
                          icon: const Icon(Icons.map_outlined),
                          label: Text(context.l10n.viewMap),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _Retry extends StatelessWidget {
  const _Retry(this.error, this.retry);
  final String error;
  final VoidCallback retry;
  @override
  Widget build(BuildContext context) => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(error, textAlign: TextAlign.center),
          TextButton.icon(
            onPressed: retry,
            icon: const Icon(Icons.refresh),
            label: Text(context.l10n.retry),
          ),
        ],
      ),
    ),
  );
}

class _TripPreview extends StatefulWidget {
  const _TripPreview({super.key, required this.api, required this.trip});
  final JournalApi api;
  final Trip trip;
  @override
  State<_TripPreview> createState() => _TripPreviewState();
}

class _TripPreviewState extends State<_TripPreview> {
  late final image = widget.api.tripView(widget.trip, map: false);
  @override
  Widget build(BuildContext context) => AspectRatio(
    aspectRatio: 400 / 220,
    child: ColoredBox(
      color: const Color(0xffe6f0ec),
      child: FutureBuilder<Uint8List>(
        future: image,
        builder: (_, snap) => snap.hasData
            ? SvgPicture.memory(
                snap.data!,
                fit: BoxFit.cover,
                semanticsLabel: context.l10n.trackThumbnail,
                errorBuilder: (_, _, _) => const Icon(Icons.route_outlined),
              )
            : const Icon(Icons.route_outlined, color: accent, size: 40),
      ),
    ),
  );
}

class _MapPage extends StatefulWidget {
  const _MapPage({
    required this.api,
    required this.trip,
    required this.existing,
    required this.edit,
    required this.files,
  });
  final JournalApi api;
  final Trip trip;
  final bool existing;
  final ValueChanged<Trip> files;
  final Future<Trip?> Function(Trip) edit;
  @override
  State<_MapPage> createState() => _MapPageState();
}

class _MapPageState extends State<_MapPage> {
  late Trip trip = widget.trip;
  late bool duplicate = widget.existing;
  late Future<Uint8List> tracks = widget.api.tripView(trip, map: true);
  void reload(Trip value) => setState(() {
    trip = value;
    duplicate = false;
    tracks = widget.api.tripView(value, map: true);
  });
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(trip.title, overflow: TextOverflow.ellipsis),
      actions: [
        IconButton(
          tooltip: context.l10n.editTrip,
          onPressed: () async {
            final updated = await widget.edit(trip);
            if (mounted && updated != null) reload(updated);
          },
          icon: const Icon(Icons.edit_outlined),
        ),
        IconButton(
          tooltip: context.l10n.tripFiles,
          onPressed: () => widget.files(trip),
          icon: const Icon(Icons.folder_open_outlined),
        ),
      ],
    ),
    body: SafeArea(
      child: Column(
        children: [
          if (duplicate)
            ListTile(
              title: Text(context.l10n.tripAlreadyImported),
              trailing: IconButton(
                tooltip: context.l10n.dismissNotice,
                onPressed: () => setState(() => duplicate = false),
                icon: const Icon(Icons.close),
              ),
            ),
          Expanded(
            child: FutureBuilder<Uint8List>(
              future: tracks,
              builder: (_, snap) {
                if (snap.connectionState != ConnectionState.done) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (snap.hasError) {
                  return _Retry(
                    describe(snap.error!, context.l10n),
                    () => reload(trip),
                  );
                }
                return AndroidView(
                  key: ValueKey((
                    trip.id,
                    trip.revision,
                    context.l10n.localeName,
                  )),
                  viewType: 'journal/trip-map',
                  gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
                    Factory<EagerGestureRecognizer>(EagerGestureRecognizer.new),
                  },
                  creationParams: {
                    'tracks': snap.data!,
                    'lang': context.l10n.localeName,
                  },
                  creationParamsCodec: const StandardMessageCodec(),
                );
              },
            ),
          ),
        ],
      ),
    ),
  );
}
