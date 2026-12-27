import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../core/journal.dart';
import '../main.dart' show accent;

class Preview extends StatefulWidget {
  const Preview(this.journal, this.cover, {super.key});
  final Journal journal;
  final String cover;
  @override
  State<Preview> createState() => _PreviewState();
}

class _PreviewState extends State<Preview> {
  Future<File>? file;
  late String kind;

  void load() {
    final asset = decode(widget.cover);
    kind = asset['kind'];
    file =
        kind == 'photos' || (asset['thumb'] != null && asset['local'] == null)
        ? widget.journal.attachment(asset, preview: true)
        : null;
  }

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(Preview old) {
    super.didUpdateWidget(old);
    if (old.cover != widget.cover) load();
  }

  @override
  Widget build(BuildContext context) {
    final placeholder = ColoredBox(
      color: const Color(0xffe5ede7),
      child: Center(
        child: Icon(switch (kind) {
          'audios' => Icons.audiotrack,
          'pdfAttachments' => Icons.picture_as_pdf_outlined,
          'videos' => Icons.play_circle_outline,
          _ => Icons.image_outlined,
        }, color: accent),
      ),
    );
    if (file == null) return placeholder;
    return FutureBuilder<File>(
      future: file,
      builder: (_, snap) =>
          snap.connectionState != ConnectionState.done || !snap.hasData
          ? placeholder
          : Image.file(
              snap.data!,
              cacheWidth: 360,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => placeholder,
            ),
    );
  }
}
