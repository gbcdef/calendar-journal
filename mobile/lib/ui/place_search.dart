import 'package:latlong2/latlong.dart';
import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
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

enum _SearchStatus {
  locating,
  nearDevice,
  nearMap,
  matchAddress,
  searching,
  noPlaces,
}

class _PlaceSearchState extends State<PlaceSearch> {
  final input = TextEditingController();
  int generation = 0;
  bool loading = false;
  List<Json> matches = [];
  _SearchStatus? status;
  Object? error;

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
      error = null;
    });
  }

  Future<void> search() async {
    final query = input.text.trim();
    if (loading || query.isEmpty) return;
    FocusScope.of(context).unfocus();
    final id = ++generation;
    setState(() {
      loading = true;
      error = null;
      matches = [];
      status = _SearchStatus.locating;
    });
    try {
      final current = await widget.origin();
      if (!mounted || generation != id) return;
      final near = current ?? widget.fallback;
      final label = current != null
          ? _SearchStatus.nearDevice
          : near != null
          ? _SearchStatus.nearMap
          : _SearchStatus.matchAddress;
      setState(() => status = _SearchStatus.searching);
      final results = maps(
        await widget.api.json('place/search', {
          'query': query,
          if (near != null) 'near': EntryLocation(near).coordinates,
        }),
      );
      if (!mounted || generation != id) return;
      setState(() {
        matches = results;
        status = matches.isEmpty ? _SearchStatus.noPlaces : label;
      });
    } catch (e) {
      if (mounted && generation == id) setState(() => error = e);
    } finally {
      if (mounted && generation == id) setState(() => loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(context.l10n.searchPlaces)),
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
                    hintLocales: [Localizations.localeOf(context)],
                    textInputAction: TextInputAction.search,
                    maxLength: 160,
                    onChanged: (_) => reset(),
                    onSubmitted: (_) => search(),
                    decoration: InputDecoration(
                      hintText: context.l10n.placeSearchHint,
                      counterText: '',
                      prefixIcon: const Icon(Icons.search),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      suffixIcon: input.text.isEmpty
                          ? null
                          : IconButton(
                              tooltip: context.l10n.clear,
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
                  child: Text(context.l10n.search),
                ),
              ],
            ),
          ),
          if (loading) const LinearProgressIndicator(),
          if (status != null || error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
              child: Text(
                error != null
                    ? describe(error!, context.l10n)
                    : switch (status!) {
                        _SearchStatus.locating => context.l10n.locating,
                        _SearchStatus.nearDevice => context.l10n.nearDevice,
                        _SearchStatus.nearMap => context.l10n.nearMap,
                        _SearchStatus.matchAddress => context.l10n.matchAddress,
                        _SearchStatus.searching => context.l10n.searching,
                        _SearchStatus.noPlaces => context.l10n.noPlaces,
                      },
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
          Padding(
            padding: const EdgeInsets.all(10),
            child: Text(
              context.l10n.placeDisclosure,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 12),
            ),
          ),
        ],
      ),
    ),
  );
}
