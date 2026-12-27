import 'dart:async';
import 'dart:convert';

import 'package:image_picker_android/image_picker_android.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import 'core/api.dart';
import 'core/journal.dart';
import 'ui/library.dart';

const ink = Color(0xff203a36),
    accent = Color(0xff29685e),
    paper = Color(0xfffbfaf6);
const defaultOrigin = String.fromEnvironment('JOURNAL_DEFAULT_ORIGIN');
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final picker = ImagePickerPlatform.instance;
  if (picker is ImagePickerAndroid) picker.useAndroidPhotoPicker = true;
  runApp(const JournalApp());
}

class JournalApp extends StatelessWidget {
  const JournalApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: '日迹',
    debugShowCheckedModeBanner: false,
    locale: const Locale('zh', 'CN'),
    supportedLocales: const [Locale('zh', 'CN')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(seedColor: accent, surface: paper),
      scaffoldBackgroundColor: paper,
      appBarTheme: const AppBarTheme(
        backgroundColor: paper,
        foregroundColor: ink,
      ),
      inputDecorationTheme: const InputDecorationTheme(
        border: OutlineInputBorder(),
      ),
    ),
    home: const SessionGate(),
  );
}

class SessionGate extends StatefulWidget {
  const SessionGate({super.key});
  @override
  State<SessionGate> createState() => _SessionGateState();
}

class _SessionGateState extends State<SessionGate> with WidgetsBindingObserver {
  final secure = const FlutterSecureStorage();
  final server = TextEditingController(text: defaultOrigin),
      name = TextEditingController(),
      password = TextEditingController();
  Journal? journal;
  bool loading = true, busy = false, hidden = true;
  String error = '';
  Timer? timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    restore();
    timer = Timer.periodic(const Duration(seconds: 45), (_) {
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        unawaited(journal?.sync());
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(journal?.sync());
  }

  Future<void> restore() async {
    try {
      final raw = await secure.read(key: 'session');
      if (raw != null) {
        final s = jsonDecode(raw);
        server.text = s['origin'];
        name.text = s['name'];
        await open(s);
      }
    } catch (e) {
      error = describe(e);
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> open(Json s) async {
    journal = await Journal.open(
      JournalApi(s['origin'], s['cookie']),
      s['name'],
      s['id'],
      await getApplicationSupportDirectory(),
    );
    if (mounted) setState(() {});
    unawaited(journal!.sync());
  }

  Future<void> login() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    JournalApi? api;
    try {
      api = JournalApi(serverOrigin(server.text), '');
      await api.json('login', {
        'name': name.text.trim(),
        'password': password.text,
      });
      final index = await api.json('index') as Json;
      if (index['mobileSync'] != 1) {
        throw const FormatException('请先更新日迹服务器以支持移动同步');
      }
      final s = {
        'origin': api.origin,
        'cookie': api.cookie,
        'name': index['user']['name'],
        'id': index['user']['id'],
      };
      await secure.write(key: 'session', value: jsonEncode(s));
      password.clear();
      await open(s);
    } catch (e) {
      error = describe(e);
    } finally {
      api?.client.close();
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> disconnect() async {
    final previous = journal!;
    // Hide cached pages before switching profiles. Retain the private drafts for the next login.
    setState(() {
      journal = null;
      loading = true;
    });
    await secure.delete(key: 'session');
    try {
      await previous.api.json('logout', {}).timeout(const Duration(seconds: 3));
    } catch (_) {}
    await previous.shutdown();
    if (mounted) setState(() => loading = false);
  }

  @override
  void dispose() {
    timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    server.dispose();
    name.dispose();
    password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (journal != null) {
      return Library(journal: journal!, disconnect: disconnect);
    }
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(28),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(
                      Icons.auto_stories_rounded,
                      color: accent,
                      size: 45,
                    ),
                    const SizedBox(height: 24),
                    const Text(
                      '日迹',
                      style: TextStyle(
                        fontSize: 44,
                        color: ink,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 3,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text('连接你的日记本'),
                    const SizedBox(height: 32),
                    TextField(
                      controller: server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      decoration: const InputDecoration(
                        labelText: '服务器地址',
                        prefixIcon: Icon(Icons.dns_outlined),
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: name,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(labelText: '用户名'),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: password,
                      obscureText: hidden,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => login(),
                      decoration: InputDecoration(
                        labelText: '密码',
                        suffixIcon: IconButton(
                          tooltip: '显示或隐藏密码',
                          icon: Icon(
                            hidden
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                          onPressed: () => setState(() => hidden = !hidden),
                        ),
                      ),
                    ),
                    if (error.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          error,
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.error,
                          ),
                        ),
                      ),
                    const SizedBox(height: 24),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: busy ? null : login,
                        child: Text(busy ? '正在连接…' : '登录'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
