import 'package:material_ui/material_ui.dart';

import '../core/journal.dart';
import '../main.dart' show accent;

class SettingsPage extends StatelessWidget {
  const SettingsPage(this.journal, {super.key});
  final Journal journal;

  Future<void> confirmLogout(BuildContext context) async {
    final logout = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('退出登录？'),
        content: const Text('未同步的草稿会留在本机。重新登录同一服务器和账号后可继续编辑。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('退出登录'),
          ),
        ],
      ),
    );
    if (logout == true && context.mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('设置')),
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
            const _Section('同步'),
            ListTile(
              leading: Icon(
                journal.syncing
                    ? Icons.sync
                    : journal.status == '已同步'
                    ? Icons.cloud_done_outlined
                    : Icons.cloud_off_outlined,
              ),
              title: Text(
                journal.syncing
                    ? '正在同步…'
                    : journal.status.isEmpty
                    ? '正在读取日记…'
                    : journal.status,
              ),
              subtitle: const Text('打开应用、保存日记及前台使用时自动同步'),
            ),
            ListTile(
              leading: journal.syncing
                  ? const SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.refresh),
              title: const Text('立即同步'),
              onTap: journal.syncing ? null : journal.sync,
            ),
            const Divider(height: 36),
            const _Section('日历'),
            SwitchListTile(
              secondary: const Icon(Icons.date_range_outlined),
              title: const Text('每周从周日开始'),
              subtitle: const Text('仅影响本机当前账号'),
              value: journal.sundayFirst,
              onChanged: (enabled) async {
                try {
                  await journal.setSundayFirst(enabled);
                } catch (error) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(describe(error))));
                  }
                }
              },
            ),
            const Divider(height: 36),
            ListTile(
              leading: const Icon(Icons.logout),
              title: const Text('退出登录'),
              subtitle: const Text('退出后可更换账号或服务器'),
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
