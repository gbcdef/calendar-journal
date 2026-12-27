import 'dart:async';
import 'dart:io';

import 'package:http/http.dart' show ClientException;

import '../core/api.dart';
import '../core/journal.dart';
import '../core/problem.dart';
import '../l10n/generated/app_localizations.dart';

String _message(JournalMessage kind, AppLocalizations l10n, {int count = 0}) =>
    switch (kind) {
      JournalMessage.invalidOrigin => l10n.invalidOrigin,
      JournalMessage.invalidMediaUri => l10n.invalidMediaUri,
      JournalMessage.noSession => l10n.noSession,
      JournalMessage.serverUpgradeRequired => l10n.serverUpgradeRequired,
      JournalMessage.invalidTripId => l10n.invalidTripId,
      JournalMessage.unreadableTracks => l10n.unreadableTracks,
      JournalMessage.emptyTracks => l10n.emptyTracks,
      JournalMessage.missingTripMap => l10n.missingTripMap,
      JournalMessage.restoreFirst => l10n.restoreFirst,
      JournalMessage.accountChanged => l10n.accountChanged,
      JournalMessage.missingFromTrash => l10n.missingFromTrash,
      JournalMessage.waitForTrashSync => l10n.waitForTrashSync,
      JournalMessage.trashExpired => l10n.trashExpired,
      JournalMessage.journalAlreadyCreated => l10n.journalAlreadyCreated,
      JournalMessage.missingOriginal => l10n.missingOriginal,
      JournalMessage.chooseReadableGpx => l10n.chooseReadableGpx,
      JournalMessage.maxAttachments => l10n.maxAttachments,
      JournalMessage.attachmentsRemaining => l10n.attachmentsRemaining(count),
      JournalMessage.invalidAttachment => l10n.invalidAttachment,
      JournalMessage.mediaOpenFailed => l10n.mediaOpenFailed,
      JournalMessage.locationServicesOff => l10n.locationServicesOff,
      JournalMessage.locationPermissionDenied => l10n.locationPermissionDenied,
      JournalMessage.synced => l10n.synced,
      JournalMessage.trashConflict => l10n.trashConflict,
      JournalMessage.draftsPendingAddress => l10n.draftsPendingAddress,
    };

// Older servers and stored draft issues do not carry a language tag.
final _han = RegExp(r'\p{Script=Han}', unicode: true);
bool _matchesLanguage(String message, AppLocalizations l10n, [String? tag]) =>
    (tag ?? (_han.hasMatch(message) ? 'zh' : 'en')) == l10n.localeName;

String describe(Object error, AppLocalizations l10n) => switch (error) {
  JournalProblem(:final kind, :final count) => _message(
    kind,
    l10n,
    count: count,
  ),
  ApiError(:final reason?) => _message(reason, l10n),
  ApiError(:final message, :final language)
      when message.isNotEmpty && _matchesLanguage(message, l10n, language) =>
    message,
  ApiError(:final status) => switch (status) {
    401 => l10n.unauthorized,
    403 => l10n.accessDenied,
    404 => l10n.resourceMissing,
    409 => l10n.requestConflict,
    413 => l10n.requestTooLarge,
    415 => l10n.unsupportedMedia,
    426 => l10n.serverUpgradeRequired,
    429 => l10n.rateLimited,
    _ => l10n.httpFailure(status),
  },
  SocketException() || TimeoutException() || ClientException() => l10n.offline,
  _ => l10n.operationFailed,
};

String syncStatus(Journal journal, AppLocalizations l10n) {
  if (journal.syncing) return l10n.syncing;
  final error = journal.syncError;
  if (error != null) return l10n.draftRetained(describe(error, l10n));
  final status = journal.status;
  return status == null ? l10n.loadingEntries : _message(status, l10n);
}

String draftIssue(String issue, AppLocalizations l10n) => switch (issue) {
  pendingDraftState => l10n.pendingSync,
  draftRestoredElsewhere => l10n.restoredElsewhere,
  draftUpdatedElsewhere => l10n.updatedElsewhere,
  _ when RegExp(r'^http:[0-9]{3}$').hasMatch(issue) => describe(
    ApiError(int.parse(issue.substring(5)), ''),
    l10n,
  ),
  _ when _matchesLanguage(issue, l10n) => issue,
  _ => l10n.syncReviewNeeded,
};
