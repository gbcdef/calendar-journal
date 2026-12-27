import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:open_filex/open_filex.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/problem.dart';
import '../l10n/language.dart';
import 'messages.dart';
import '../core/api.dart';
import '../core/journal.dart';

/// Keep the original marker spelling and paragraph boundaries when opening an imported entry.
class Paragraph {
  Paragraph(String text) : controller = TextEditingController(text: text);
  final TextEditingController controller;
  final focus = FocusNode();
  void dispose() {
    controller.dispose();
    focus.dispose();
  }
}

class InlineAsset {
  InlineAsset(this.media, this.marker);
  final Json media;
  final String marker;
}

List<Object> splitBody(Json doc) {
  final text = doc['text'] as String;
  final byId = {for (final m in maps(doc['media'])) m['identifier']: m};
  final blocks = <Object>[];
  int start = 0;
  for (final match in moment.allMatches(text)) {
    final asset = byId[match[1]];
    if (asset == null) continue;
    blocks.add(Paragraph(text.substring(start, match.start)));
    blocks.add(InlineAsset(asset, match[0]!));
    start = match.end;
  }
  blocks.add(Paragraph(text.substring(start)));
  return blocks;
}

String joinBody(List<Object> blocks) => blocks
    .map((b) => b is Paragraph ? b.controller.text : (b as InlineAsset).marker)
    .join();
String marker(Json media) {
  final part = {
    'photos': '//',
    'videos': '/video/',
    'audios': '/audio/',
    'pdfAttachments': '/pdf/',
  }[media['kind']];
  return '![](dayone-moment:$part${media['identifier']})';
}

class ReadingText extends StatelessWidget {
  final String text;
  final String origin;
  const ReadingText(this.text, {super.key, required this.origin});

  Future<void> openLink(BuildContext context, String? href) async {
    final uri = href == null ? null : Uri.tryParse(href);
    if (uri == null || (!uri.hasScheme && uri.path.isEmpty)) return;
    final target = Uri.parse(origin).resolveUri(uri);
    if (!const {'https', 'http', 'mailto', 'tel'}.contains(target.scheme)) {
      return;
    }
    try {
      if (await launchUrl(target, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // A missing URL handler is reported the same way as a declined launch.
    }
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(context.l10n.linkFailed)));
    }
  }

  @override
  Widget build(BuildContext context) => MarkdownBody(
    data: text,
    selectable: true,
    onTapLink: (_, href, _) => openLink(context, href),
    imageBuilder: (uri, title, alt) => Text(
      alt?.isNotEmpty == true
          ? context.l10n.externalImageWithAlt(alt!)
          : context.l10n.externalImage,
    ),
    styleSheet: MarkdownStyleSheet(
      p: const TextStyle(fontSize: 18, height: 1.75, color: Color(0xff25332d)),
      blockSpacing: 16,
    ),
  );
}

class Attachment extends StatefulWidget {
  final Journal journal;
  final Json media;
  final VoidCallback? remove;
  const Attachment(this.journal, this.media, {this.remove, super.key});
  @override
  State<Attachment> createState() => _AttachmentState();
}

class _AttachmentState extends State<Attachment> {
  late Future<File>? thumb;
  bool get visual =>
      widget.media['kind'] == 'photos' || widget.media['thumb'] != null;
  void load() {
    thumb = visual
        ? widget.journal.attachment(widget.media, preview: true)
        : null;
  }

  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void didUpdateWidget(Attachment old) {
    super.didUpdateWidget(old);
    if (old.media != widget.media) load();
  }

  Future<void> view() async {
    try {
      final file = await widget.journal.attachment(widget.media);
      if (!mounted) return;
      if (widget.media['kind'] == 'photos') {
        await showDialog(
          context: context,
          builder: (ctx) => Dialog.fullscreen(
            backgroundColor: Colors.black,
            child: Stack(
              children: [
                Center(
                  child: InteractiveViewer(
                    maxScale: 6,
                    child: Image.file(file),
                  ),
                ),
                SafeArea(
                  child: BackButton(
                    color: Colors.white,
                    onPressed: () => Navigator.pop(ctx),
                  ),
                ),
              ],
            ),
          ),
        );
      } else {
        final result = await OpenFilex.open(file.path);
        if (result.type != ResultType.done) {
          throw const JournalProblem(JournalMessage.mediaOpenFailed);
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(describe(e, context.l10n))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final name =
        widget.media['name'] ??
        {
          'photos': context.l10n.photos,
          'videos': context.l10n.videos,
          'audios': context.l10n.audio,
          'pdfAttachments': context.l10n.pdfFiles,
        }[widget.media['kind']] ??
        context.l10n.attachment;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(14),
        child: Material(
          color: const Color(0xffe9ede8),
          child: Column(
            children: [
              if (visual)
                InkWell(
                  onTap: view,
                  child: FutureBuilder<File>(
                    future: thumb,
                    builder: (ctx, snap) {
                      if (snap.hasData) {
                        return Image.file(
                          snap.data!,
                          fit: BoxFit.cover,
                          width: double.infinity,
                          height: 200,
                          cacheWidth: 900,
                          errorBuilder: (_, _, _) => SizedBox(
                            height: 80,
                            child: Center(
                              child: Text(context.l10n.openOriginal),
                            ),
                          ),
                        );
                      }
                      return SizedBox(
                        height: 84,
                        child: Center(
                          child: Text(
                            snap.hasError
                                ? context.l10n.previewUnavailable
                                : context.l10n.loadingPhoto,
                          ),
                        ),
                      );
                    },
                  ),
                ),
              if (!visual || widget.remove != null)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.attachment),
                  title: Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  onTap: view,
                  trailing: widget.remove == null
                      ? null
                      : IconButton(
                          tooltip: context.l10n.removeAttachment,
                          onPressed: widget.remove,
                          icon: const Icon(Icons.close),
                        ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
