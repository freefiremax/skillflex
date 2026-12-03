import { ACTIVITY_NOTICE_COPY } from '@skillflex/shared'
import { Card, Pill } from './ui'
import type { ActivitySchedule, TrackerUiState } from '../lib/useActivityTracker'

const STATE_LABELS: Record<TrackerUiState, { label: string; tone: 'default' | 'ok' | 'warn' }> = {
  idle: { label: 'Initializing', tone: 'default' },
  disabled: { label: 'Not active', tone: 'default' },
  ready: { label: 'Ready', tone: 'ok' },
  recording: { label: 'Recording observations', tone: 'ok' },
  retrying: { label: 'Connection gap — retrying', tone: 'warn' },
  finalizing: { label: 'Finalizing summary', tone: 'default' },
  completed: { label: 'Session completed', tone: 'ok' },
}

export function ActivityStatusCard(props: {
  uiState: TrackerUiState
  schedule: ActivitySchedule | null
  nextCheckAt: Date | null
  onFinish?: () => void
  onRefresh?: () => void
}) {
  const { uiState, schedule, nextCheckAt, onFinish, onRefresh } = props
  if (uiState === 'idle' || uiState === 'disabled' || !schedule) return null

  const badge = STATE_LABELS[uiState]
  const counts = schedule.summary ?? schedule.provisional
  const insufficient = counts && counts.expectedCount === 0 && uiState === 'completed'

  return (
    <Card className="card-tight" aria-live="polite">
      <div className="row-between wrap" style={{ gap: '0.5rem' }}>
        <div className="strong" style={{ fontSize: '0.92rem' }}>
          Learning Activity Check
        </div>
        <Pill tone={badge.tone}>{insufficient ? 'Insufficient observation' : badge.label}</Pill>
      </div>

      <p className="tiny faint" style={{ marginTop: '0.45rem', lineHeight: 1.45 }}>
        {ACTIVITY_NOTICE_COPY}
      </p>

      <div className="row wrap" style={{ gap: '0.75rem', marginTop: '0.6rem', fontSize: '0.82rem' }}>
        {nextCheckAt && uiState !== 'completed' && (
          <span className="faint">
            Next check around{' '}
            <strong>
              {nextCheckAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </strong>
          </span>
        )}

        {counts && (
          <span>
            Observed: <strong>{counts.observedCount}</strong> / {counts.expectedCount} · Delivered:{' '}
            <strong>{counts.deliveredCount}</strong> / {counts.expectedCount} · Unconfirmed:{' '}
            <strong>{counts.unconfirmedCount}</strong>
          </span>
        )}
      </div>

      <div className="row wrap" style={{ gap: '0.5rem', marginTop: '0.65rem' }}>
        {onRefresh && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh}>
            Refresh status
          </button>
        )}
        {onFinish && schedule.contextType === 'lesson' && uiState !== 'completed' && uiState !== 'finalizing' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onFinish}>
            Finish lesson session
          </button>
        )}
      </div>
    </Card>
  )
}
