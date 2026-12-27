enum JournalMessage {
  invalidOrigin,
  invalidMediaUri,
  noSession,
  serverUpgradeRequired,
  invalidTripId,
  unreadableTracks,
  emptyTracks,
  missingTripMap,
  restoreFirst,
  accountChanged,
  missingFromTrash,
  waitForTrashSync,
  trashExpired,
  journalAlreadyCreated,
  missingOriginal,
  chooseReadableGpx,
  maxAttachments,
  attachmentsRemaining,
  invalidAttachment,
  mediaOpenFailed,
  locationServicesOff,
  locationPermissionDenied,
  synced,
  trashConflict,
  draftsPendingAddress,
}

class JournalProblem extends FormatException {
  const JournalProblem(this.kind, {this.count = 0}) : super('');

  final JournalMessage kind;
  final int count;
}
