import 'dart:async';

import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/journal.dart';
import '../core/location.dart';
import '../main.dart' show accent, ink;
import 'place_search.dart';

typedef LocationChoice = ({EntryLocation? location});

class LocationPicker extends StatefulWidget {
  const LocationPicker({
    super.key,
    required this.api,
    required this.initial,
    required this.canRemove,
  });
  final JournalApi api;
  final LatLng? initial;
  final bool canRemove;
  @override
  State<LocationPicker> createState() => _LocationPickerState();
}

class _LocationPickerState extends State<LocationPicker> {
  final map = MapController();
  EntryLocation? selected;
  Timer? debounce;
  bool locating = false, looking = false;
  int generation = 0;
  @override
  void initState() {
    super.initState();
    if (widget.initial != null) select(widget.initial!);
  }

  @override
  void dispose() {
    debounce?.cancel();
    map.dispose();
    super.dispose();
  }

  void select(LatLng point, {double? accuracy}) {
    final valid = gpsPoint(point.latitude, point.longitude);
    if (valid == null) return;
    final id = ++generation;
    debounce?.cancel();
    final pick = EntryLocation(valid, accuracy: accuracy);
    setState(() {
      selected = pick;
      locating = false;
      looking = true;
    });
    debounce = Timer(const Duration(milliseconds: 350), () async {
      EntryLocation resolved;
      try {
        resolved = await pick.lookup(widget.api);
      } catch (_) {
        // The chosen coordinates remain usable offline. Sync retries the lookup.
        resolved = pick;
      }
      if (!mounted || id != generation) return;
      setState(() {
        selected = resolved;
        looking = false;
      });
    });
  }

  void jump(LatLng point, {double? accuracy}) {
    map.move(point, 16);
    select(point, accuracy: accuracy);
  }

