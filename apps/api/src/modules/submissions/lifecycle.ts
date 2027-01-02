type Attempt = { attempt: number; status: string; feedback: unknown; legacyReview: boolean }

export function lifecycle(latest?: Attempt | null) {
  if (latest?.legacyReview) return { phase: 'legacy_review', nextAttempt: null }
  if (!latest) return { phase: 'available', nextAttempt: 1 }
  const reviewed = latest.status === 'reviewed' && Boolean(latest.feedback)
  if (latest.attempt === 2) {
    return { phase: reviewed ? 'final_reviewed' : 'second_pending', nextAttempt: null }
  }
  return reviewed
    ? { phase: 'resubmission_available', nextAttempt: 2 }
    : { phase: 'first_pending', nextAttempt: null }
}

export function uniqueConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}
