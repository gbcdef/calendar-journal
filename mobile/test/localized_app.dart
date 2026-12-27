import 'package:calendar_journal/l10n/generated/app_localizations.dart';
import 'package:calendar_journal/l10n/language.dart';
import 'package:material_ui/material_ui.dart';

Widget chineseApp({required Widget home}) => LanguageScope(
  language: JournalLanguage(preference: LanguagePreference.zh),
  child: MaterialApp(
    locale: const Locale('zh', 'CN'),
    supportedLocales: const [Locale('zh', 'CN')],
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    home: home,
  ),
);