  void message(String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));

  Future<void> ensurePermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw const FormatException('请在系统设置中打开位置服务');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.deniedForever ||
        permission == LocationPermission.denied) {
      throw const FormatException('未获得位置权限，仍可在地图上选点或输入坐标');
    }
  }

  Future<LatLng?> searchOrigin() async {
    try {
      await ensurePermission();
      final recent = await Geolocator.getLastKnownPosition();
      if (recent != null &&
          DateTime.now().difference(recent.timestamp) <
              const Duration(minutes: 5)) {
        return gpsPoint(recent.latitude, recent.longitude);
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.medium,
          timeLimit: Duration(seconds: 3),
        ),
      );
      return gpsPoint(pos.latitude, pos.longitude);
    } catch (_) {
      return null;
    }
  }

  Future<void> findPlace() async {
    final match = await Navigator.push<Json>(
      context,
      MaterialPageRoute(
        builder: (_) => PlaceSearch(
          api: widget.api,
          origin: searchOrigin,
          fallback: selected?.point,
        ),
      ),
    );
    if (!mounted || match == null) return;
    final point = gpsPoint(match['latitude'], match['longitude'])!;
    // Invalidate any reverse lookup for the previous pin before applying the result.
    generation++;
    debounce?.cancel();
    map.move(point, (match['zoom'] as num).toDouble());
    setState(() {
      selected = EntryLocation(point, result: match);
      looking = locating = false;
    });
  }

  Future<void> currentPosition() async {
    if (locating) return;
    final id = generation;
    setState(() => locating = true);
    try {
      await ensurePermission();
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 18),
        ),
      );
      if (!mounted || id != generation) return;
      jump(LatLng(pos.latitude, pos.longitude), accuracy: pos.accuracy);
    } catch (e) {
      if (mounted && id == generation) message(describe(e));
    } finally {
      if (mounted && id == generation) setState(() => locating = false);
    }
  }

  Future<void> input() async {
    final key = GlobalKey<FormState>();
    final p = selected?.point;
    var value = p == null ? '' : '${p.latitude}, ${p.longitude}';
    final point = await showDialog<LatLng>(
      context: context,
      builder: (ctx) {
        void confirm() {
          if (key.currentState!.validate()) Navigator.pop(ctx, parseGps(value));
        }

        return AlertDialog(
          title: const Text('输入 GPS 坐标'),
          content: Form(
            key: key,
            child: TextFormField(
              autofocus: true,
              initialValue: value,
              autocorrect: false,
              onChanged: (s) => value = s,
              onFieldSubmitted: (_) => confirm(),
              decoration: const InputDecoration(
                labelText: '纬度，经度（WGS84）',
                hintText: '31.2304, 121.4737',
                errorMaxLines: 3,
              ),
              validator: (s) => parseGps(s ?? '') == null
                  ? '请依次输入纬度（−90 到 90）和经度（−180 到 180），用逗号分隔'
                  : null,
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('取消'),
            ),
            FilledButton(onPressed: confirm, child: const Text('查看位置')),
          ],
        );
      },
    );
    if (point != null && mounted) jump(point);
  }

  Future<void> remove() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('移除这篇日记的位置？'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('移除'),
          ),
        ],
      ),
    );
    if (yes == true && mounted) {
      Navigator.pop<LocationChoice>(context, (location: null));
    }
  }

  Future<void> copy(EntryLocation pick) async {
    await Clipboard.setData(
      ClipboardData(
        text: {
          if (pick.result != null && pick.name != gpsText(pick.point))
            pick.name,
          ?pick.address,
          '${pick.point.latitude}, ${pick.point.longitude}',
        }.join('\n'),
      ),
    );
    if (mounted) message('已复制地址和坐标');
  }

  static DateTime? lastPrimaryFailure;
  bool tileError = false;
  bool alternate =
      lastPrimaryFailure?.isAfter(
        DateTime.now().subtract(const Duration(minutes: 10)),
      ) ??
      false;
  late TileLayer tiles = buildTiles();

  // Switch the whole layer so adjacent tiles share a style and cache.
  TileLayer buildTiles() {
    final key = UniqueKey();
    return TileLayer(
      key: key,
      urlTemplate: alternate
          ? 'https://tile.openstreetmap.de/{z}/{x}/{y}.png'
          : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maxNativeZoom: alternate ? 18 : 19,
      panBuffer: 0,
      userAgentPackageName: 'org.calendarjournal.app',
      evictErrorTileStrategy: EvictErrorTileStrategy.dispose,
      errorTileCallback: (_, _, _) {
        if (!mounted || tiles.key != key || tileError) return;
        setState(() {
          if (alternate) {
            tileError = true;
          } else {
            lastPrimaryFailure = DateTime.now();
            alternate = true;
            tiles = buildTiles();
          }
        });
      },
    );
  }

  void retryTiles() {
    setState(() {
      lastPrimaryFailure = null;
      alternate = tileError = false;
      tiles = buildTiles();
    });
  }

  @override
  Widget build(BuildContext context) {
    final pick = selected;
    final subtitle = looking
        ? '正在查询地址…'
        : pick?.result == null
        ? '暂时无法查询地址，保存后将自动重试'
        : pick?.result?['placeName'] == null && pick?.address == null
        ? '此处暂无地址，将保存 GPS 坐标'
        : pick!.name;
    return Scaffold(
      appBar: AppBar(
        title: const Text('选择位置'),
        actions: [
          if (widget.canRemove)
            IconButton(
              onPressed: remove,
              tooltip: '移除位置',
              icon: const Icon(Icons.location_off_outlined),
            ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(44),
                  alignment: Alignment.centerLeft,
                ),
                onPressed: findPlace,
                icon: const Icon(Icons.search),
                label: const Text('搜索地点或地址'),
              ),
            ),
            Expanded(
              child: Stack(
                children: [
                  FlutterMap(
                    mapController: map,
                    options: MapOptions(
                      initialCenter: widget.initial ?? const LatLng(35, 105),
                      initialZoom: widget.initial == null ? 3 : 16,
                      minZoom: 2,
                      maxZoom: 19,
                      interactionOptions: const InteractionOptions(
                        flags:
                            InteractiveFlag.drag |
                            InteractiveFlag.pinchMove |
                            InteractiveFlag.pinchZoom |
                            InteractiveFlag.doubleTapZoom,
                      ),
                      onTap: (_, point) {
                        map.move(point, map.camera.zoom);
                        select(point);
                      },
                      onPositionChanged: (camera, gesture) {
                        if (gesture) select(camera.center);
                      },
                    ),
                    children: [
                      if (!tileError)
                        const IgnorePointer(
                          child: Center(
                            child: Padding(
                              padding: EdgeInsets.only(top: 78),
                              child: Text(
                                '正在加载地图…',
                                style: TextStyle(color: ink),
                              ),
                            ),
                          ),
                        ),
                      tiles,
                    ],
                  ),
                  if (tileError)
                    Align(
                      alignment: Alignment.topCenter,
                      child: Padding(
                        padding: const EdgeInsets.all(10),
                        child: FilledButton.tonalIcon(
                          icon: const Icon(Icons.refresh),
                          onPressed: retryTiles,
                          label: const Text('底图加载不完整，点此重试'),
                        ),
                      ),
                    ),
                  if (pick != null)
                    const Center(child: IgnorePointer(child: TransformPin())),
                  Positioned(
                    bottom: 14,
                    right: 14,
                    child: FloatingActionButton.small(
                      heroTag: null,
                      tooltip: '使用当前位置',
                      backgroundColor: Colors.white,
                      foregroundColor: accent,
                      onPressed: locating ? null : currentPosition,
                      child: locating
                          ? const SizedBox.square(
                              dimension: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.my_location),
                    ),
                  ),
                  Positioned(
                    bottom: 0,
                    left: 0,
                    child: ColoredBox(
                      color: Colors.white70,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 5,
                          vertical: 2,
                        ),
                        child: Text(
                          alternate
                              ? '© OpenStreetMap 贡献者 · FOSSGIS CC BY-SA 2.0'
                              : '© OpenStreetMap 贡献者',
                          style: const TextStyle(fontSize: 11, color: ink),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(context).height * 0.41,
              ),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(18, 14, 18, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      pick == null ? '点按地图或拖动地图选点' : subtitle,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: ink,
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (pick?.address != null && pick!.address != subtitle)
                      Text(
                        pick.address!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    Row(
                      children: [
                        Expanded(
                          child: TextButton.icon(
                            onPressed: input,
                            icon: Icon(
                              pick == null
                                  ? Icons.pin_drop_outlined
                                  : Icons.edit_outlined,
                              size: 18,
                            ),
                            style: TextButton.styleFrom(
                              alignment: Alignment.centerLeft,
                              padding: EdgeInsets.zero,
                            ),
                            label: Text(
                              pick == null ? '输入 GPS 坐标' : gpsText(pick.point),
                            ),
                          ),
                        ),
                        if (pick != null)
                          IconButton(
                            tooltip: '复制地址和坐标',
                            onPressed: () => copy(pick),
                            icon: const Icon(Icons.copy_outlined, size: 19),
                          ),
                      ],
                    ),
                    FilledButton(
                      onPressed: pick == null || locating || looking
                          ? null
                          : () => Navigator.pop<LocationChoice>(context, (
                              location: pick,
                            )),
                      child: const Text('使用此位置'),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class TransformPin extends StatelessWidget {
  const TransformPin({super.key});
  @override
  Widget build(BuildContext context) => Transform.translate(
    offset: const Offset(0, -19),
    child: const Icon(
      Icons.location_on,
      size: 46,
      color: accent,
      shadows: [Shadow(color: Colors.white, blurRadius: 6)],
    ),
  );
}
