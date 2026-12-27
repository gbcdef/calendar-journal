import 'dart:convert';
import 'dart:io';

import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/l10n/generated/app_localizations.dart';
import 'package:calendar_journal/l10n/language.dart';
import 'package:calendar_journal/main.dart';
import 'package:calendar_journal/ui/entry.dart';
import 'package:calendar_journal/ui/messages.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart' show Database;

import 'navigation_test.dart' show LibraryFixture;
import 'sync_test.dart' show doc;

class _UnusedDb extends Fake implements Database {}

void main() {
  test('only the primary system locale determines the automatic language', () {
    const zh = Locale('zh', 'CN');
    const en = Locale('en', 'US');
    for (final primary in [
      const Locale('zh'),
      const Locale('zh', 'SG'),
      const Locale('zh', 'TW'),
      const Locale('zh', 'HK'),
      const Locale('zh', 'MO'),
      const Locale.fromSubtags(languageCode: 'zh', scriptCode: 'Hans'),
      const Locale.fromSubtags(languageCode: 'zh', scriptCode: 'Hant'),
    ]) {
      expect(LanguagePreference.system.resolve([primary, en]), zh);
    }
    for (final primary in [
      const Locale('ja', 'JP'),
      const Locale('en', 'GB'),
      const Locale('ar'),
      const Locale('und'),
    ]) {
      expect(LanguagePreference.system.resolve([primary, zh]), en);
    }
    expect(LanguagePreference.system.resolve([]), en);
    expect(LanguagePreference.system.resolve(null), en);
    expect(
      LanguagePreference.fromStorage('invalid'),
      LanguagePreference.system,
    );
  });

  test('both ARBs cover the same messages and ICU arguments', () {
    Map<String, dynamic> read(String locale) =>
        jsonDecode(File('lib/l10n/app_$locale.arb').readAsStringSync());
    final en = read('en');
    final zh = read('zh');
    final keys = en.keys.where((key) => !key.startsWith('@'));
    expect(zh.keys.where((key) => !key.startsWith('@')), unorderedEquals(keys));
    for (final key in keys) {
      expect(en[key], isNotEmpty, reason: key);
      expect(zh[key], isNotEmpty, reason: key);
      final placeholders = en['@$key']?['placeholders'] as Map? ?? {};
      for (final arg in placeholders.keys) {
        final used = RegExp('\\{$arg(?:,|\\})');
        expect(en[key], matches(used), reason: key);
        expect(zh[key], matches(used), reason: key);
      }
    }
  });

  test(
    'requests set current language and errors preserve HTTP status',
    () async {
      var lang = 'en';
      final headers = <String?>[];
      final api = JournalApi(
        'https://journal.example',
        '',
        language: () => lang,
        client: MockClient((request) async {
          headers.add(request.headers['accept-language']);
          return http.Response(
            '{"error":"This entry was changed."}',
            409,
            headers: {'content-language': 'en'},
          );
        }),
      );
      final en = lookupAppLocalizations(const Locale('en'));
      final zh = lookupAppLocalizations(const Locale('zh'));
      addTearDown(api.client.close);
      for (final choice in ['en', 'zh']) {
        lang = choice;
        await expectLater(
          api.json('index'),
          throwsA(
            isA<ApiError>()
                .having((e) => e.status, 'status', 409)
                .having(
                  (e) => describe(e, en),
                  'English detail',
                  'This entry was changed.',
                )
                .having(
                  (e) => describe(e, zh),
                  'Chinese fallback',
                  zh.requestConflict,
                ),
          ),
        );
      }
      expect(headers, ['en', 'zh']);
      expect(draftIssue('网页已更新，请核对两个版本', en), en.updatedElsewhere);
    },
  );

  testWidgets(
    'login language persists and automatic mode tracks system changes',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      final platform = tester.binding.platformDispatcher;
      platform.localesTestValue = [
        const Locale('ja'),
        const Locale('zh', 'TW'),
      ];
      addTearDown(platform.clearLocalesTestValue);
      addTearDown(tester.view.reset);
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(320, 620);

      Future<void> restoreApp() async {
        final language = await JournalLanguage.restore();
        await tester.pumpWidget(JournalApp(language: language));
        await tester.pumpAndSettle();
      }

      await restoreApp();
      expect(find.text('Connect to your journal'), findsOneWidget);
      expect(find.text('连接你的日记本'), findsNothing);
      await tester.tap(find.text('Language'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(CheckedPopupMenuItem<LanguagePreference>, '中文'),
      );
      await tester.pumpAndSettle();
      expect(find.text('连接你的日记本'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await restoreApp();
      expect(find.text('连接你的日记本'), findsOneWidget);
      platform.localesTestValue = [const Locale('en')];
      await tester.pumpAndSettle();
      expect(find.text('连接你的日记本'), findsOneWidget);

      await tester.tap(find.text('语言'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(
          CheckedPopupMenuItem<LanguagePreference>,
          '跟随系统 / System',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Connect to your journal'), findsOneWidget);
      platform.localesTestValue = [const Locale('zh', 'HK')];
      await tester.pumpAndSettle();
      expect(find.text('连接你的日记本'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await restoreApp();
      expect(find.text('连接你的日记本'), findsOneWidget);
      await tester.tap(find.text('语言'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(
          CheckedPopupMenuItem<LanguagePreference>,
          'English',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Connect to your journal'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await restoreApp();
      expect(find.text('Connect to your journal'), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'narrow editor switches language in place with its selection and attachment',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues({});
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(320, 660);
      addTearDown(tester.view.reset);
      final journal = LibraryFixture(
        JournalApi('https://journal.example', ''),
        'tester',
        1,
        Directory.systemTemp,
        _UnusedDb(),
      );
      addTearDown(journal.api.client.close);
      addTearDown(journal.dispose);
      final language = JournalLanguage(preference: LanguagePreference.en);
      addTearDown(language.dispose);
      await tester.pumpWidget(JournalApp(language: language));
      await tester.pumpAndSettle();
      final entry = {
        ...doc(''),
        'media': [
          {
            'identifier': 'sample-pdf',
            'kind': 'pdfAttachments',
            'name': 'fixture.pdf',
          },
        ],
      };
      final navigator = tester.state<NavigatorState>(
        find.byType(Navigator).first,
      );
      navigator.push(
        MaterialPageRoute<void>(
          builder: (_) => EntryPage(
            journal: journal,
            entryKey: 'draft',
            doc: entry,
            create: true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final input = find.byType(TextField);
      expect(find.text('Capture this moment…'), findsOneWidget);
      expect(find.text('December 13'), findsOneWidget);
      final before = tester.widget<TextField>(input);
      expect(before.hintLocales, [const Locale('en', 'US')]);
      await tester.enterText(input, 'Draft 原文');
      before.controller!.selection = const TextSelection(
        baseOffset: 1,
        extentOffset: 5,
      );
      await tester.pumpAndSettle();
      final savedCount = journal.saves.length;
      await tester.tap(find.byTooltip('Language'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.widgetWithText(CheckedPopupMenuItem<LanguagePreference>, '中文'),
      );
      await tester.pumpAndSettle();
      final after = tester.widget<TextField>(input);
      expect(after.hintLocales, [const Locale('zh', 'CN')]);
      expect(after.controller, same(before.controller));
      expect(after.focusNode, same(before.focusNode));
      expect(after.focusNode!.hasFocus, isTrue);
      expect(after.controller!.text, 'Draft 原文');
      expect(
        after.controller!.selection,
        const TextSelection(baseOffset: 1, extentOffset: 5),
      );
      expect(find.text('12月13日'), findsOneWidget);
      expect(find.text('fixture.pdf'), findsOneWidget);
      expect(journal.saves, hasLength(savedCount));
      expect(journal.saves.last['date'], '2026-12-13T01:02:03');
      expect(journal.saves.last['media'], entry['media']);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    },
  );
}
