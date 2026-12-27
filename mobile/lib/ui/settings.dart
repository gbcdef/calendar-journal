import 'package:material_ui/material_ui.dart';

import '../core/problem.dart';
import '../l10n/language.dart';
import 'language_selector.dart';
import 'messages.dart';
import '../core/journal.dart';
import '../main.dart' show accent;

class SettingsPage extends StatelessWidget {
  const SettingsPage(this.journal, {super.key});
  final Journal journal;

  Future<void> confirmLogout(BuildContext context) async {
    final logout = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(dialog.l10n.signOutPrompt),
        content: Text(dialog.l10n.signOutDrafts),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: Text(dialog.l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(dialog.l10n.signOut),
          ),
        ],
      ),
    );
    if (logout == true && context.mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(context.l10n.settings)),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: journal,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          children: [
            ListTile(
              leading: const CircleAvatar(child: Icon(Icons.person_outline)),
              title: Text(
                journal.account,
                style: Theme.of(context).textTheme.titleLarge,
              ),
              subtitle: SelectableText(journal.api.origin),
            ),
            const Divider(height: 36),
            const LanguageSelector(label: true),
            const Divider(height: 36),
            _Section(context.l10n.sync),
            ListTile(
              leading: Icon(
                journal.syncing
                    ? Icons.sync
                    : journal.status == JournalMessage.synced
                    ? Icons.cloud_done_outlined
                    : Icons.cloud_off_outlined,
              ),
              title: Text(syncStatus(journal, context.l10n)),
              subtitle: Text(context.l10n.syncSchedule),
            ),
            ListTile(
              leading: journal.syncing
                  ? const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.refresh),
              title: Text(context.l10n.syncNow),
              onTap: journal.syncing ? null : journal.sync,
            ),
            const Divider(height: 36),
            _Section(context.l10n.calendar),
            SwitchListTile(
              secondary: const Icon(Icons.date_range_outlined),
              title: Text(context.l10n.sundayFirst),
              subtitle: Text(context.l10n.onlyLocalAccount),
              value: journal.sundayFirst,
              onChanged: (enabled) async {
                try {
                  await journal.setSundayFirst(enabled);
                } catch (error) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text(describe(error, context.l10n))),
                    );
                  }
                }
              },
            ),
            const Divider(height: 36),
            ListTile(
              leading: const Icon(Icons.logout),
              title: Text(context.l10n.signOut),
              subtitle: Text(context.l10n.signOutSwitch),
              onTap: () => confirmLogout(context),
            ),
          ],
        ),
      ),
    ),
  );
}

class _Section extends StatelessWidget {
  const _Section(this.title);
  final String title;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 16, bottom: 8),
    child: Text(
      title,
      style: const TextStyle(color: accent, fontWeight: FontWeight.bold),
    ),
  );
}
