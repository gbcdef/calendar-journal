import 'dart:typed_data';

import 'package:flutter/foundation.dart' show Factory;
import 'package:flutter/gestures.dart'
    show EagerGestureRecognizer, OneSequenceGestureRecognizer;
import 'package:flutter/services.dart' show StandardMessageCodec;
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/journal.dart';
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
  String? error;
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
      if (mounted && current == serial) setState(() => error = describe(e));
    }
  }

  Future<void> filter() async {
    final date = await showDatePicker(
      context: context,
      initialDate: DateTime.tryParse(day) ?? DateTime.now(),
      firstDate: DateTime(1),
      lastDate: DateTime(9999, 12, 31),
      helpText: '按旅行日期查找',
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
          : _Retry(error!, refresh);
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
                            '${all.length} 趟旅行',
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          Text(
                            '累计 ${total.toStringAsFixed(2)} km',
                            style: const TextStyle(color: accent),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: '按日期查找',
                      onPressed: filter,
                      icon: const Icon(Icons.date_range_outlined),
                    ),
                    FilledButton.icon(
                      onPressed: () => edit(),
                      icon: const Icon(Icons.add),
                      label: const Text('导入 GPX'),
                    ),
                  ],
                ),
                if (day.isNotEmpty)
                  InputChip(
                    label: Text(day),
                    onPressed: filter,
                    onDeleted: () => setState(() => day = ''),
                  ),
                if (error != null) _Retry(error!, refresh),
                if (shown.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: 72,
                      horizontal: 24,
                    ),
                    child: Center(
                      child: Text(
                        all.isEmpty
                            ? '导入第一趟旅行\n选择同一趟旅行的 GPX 文件，自动合并轨迹并区分步行和坐车。'
                            : '没有匹配的旅行，请调整名称或日期。',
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
                              ? trip.start
                              : '${trip.start} — ${trip.end}',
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
                            Text('步行 ${trip.walking.toStringAsFixed(2)} km'),
                            Text('坐车 ${trip.vehicle.toStringAsFixed(2)} km'),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text(
                          '${trip.originals.length} 份原件 · ${trip.groups} 组行程',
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
                          tooltip: '旅行文件',
                          icon: const Icon(Icons.folder_open_outlined),
                          onPressed: () => files(trip),
                        ),
                        IconButton(
                          tooltip: '编辑旅行',
                          icon: const Icon(Icons.edit_outlined),
                          onPressed: () => edit(trip),
                        ),
                        const Spacer(),
                        TextButton.icon(
                          onPressed: () => open(trip),
                          icon: const Icon(Icons.map_outlined),
                          label: const Text('查看地图'),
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
            label: const Text('重试'),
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
                semanticsLabel: '轨迹缩略图',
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
          tooltip: '编辑旅行',
          onPressed: () async {
            final updated = await widget.edit(trip);
            if (mounted && updated != null) reload(updated);
          },
          icon: const Icon(Icons.edit_outlined),
        ),
        IconButton(
          tooltip: '旅行文件',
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
              title: const Text('这批文件已导入，已打开原旅行。'),
              trailing: IconButton(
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
                  return _Retry(describe(snap.error!), () => reload(trip));
                }
                return AndroidView(
                  key: ValueKey(trip.revision),
                  viewType: 'journal/trip-map',
                  gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
                    Factory<EagerGestureRecognizer>(EagerGestureRecognizer.new),
                  },
                  creationParams: snap.data!,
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
