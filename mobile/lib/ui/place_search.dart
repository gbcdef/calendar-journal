import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/journal.dart';
import '../core/location.dart';
import '../main.dart' show accent;

class PlaceSearch extends StatefulWidget {
  const PlaceSearch({
    super.key,
    required this.api,
    required this.origin,
    required this.fallback,
  });
  final JournalApi api;
  final Future<LatLng?> Function() origin;
  final LatLng? fallback;
  @override
  State<PlaceSearch> createState() => _PlaceSearchState();
}

class _PlaceSearchState extends State<PlaceSearch> {
  final input = TextEditingController();
  int generation = 0;
  bool loading = false;
  List<Json> matches = [];
  String? status;

  @override
  void dispose() {
    input.dispose();
    super.dispose();
  }

  void reset() {
    generation++;
    setState(() {
      loading = false;
      matches = [];
      status = null;
    });
  }

  Future<void> search() async {
    final query = input.text.trim();
    if (loading || query.isEmpty) return;
    FocusScope.of(context).unfocus();
    final id = ++generation;
    setState(() {
      loading = true;
      matches = [];
      status = '正在获取当前位置…';
    });
    try {
      final current = await widget.origin();
      if (!mounted || generation != id) return;
      final near = current ?? widget.fallback;
      final label = current != null
          ? '优先显示当前位置附近的结果'
          : near != null
          ? '定位不可用，优先显示地图选点附近的结果'
          : '定位不可用，按地址匹配';
      setState(() => status = '正在搜索…');
      final results = maps(
        await widget.api.json('place/search', {
          'query': query,
          if (near != null) 'near': EntryLocation(near).coordinates,
        }),
      );
      if (!mounted || generation != id) return;
      setState(() {
        matches = results;
        status = matches.isEmpty ? '没有找到地点，试试添加城市或街道名' : label;
      });
    } catch (e) {
      if (mounted && generation == id) setState(() => status = describe(e));
    } finally {
      if (mounted && generation == id) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('搜索地点')),
    body: SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    autofocus: true,
                    controller: input,
                    textInputAction: TextInputAction.search,
                    maxLength: 160,
                    onChanged: (_) => reset(),
                    onSubmitted: (_) => search(),
                    decoration: InputDecoration(
                      hintText: '输入地点名称或地址',
                      counterText: '',
                      prefixIcon: const Icon(Icons.search),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      suffixIcon: input.text.isEmpty
                          ? null
                          : IconButton(
                              tooltip: '清空',
                              onPressed: () {
                                input.clear();
                                reset();
                              },
                              icon: const Icon(Icons.close),
                            ),
                    ),
                  ),
                ),
                TextButton(
                  onPressed: loading || input.text.trim().isEmpty
                      ? null
                      : search,
                  child: const Text('搜索'),
                ),
              ],
            ),
          ),
          if (loading) const LinearProgressIndicator(),
          if (status != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
              child: Text(
                status!,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
          Expanded(
            child: ListView.builder(
              itemCount: matches.length,
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              itemBuilder: (context, i) {
                final result = matches[i];
                final point = gpsPoint(
                  result['latitude'],
                  result['longitude'],
                )!;
                final detail =
                    (result['address'] ?? result['region']) as String;
                return ListTile(
                  leading: const Icon(Icons.place_outlined, color: accent),
                  title: Text(
                    result['placeName'],
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  subtitle: Text(detail.isEmpty ? gpsText(point) : detail),
                  onTap: () => Navigator.pop(context, result),
                );
              },
            ),
          ),
          const Padding(
            padding: EdgeInsets.all(10),
            child: Text(
              '搜索时向 Photon 发送关键词和大致区域。\n© OpenStreetMap 贡献者',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12),
            ),
          ),
        ],
      ),
    ),
  );
}
