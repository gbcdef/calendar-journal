import 'dart:io';

import 'package:calendar_journal/core/api.dart';
import 'package:calendar_journal/core/journal.dart';
import 'package:calendar_journal/ui/calendar.dart';
import 'package:calendar_journal/ui/entry.dart';
import 'package:calendar_journal/ui/library.dart';
import 'package:calendar_journal/ui/media.dart';
import 'package:calendar_journal/ui/settings.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:material_ui/material_ui.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart' show Database;

import 'sync_test.dart' show Service, doc;

class _UnusedDb extends Fake implements Database {}

class LibraryFixture extends Journal {
  LibraryFixture(
    super.api,
    super.account,
    super.accountId,
    super.directory,
    super.db,
  );
  @override
  Future<List<Json>> timeline(
    String query,
    int? book,
    int limit, {
    String day = '',
    bool starred = false,
  }) async => [];
  @override
  Future<List<Json>> counts() async => [];
  @override
  Future<List<Json>> media(
    String query,
    int? book,
    bool starred,
    int limit,
  ) async => [];
  @override
  Future<List<Json>> monthDays(
    String query,
    int? book,
    bool starred,
    String month,
  ) async => [];
  @override
  Future<void> sync() async {}
  final bin = <Json>[];
  @override
  Future<List<Json>> localTrash() async => bin;
  @override
  Future<List<Json>> trashItems() async => bin;
  @override
  Future<Json> readTrash(Json item) async => {...item, 'text': item['body']};
  final deleted = <String>[];
  @override
  Future<void> removeEntry(String key, Json doc) async => deleted.add(key);

  final saves = <Json>[];
  @override
  Future<void> save(String key, Json doc) async => saves.add(doc);

  @override
  Future<String?> issue(String key) async => null;
}

class _Files extends FilePickerPlatform {
  final calls = <FileType>[];
  @override
  Future<List<PlatformFile>> pickFiles({
    String? dialogTitle,
    String? initialDirectory,
    FileType type = FileType.any,
    List<String>? allowedExtensions,
    Function(FilePickerStatus)? onFileLoading,
    int compressionQuality = 0,
    AndroidOptions androidOptions = const AndroidOptions(),
    DarwinOptions darwinOptions = const DarwinOptions(),
    WindowsOptions windowsOptions = const WindowsOptions(),
    LinuxOptions linuxOptions = const LinuxOptions(),
    WebOptions webOptions = const WebOptions(),
  }) async {
    calls.add(type);
    return [];
  }
}

class _Gallery extends ImagePickerPlatform {
  final calls = <MultiImagePickerOptions>[];

  @override
  Future<List<XFile>> getMultiImageWithOptions({
    MultiImagePickerOptions options = const MultiImagePickerOptions(),
  }) async {
    calls.add(options);
    return [];
  }
}

