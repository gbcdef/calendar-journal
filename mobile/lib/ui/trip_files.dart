import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../core/problem.dart';
import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
import '../core/trips.dart';
import '../main.dart' show accent;

class TripEditor extends StatefulWidget {
  const TripEditor(this.api, this.trip, {super.key});
  final JournalApi api;
  final Trip? trip;
  @override
  State<TripEditor> createState() => _TripEditorState();
}

class _TripEditorState extends State<TripEditor> {
  late final title = TextEditingController(text: widget.trip?.title);
  final added = <PlatformFile>[];
  final removed = <String>{};
  bool busy = false;
  Object? error;

  @override
  void dispose() {
    title.dispose();
    super.dispose();
  }

  Future<void> pick() async {
    try {
      // Android providers disagree on the GPX MIME type. Validate extensions here.
      final files = await FilePicker.pickFiles();
      if (!mounted || files.isEmpty) return;
      if (files.any(
        (f) => f.path == null || !f.name.toLowerCase().endsWith('.gpx'),
      )) {
        throw const JournalProblem(JournalMessage.chooseReadableGpx);
      }
      setState(() {
        error = null;
        added.addAll(files);
      });
    } catch (e) {
      if (mounted) setState(() => error = e);
    }
  }

  Future<void> save() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.api.saveTrip(
        trip: widget.trip,
        title: title.text,
        removed: removed,
        added: [for (final f in added) (name: f.name, path: f.path!)],
      );
      if (mounted) Navigator.pop(context, result);
    } catch (e) {
      if (mounted) {
        setState(() {
          busy = false;
          error = e;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final originals = widget.trip?.originals ?? <Json>[];
    final kept = originals.where((f) => !removed.contains(f['name']));
    final names = [
      for (final f in kept) f['name'] as String,
      for (final f in added) f.name,
    ];
    final bytes =
        kept.fold<int>(0, (n, f) => n + (f['bytes'] as int)) +
        added.fold<int>(0, (n, f) => n + (f.lengthSync() ?? 0));
    final problem = names.isEmpty
        ? context.l10n.keepGpx
        : names.length > 100 || bytes > 32 * 1024 * 1024
        ? context.l10n.gpxLimit
        : names.map((s) => s.toUpperCase()).toSet().length != names.length
        ? context.l10n.duplicateFiles
        : widget.trip != null && title.text.trim().isEmpty
        ? context.l10n.enterTripName
        : null;
    return PopScope(
      canPop: !busy,
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            widget.trip == null
                ? context.l10n.importTrip
                : context.l10n.editTrip,
          ),
        ),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              TextField(
                controller: title,
                hintLocales: [Localizations.localeOf(context)],
                enabled: !busy,
                maxLength: 60,
                onChanged: (_) => setState(() => error = null),
                decoration: InputDecoration(
                  labelText: context.l10n.tripName,
                  hintText: context.l10n.tripNameHint,
                ),
              ),
              OutlinedButton.icon(
                onPressed: busy ? null : pick,
                icon: const Icon(Icons.upload_file),
                label: Text(context.l10n.chooseGpx),
              ),
              for (final f in originals)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    f['name'],
                    style: TextStyle(
                      decoration: removed.contains(f['name'])
                          ? TextDecoration.lineThrough
                          : null,
                    ),
                  ),
                  trailing: TextButton(
                    onPressed: busy
                        ? null
                        : () => setState(() {
                            error = null;
                            if (!removed.remove(f['name'])) {
                              removed.add(f['name']);
                            }
                          }),
                    child: Text(
                      removed.contains(f['name'])
                          ? context.l10n.undoRemove
                          : context.l10n.remove,
                    ),
                  ),
                ),
              for (final f in added)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(f.name),
                  trailing: IconButton(
                    tooltip: context.l10n.cancelAdd,
                    icon: const Icon(Icons.close),
                    onPressed: busy
                        ? null
                        : () => setState(() {
                            added.remove(f);
                            error = null;
                          }),
                  ),
                ),
              const SizedBox(height: 16),
              Text(context.l10n.gpxLimitsDescription),
              const SizedBox(height: 16),
              if (error != null || problem != null)
                Text(
                  error == null ? problem! : describe(error!, context.l10n),
                  style: TextStyle(
                    color: error == null
                        ? accent
                        : Theme.of(context).colorScheme.error,
                  ),
                ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: busy || problem != null ? null : save,
                child: Text(
                  busy
                      ? context.l10n.processingTracks
                      : widget.trip == null
                      ? context.l10n.importAndViewMap
                      : context.l10n.saveChanges,
                ),
              ),
              Text(context.l10n.mapDisclosure, style: TextStyle(fontSize: 12)),
            ],
          ),
        ),
      ),
    );
  }
}

class TripFiles extends StatefulWidget {
  const TripFiles(this.api, this.trip, {super.key});
  final JournalApi api;
  final Trip trip;
  @override
  State<TripFiles> createState() => _TripFilesState();
}

class _TripFilesState extends State<TripFiles> {
  bool busy = false;
  Future<void> download([String? name, bool original = false]) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final fileName = name ?? '${widget.trip.start}_${widget.trip.title}.zip';
      final saved = await FilePicker.saveFileFromStream(
        fileName: fileName.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_'),
        mimeType: name == null ? 'application/zip' : 'application/octet-stream',
        data: widget.api.tripFile(widget.trip, name: name, original: original),
      );
      if (mounted && saved != null) message(context.l10n.fileSaved);
    } catch (e) {
      if (mounted) message(describe(e, context.l10n));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void message(String label) =>
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(label)));
  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !busy,
    child: Scaffold(
      appBar: AppBar(title: Text(context.l10n.tripFiles)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              widget.trip.title,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Text(context.l10n.sharingLocationWarning),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: busy ? null : () => download(),
              icon: const Icon(Icons.archive_outlined),
              label: Text(context.l10n.downloadTripZip),
            ),
            if (busy) const LinearProgressIndicator(),
            const Divider(height: 32),
            Text(context.l10n.processedFiles, style: TextStyle(color: accent)),
            for (final item in {
              'merged.gpx': context.l10n.mergedTrack,
              'walking.gpx': context.l10n.walkingTrack,
              'vehicle.gpx': context.l10n.vehicleTrack,
              'index.html': context.l10n.standaloneMap,
              'segments.csv': context.l10n.tripDetails,
              'routes.kml': context.l10n.coloredRoutes,
            }.entries)
              ListTile(
                title: Text(item.value),
                subtitle: Text(item.key),
                trailing: const Icon(Icons.download_outlined),
                onTap: busy ? null : () => download(item.key),
              ),
            const Divider(height: 32),
            Text(context.l10n.originalGpx, style: TextStyle(color: accent)),
            for (final file in widget.trip.originals)
              ListTile(
                title: Text(file['name']),
                trailing: const Icon(Icons.download_outlined),
                onTap: busy ? null : () => download(file['name'], true),
              ),
          ],
        ),
      ),
    ),
  );
}
