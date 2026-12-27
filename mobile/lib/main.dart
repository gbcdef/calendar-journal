import 'dart:async';
import 'dart:convert';

import 'package:image_picker_android/image_picker_android.dart';
import 'package:image_picker_platform_interface/image_picker_platform_interface.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import 'core/api.dart';
import 'core/journal.dart';
import 'core/problem.dart';
import 'l10n/generated/app_localizations.dart';
import 'l10n/language.dart';
import 'ui/language_selector.dart';
import 'ui/library.dart';
import 'ui/messages.dart';

const ink = Color(0xff203a36),
    accent = Color(0xff29685e),
    paper = Color(0xfffbfaf6);
const defaultOrigin = String.fromEnvironment('JOURNAL_DEFAULT_ORIGIN');
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final picker = ImagePickerPlatform.instance;
  if (picker is ImagePickerAndroid) picker.useAndroidPhotoPicker = true;
  final language = await JournalLanguage.restore();
  await language.readAndroidSystemLocale();
  runApp(JournalApp(language: language));
}

class JournalApp extends StatefulWidget {
  const JournalApp({required this.language, super.key});
  final JournalLanguage language;

  @override
  State<JournalApp> createState() => _JournalAppState();
}

class _JournalAppState extends State<JournalApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeLocales(List<Locale>? locales) {
    if (widget.language.preference == LanguagePreference.system) {
      setState(() {});
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.language,
    builder: (_, _) => LanguageScope(
      language: widget.language,
      child: MaterialApp(
        onGenerateTitle: (context) => context.l10n.appTitle,
        debugShowCheckedModeBanner: false,
        locale: widget.language.locale,
        supportedLocales: const [Locale('en', 'US'), Locale('zh', 'CN')],
        localizationsDelegates: AppLocalizations.localizationsDelegates,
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
        home: SessionGate(language: widget.language),
      ),
    ),
  );
}

class SessionGate extends StatefulWidget {
  const SessionGate({required this.language, super.key});
  final JournalLanguage language;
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
  Object? error;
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
      error = e;
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> open(Json s) async {
    journal = await Journal.open(
      JournalApi(
        s['origin'],
        s['cookie'],
        language: widget.language.apiLanguage,
      ),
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
      error = null;
    });
    JournalApi? api;
    try {
      api = JournalApi(
        serverOrigin(server.text),
        '',
        language: widget.language.apiLanguage,
      );
      await api.json('login', {
        'name': name.text.trim(),
        'password': password.text,
      });
      final index = await api.json('index') as Json;
      if (index['mobileSync'] != 1) {
        throw const JournalProblem(JournalMessage.serverUpgradeRequired);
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
      error = e;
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
                    Text(
                      context.l10n.appTitle,
                      style: const TextStyle(
                        fontSize: 44,
                        color: ink,
                        fontWeight: FontWeight.w600,
                        letterSpacing: 3,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(context.l10n.connectJournal),
                    const SizedBox(height: 8),
                    const LanguageSelector(label: true),
                    const SizedBox(height: 32),
                    TextField(
                      controller: server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      decoration: InputDecoration(
                        labelText: context.l10n.serverAddress,
                        prefixIcon: const Icon(Icons.dns_outlined),
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: name,
                      autofillHints: const [AutofillHints.username],
                      decoration: InputDecoration(
                        labelText: context.l10n.username,
                      ),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: password,
                      obscureText: hidden,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => login(),
                      decoration: InputDecoration(
                        labelText: context.l10n.password,
                        suffixIcon: IconButton(
                          tooltip: context.l10n.showHidePassword,
                          icon: Icon(
                            hidden
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                          onPressed: () => setState(() => hidden = !hidden),
                        ),
                      ),
                    ),
                    if (error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          describe(error!, context.l10n),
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
                        child: Text(
                          busy ? context.l10n.connecting : context.l10n.signIn,
                        ),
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
