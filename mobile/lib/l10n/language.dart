import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'package:flutter/services.dart'
    show MethodChannel, MissingPluginException;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'generated/app_localizations.dart';

enum LanguagePreference {
  system,
  zh,
  en;

  static const storageKey = 'display_language';

  static LanguagePreference fromStorage(String? value) =>
      values.asNameMap()[value] ?? system;

  Locale resolve(List<Locale>? systemLocales) {
    final primary = systemLocales?.firstOrNull?.languageCode;
    return this == zh || (this == system && primary == 'zh')
        ? const Locale('zh', 'CN')
        : const Locale('en', 'US');
  }
}

class JournalLanguage extends ChangeNotifier {
  JournalLanguage({
    LanguagePreference preference = LanguagePreference.system,
    FlutterSecureStorage storage = const FlutterSecureStorage(),
  }) : this._(preference, storage);

  JournalLanguage._(this._preference, this._storage);

  static const _androidLanguage = MethodChannel('journal/language');

  // Keep writes ordered if the user switches twice before storage responds.
  Future<void> _write = Future.value();
  final FlutterSecureStorage _storage;
  LanguagePreference _preference;
  LanguagePreference get preference => _preference;
  List<Locale>? _systemLocales;

  static Future<JournalLanguage> restore({
    FlutterSecureStorage storage = const FlutterSecureStorage(),
  }) async {
    String? saved;
    try {
      saved = await storage.read(key: LanguagePreference.storageKey);
    } on Exception catch (error) {
      debugPrint(
        'Could not read the language preference: ${error.runtimeType}',
      );
    }
    return JournalLanguage(
      preference: LanguagePreference.fromStorage(saved),
      storage: storage,
    );
  }

  Future<void> readAndroidSystemLocale() async {
    if (defaultTargetPlatform != TargetPlatform.android) return;
    try {
      _setPrimary(await _androidLanguage.invokeMethod<String>('primary'));
    } on MissingPluginException {
      return;
    }
    _androidLanguage.setMethodCallHandler((call) async {
      if (call.method != 'primaryChanged') throw MissingPluginException();
      _setPrimary(call.arguments as String?);
    });
  }

  void _setPrimary(String? language) {
    final previous = locale;
    _systemLocales = [
      if (language != null && language.isNotEmpty) Locale(language),
    ];
    if (previous != locale) notifyListeners();
  }

  Locale get locale => _preference.resolve(
    _systemLocales ?? WidgetsBinding.instance.platformDispatcher.locales,
  );

  String apiLanguage() => locale.languageCode;

  Future<void> select(LanguagePreference choice) {
    _preference = choice;
    final next = _write.then(
      (_) => _storage.write(
        key: LanguagePreference.storageKey,
        value: choice.name,
      ),
    );
    _write = next.catchError((Object _) {});
    notifyListeners();
    return next;
  }
}

class LanguageScope extends InheritedNotifier<JournalLanguage> {
  const LanguageScope({
    required JournalLanguage language,
    required super.child,
    super.key,
  }) : super(notifier: language);

  static JournalLanguage of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<LanguageScope>()!.notifier!;
}

extension JournalLocalization on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this)!;
}

extension JournalDateFormat on AppLocalizations {
  String year(DateTime date) => DateFormat.y(localeName).format(date);
  String monthYear(DateTime date) => DateFormat.yMMMM(localeName).format(date);
  String monthDay(DateTime date) => DateFormat.MMMMd(localeName).format(date);
  String shortDay(DateTime date) => DateFormat.E(localeName).format(date);
  String weekday(DateTime date) => DateFormat.EEEE(localeName).format(date);
  String displayDate(DateTime date) =>
      DateFormat.yMMMd(localeName).format(date);
  String displayTime(DateTime date) => DateFormat.Hm(localeName).format(date);
  String displayTimestamp(DateTime date) =>
      DateFormat.yMMMd(localeName).add_Hms().format(date);
}
