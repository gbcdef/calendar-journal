import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';

class LanguageSelector extends StatelessWidget {
  const LanguageSelector({this.label = false, super.key});

  final bool label;

  @override
  Widget build(BuildContext context) {
    final language = LanguageScope.of(context);
    final l10n = context.l10n;
    final labels = {
      LanguagePreference.system: l10n.systemLanguage,
      LanguagePreference.zh: l10n.chinese,
      LanguagePreference.en: l10n.english,
    };
    return PopupMenuButton<LanguagePreference>(
      tooltip: l10n.language,
      initialValue: language.preference,
      onSelected: (choice) async {
        try {
          await language.select(choice);
        } catch (_) {
          if (context.mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text(context.l10n.languageSaveFailed)),
            );
          }
        }
      },
      itemBuilder: (_) => [
        for (final choice in LanguagePreference.values)
          CheckedPopupMenuItem(
            value: choice,
            checked: language.preference == choice,
            child: Text(labels[choice]!),
          ),
      ],
      icon: label ? null : const Icon(Icons.language),
      child: label
          ? ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.language),
              title: Text(l10n.language),
              subtitle: Text(labels[language.preference]!),
            )
          : null,
    );
  }
}