void main() {
  testWidgets(
    'short Android drawer pins trash and opens a scrollable read-only diary',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(340, 480);
      tester.view.padding = const FakeViewPadding(top: 24, bottom: 30);
      addTearDown(tester.view.reset);
      final links = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('plugins.flutter.io/url_launcher'),
        (call) async {
          expect(call.method, 'launch');
          links.add(call.arguments['url'] as String);
          return true;
        },
      );
      final j =
          LibraryFixture(
              Service(),
              'reader',
              1,
              Directory.systemTemp,
              _UnusedDb(),
            )
            ..bin.add({
              ...doc('已删除日记'),
              'body':
                  '# 完整的已删除日记\n\n[正文链接](https://example.invalid/)\n\n${'长文段落\n\n' * 30}结尾',
              'k': 'deleted',
              'deletedAt': DateTime.now().millisecondsSinceEpoch,
            })
            ..books = [
              for (var i = 1; i <= 30; i++) {'id': i, 'name': '合成日记本 $i'},
            ];
      await tester.pumpWidget(
        MaterialApp(
          home: Library(journal: j, disconnect: () async {}),
        ),
      );
      await tester.tap(find.byTooltip('打开菜单'));
      await tester.pumpAndSettle();
      final footer = find.text('垃圾箱');
      expect(footer, findsOneWidget);
      final bounds = tester.getRect(footer);
      expect(bounds.bottom, lessThan(450));
      final menuList = find.descendant(
        of: find.byType(Drawer),
        matching: find.byType(ListView),
      );
      await tester.drag(menuList, const Offset(0, -350));
      await tester.pumpAndSettle();
      final menuScroll = find.descendant(
        of: menuList,
        matching: find.byType(Scrollable),
      );
      expect(
        tester.state<ScrollableState>(menuScroll).position.pixels,
        greaterThan(0),
      );
      expect(tester.getRect(footer), bounds);
      await tester.tap(footer);
      await tester.pumpAndSettle();
      expect(find.text('已删除日记'), findsOneWidget);
      await tester.tap(find.text('已删除日记'));
      await tester.pumpAndSettle();
      expect(find.byType(EntryPage), findsOneWidget);
      final reading = find.byType(MarkdownBody);
      expect(tester.widget<MarkdownBody>(reading).data, contains('结尾'));
      tester.widget<MarkdownBody>(reading).onTapLink!(
        '正文链接',
        'https://example.invalid/',
        '',
      );
      tester.widget<MarkdownBody>(reading).onTapLink!(
        '不支持的链接',
        'intent://edit',
        '',
      );
      await tester.pumpAndSettle();
      expect(links, ['https://example.invalid/']);
      await tester.tap(find.text('12月13日'));
      await tester.pumpAndSettle();
      expect(find.byType(DatePickerDialog), findsNothing);
      expect(find.byType(TextField), findsNothing);
      expect(find.byTooltip('编辑日记'), findsNothing);
      expect(find.byTooltip('添加星标'), findsNothing);
      expect(find.byTooltip('删除日记'), findsNothing);
      await tester.drag(find.byType(ListView), const Offset(0, -360));
      await tester.pumpAndSettle();
      expect(
        Scrollable.of(tester.element(reading)).position.pixels,
        greaterThan(0),
      );
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('已删除日记'), findsOneWidget);
      expect(j.saves, isEmpty);
      expect(j.editing, isEmpty);
    },
  );

  testWidgets(
    'photo button opens the gallery and cancellation keeps the draft intact',
    (tester) async {
      var allowLocation = false;
      int requests = 0;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('journal/photo'),
        (call) async {
          expect(call.method, 'requestMediaLocation');
          requests++;
          return allowLocation;
        },
      );
      final previousFiles = FilePickerPlatform.instance;
      addTearDown(() => FilePickerPlatform.instance = previousFiles);
      final files = _Files();
      FilePickerPlatform.instance = files;
      final previous = ImagePickerPlatform.instance;
      addTearDown(() => ImagePickerPlatform.instance = previous);
      final gallery = _Gallery();
      ImagePickerPlatform.instance = gallery;
      final j = LibraryFixture(
        Service(),
        'reader',
        1,
        Directory.systemTemp,
        _UnusedDb(),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: EntryPage(
            journal: j,
            entryKey: 'gallery',
            doc: doc('已有正文'),
            create: true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byTooltip('添加文件'), findsOneWidget);
      await tester.tap(find.byTooltip('从相册添加照片'));
      await tester.pumpAndSettle();
      expect(gallery.calls.single.limit, 60);
      expect(gallery.calls.single.imageOptions.imageQuality, isNull);
      expect(files.calls, isEmpty);
      allowLocation = true;
      await tester.tap(find.byTooltip('从相册添加照片'));
      await tester.pumpAndSettle();
      expect(files.calls, [FileType.image]);
      await tester.tap(find.byTooltip('添加文件'));
      await tester.pumpAndSettle();
      expect(files.calls, [FileType.image, FileType.custom]);
      expect(requests, 2);
      expect(j.saves, isEmpty);
      expect(find.text('已有正文'), findsOneWidget);
    },
  );

  testWidgets('cancel or confirm deletion of a blank entry', (tester) async {
    final j = LibraryFixture(
      Service(),
      'reader',
      1,
      Directory.systemTemp,
      _UnusedDb(),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (ctx) => TextButton(
            onPressed: () => Navigator.push(
              ctx,
              MaterialPageRoute(
                builder: (_) => EntryPage(
                  journal: j,
                  entryKey: 'blank',
                  doc: doc(''),
                  create: true,
                ),
              ),
            ),
            child: const Text('写日记'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('写日记'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('删除日记'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(j.deleted, isEmpty);
    await tester.tap(find.text('预览'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('删除日记'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('删除'));
    await tester.pumpAndSettle();
    expect(j.deleted, ['blank']);
    expect(find.byType(EntryPage), findsNothing);
  });

  testWidgets(
    'edit date from reading view, cancel time atomically and edit time alone',
    (tester) async {
      tester.view.physicalSize = const Size(360, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final j = LibraryFixture(
        Service(),
        'reader',
        1,
        Directory.systemTemp,
        _UnusedDb(),
      );
      final entry = {
        ...doc('正文'),
        'id': 1,
        'rev': 1,
        'place': '上海',
        'coordinates': {'latitude': 31.23, 'longitude': 121.47},
      };
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('zh', 'CN'),
          supportedLocales: const [Locale('zh', 'CN')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: EntryPage(
            journal: j,
            entryKey: 'r1',
            doc: entry,
            create: false,
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(String label) async {
        await tester.tap(find.text(label).last);
        await tester.pumpAndSettle();
      }

      await tap('12月13日');
      await tap('12');
      await tap('下一步');
      await tap('取消');
      expect(j.saves, isEmpty);
      expect(entry['date'], '2026-12-13T01:02:03');
      await tap('12月13日');
      await tap('12');
      await tap('下一步');
      await tester.enterText(find.byType(TextField).first, '19');
      await tester.enterText(find.byType(TextField).last, '47');
      await tap('确定');
      expect(j.saves.single['date'], '2026-12-12T19:47:03');
      expect(j.saves.single['place'], '上海');
      expect(j.saves.single, isNot(contains('location')));
      await tester.tap(find.textContaining('19:47'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '55');
      await tap('确定');
      expect(j.saves.last['date'], '2026-12-12T19:55:03');
      expect(j.saves.last['zone'], 'Asia/Shanghai');
      expect(j.saves.last['text'], '正文');
    },
  );

  test(
    'month, books and media count local replacements exactly once',
    () async {
      final root = await Directory.systemTemp.createTemp('navigation-test');
      addTearDown(() => root.delete(recursive: true));
      final api = Service();
      api.entries[1] = {...doc('原记录'), 'id': 1, 'rev': 1, 'star': true};
      final j = await Journal.open(api, 'reader', 1, root);
      await j.sync();
      await j.save('r1', {
        ...api.entries[1]!,
        'date': '2024-02-29T15:21:22',
        'text': '新记录',
        'media': [
          {'kind': 'audios', 'local': 'voice'},
          {'kind': 'photos', 'src': 'photo'},
        ],
      });
      await j.save('new', {
        ...doc('第二篇'),
        'book': 2,
        'date': '2024-02-29T01:00:00',
      });
      expect(await j.monthDays('', null, false, '2026-12'), isEmpty);
      final day = (await j.monthDays('', null, false, '2024-02')).single;
      expect(day['total'], 2);
      expect(decode(day['cover'])['src'], 'photo');
      expect((await j.monthDays('散步', 1, true, '2024-02')).single['total'], 1);
      expect((await j.counts()).map((row) => row['total']), [1, 1]);
      expect(
        (await j.timeline('', null, 80, starred: true)).single['text'],
        '新记录',
      );
      expect(await j.media('', 2, false, 80), isEmpty);
      expect(
        (await j.media(
          '新记录',
          1,
          true,
          80,
        )).map((row) => decode(row['cover'])['kind']),
        ['audios', 'photos'],
      );
      await j.setSundayFirst(true);
      await j.shutdown();
      final reopened = await Journal.open(api, 'reader', 1, root);
      expect(reopened.sundayFirst, isTrue);
      await reopened.shutdown();
    },
  );

  testWidgets(
    'menu, calendar date and book, settings return, media and search back',
    (tester) async {
      tester.view.physicalSize = const Size(360, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final j =
          LibraryFixture(
              Service(),
              'reader',
              1,
              Directory.systemTemp,
              _UnusedDb(),
            )
            ..books = [
              {'name': '旅行', 'id': 2},
              {'name': '日常', 'id': 1},
            ];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('flutter_timezone'),
        (_) async => 'Asia/Shanghai',
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Library(journal: j, disconnect: () async {}),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> tap(Finder target) async {
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      Future<void> menu(String label) async {
        await tap(find.byTooltip('打开菜单'));
        await tap(find.text(label).last);
      }

      Future<void> back() async {
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
      }

      await menu('日常');
      await menu('日历');
      expect(find.byType(MonthCalendar), findsOneWidget);
      await tap(find.byTooltip('打开菜单'));
      await back();
      expect(find.text('设置'), findsNothing);
      expect(find.byType(MonthCalendar), findsOneWidget);
      final before = tester
          .widget<MonthCalendar>(find.byType(MonthCalendar))
          .date;
      await tester.drag(find.text('14'), const Offset(-125, 0));
      await tester.pumpAndSettle();
      expect(
        tester.widget<MonthCalendar>(find.byType(MonthCalendar)).date.month,
        before.month % 12 + 1,
      );
      await tap(find.byTooltip('上个月'));
      await tap(find.text('8'));
      final date = tester
          .widget<MonthCalendar>(find.byType(MonthCalendar))
          .date;
      expect(date.day, 8);
      await tap(find.byIcon(Icons.add));
      final entry = tester.widget<EntryPage>(find.byType(EntryPage));
      expect(entry.doc['book'], 1);
      expect(entry.doc['date'], startsWith(dateKey(date)));
      await back();
      await menu('设置');
      expect(find.byType(SettingsPage), findsOneWidget);
      await tap(find.text('退出登录'));
      await tap(find.text('取消'));
      await back();
      expect(
        tester.widget<MonthCalendar>(find.byType(MonthCalendar)).date,
        date,
      );
      await menu('媒体库');
      expect(find.byType(MediaPage), findsOneWidget);
      await tap(find.byTooltip('搜索'));
      await tester.enterText(find.byType(TextField), '海边');
      await back();
      expect(find.byType(MediaPage), findsOneWidget);
      await back();
      expect(find.text('日常'), findsOneWidget);
      await menu('旅行足迹');
      expect(find.text('导入 GPX'), findsOneWidget);
      expect(find.text('写日记'), findsNothing);
      await tap(find.text('导入 GPX'));
      expect(find.text('选择 GPX 文件'), findsOneWidget);
      await back();
      await back();
      expect(find.text('日常'), findsOneWidget);
      await menu('星标日记');
      expect(find.text('还没有星标日记'), findsOneWidget);
      await back();
      expect(find.text('全部日记'), findsOneWidget);
    },
  );
}
