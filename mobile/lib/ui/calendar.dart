import 'package:material_ui/material_ui.dart';

import '../l10n/language.dart';
import '../core/api.dart';
import '../core/journal.dart';
import '../main.dart' show ink, accent;
import 'preview.dart';

String dateKey(DateTime date) => date.toIso8601String().substring(0, 10);

class MonthCalendar extends StatelessWidget {
  const MonthCalendar({
    super.key,
    required this.journal,
    required this.date,
    required this.days,
    required this.choose,
  });
  final Journal journal;
  final DateTime date;
  final List<Json> days;
  final ValueChanged<DateTime> choose;

  void shift(int offset) {
    final first = DateTime(date.year, date.month + offset);
    if (first.year < 1 || first.year > 9999) return;
    final last = DateTime(first.year, first.month + 1, 0).day;
    choose(DateTime(first.year, first.month, date.day.clamp(1, last)));
  }

  Future<void> jump(BuildContext context) async {
    final d = await showDialog<DateTime>(
      context: context,
      builder: (dialog) => DatePickerDialog(
        initialDate: date,
        firstDate: DateTime(1),
        lastDate: DateTime(9999, 12, 31),
        helpText: dialog.l10n.jumpToDate,
        initialCalendarMode: DatePickerMode.year,
      ),
    );
    if (d != null && context.mounted) choose(d);
  }

  @override
  Widget build(BuildContext context) {
    double drag = 0;
    final start = DateTime(date.year, date.month);
    final offset = (start.weekday - (journal.sundayFirst ? 0 : 1)) % 7;
    final last = DateTime(date.year, date.month + 1, 0).day;
    final byDate = {for (final d in days) d['day']: d};
    final today = dateKey(DateTime.now());
    final l10n = context.l10n;
    final weekdayStart = journal.sundayFirst ? 0 : 1;
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 540),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      onPressed: () => jump(context),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              l10n.monthYear(date),
                              style: const TextStyle(
                                fontSize: 19,
                                color: ink,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const Icon(Icons.expand_more, size: 18),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                IconButton(
                  tooltip: context.l10n.previousMonth,
                  onPressed: () => shift(-1),
                  icon: const Icon(Icons.chevron_left),
                ),
                TextButton(
                  onPressed: () => choose(DateTime.now()),
                  child: Text(context.l10n.today),
                ),
                IconButton(
                  tooltip: context.l10n.nextMonth,
                  onPressed: () => shift(1),
                  icon: const Icon(Icons.chevron_right),
                ),
              ],
            ),
            Row(
              children: [
                for (var i = 0; i < 7; i++)
                  Expanded(
                    child: Center(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          l10n.shortDay(DateTime(2024, 1, weekdayStart + i)),
                          style: const TextStyle(color: accent),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onHorizontalDragStart: (_) => drag = 0,
              onHorizontalDragUpdate: (details) => drag += details.delta.dx,
              onHorizontalDragEnd: (details) {
                final velocity = details.primaryVelocity ?? 0;
                if (drag.abs() > 48 || velocity.abs() > 180) {
                  shift((drag.abs() > 48 ? drag : velocity) < 0 ? 1 : -1);
                }
              },
              child: Table(
                children: [
                  for (int i = 1 - offset; i <= last; i += 7)
                    TableRow(
                      children: [
                        for (int n = i; n < i + 7; n++)
                          if (n < 1 || n > last)
                            const SizedBox.shrink()
                          else
                            cell(context, n, byDate, today),
                      ],
                    ),
                ],
              ),
            ),
            const SizedBox(height: 18),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.only(top: 16, bottom: 4, left: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  '${l10n.monthDay(date)} · ${l10n.weekday(date)}',
                  style: const TextStyle(
                    fontSize: 16,
                    color: accent,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget cell(
    BuildContext context,
    int n,
    Map<dynamic, Json> byDate,
    String today,
  ) {
    final d = DateTime(date.year, date.month, n);
    final key = dateKey(d);
    final info = byDate[key];
    final cover = info?['cover'] as String?;
    final count = info?['total'] as int? ?? 0;
    final selected = n == date.day;
    final color = selected || cover != null ? Colors.white : ink;
    final flagged = today == key;
    return Semantics(
      label: context.l10n.calendarDay(context.l10n.displayDate(d), count),
      selected: selected,
      button: true,
      excludeSemantics: true,
      onTap: () => choose(d),
      child: GestureDetector(
        onTap: () => choose(d),
        child: Container(
          height: 50,
          margin: const EdgeInsets.all(2),
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            color: selected
                ? accent
                : count > 0
                ? const Color(0xffe2eee7)
                : Colors.transparent,
            border: flagged && !selected
                ? Border.all(color: accent, width: 1.6)
                : null,
          ),
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (cover != null && !selected) ...[
                Preview(journal, cover),
                const ColoredBox(color: Color(0x70000000)),
              ],
              FittedBox(
                fit: BoxFit.scaleDown,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      '$n',
                      style: TextStyle(
                        color: color,
                        fontWeight: flagged || count > 0 || selected
                            ? FontWeight.bold
                            : FontWeight.normal,
                      ),
                    ),
                    if (count > 0)
                      Text(
                        count.toString(),
                        maxLines: 1,
                        style: TextStyle(color: color, fontSize: 10),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
