const messages = {
  available: 'Record your original submission.',
  first_pending: 'Original submitted. Your optional resubmission unlocks after human mentor feedback.',
  resubmission_available: 'Assignment complete. You have one optional resubmission. Your first recording and feedback stay in your history.',
  second_pending: 'Assignment complete. Resubmission awaiting human review. No attempts remaining.',
  final_reviewed: 'Both mentor evaluations received. No attempts remaining.',
  legacy_review: 'Your earlier submission needs a history check before further activity.',
}

export interface AttemptState {
  phase: keyof typeof messages
  nextAttempt: 1 | 2 | null
}

export function attemptMessage(state: AttemptState) {
  return messages[state.phase]
}

export function attemptAction(state: AttemptState) {
  if (!state.nextAttempt) return 'View history'
  return state.nextAttempt === 2 ? 'Record resubmission' : 'Record my answer'
}
