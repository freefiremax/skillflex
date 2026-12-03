import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ATTENDANCE_DECISION_LABELS,
  ATTENDANCE_DECISION_STATES,
  ATTENDANCE_EVIDENCE_LABELS,
  ATTENDANCE_REASON_CODES,
  ATTENDANCE_REASON_LABELS,
  type AttendanceDecisionState,
  type AttendanceEvidenceSource,
  type AttendanceReasonCode,
} from '@skillflex/shared'
import { ApiRequestError, api } from '../../lib/api'
import { Alert, ErrorNote, Loading, Pill, formatDateTime } from '../../components/ui'

interface AttendanceRow {
  registrationId: string
  studentId: string
  studentName: string
  cohort: string | null
  registeredAt: string
  meetingLinkOpenedAt: string | null
  decisionState: AttendanceDecisionState
  evidenceSource: AttendanceEvidenceSource
  reasonCode: AttendanceReasonCode
  revision: number
  decidedAt: string | null
  activitySummary: {
    expectedCount: number
    deliveredCount: number
    observedCount: number
    unconfirmedCount: number
    coverageReason: string | null
  } | null
}

interface AttendanceResponse {
  total: number
  page: number
  pageSize: number
  rows: AttendanceRow[]
}

const DECISION_TONE: Record<AttendanceDecisionState, 'default' | 'ok' | 'warn' | 'danger'> = {
  pending_review: 'warn',
  present: 'ok',
  absent: 'danger',
  excused: 'default',
}

export function MentorAttendancePanel({ classId }: { classId: string }) {
  const queryClient = useQueryClient()
  const [stateFilter, setStateFilter] = useState<string>('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<AttendanceRow | null>(null)
  const [nextState, setNextState] = useState<AttendanceDecisionState>('present')
  const [reasonCode, setReasonCode] = useState<AttendanceReasonCode>('observed_participation')
  const [note, setNote] = useState('')
  const [conflictMsg, setConflictMsg] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['mentor-attendance', classId, stateFilter, q, page],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' })
      if (stateFilter) params.set('state', stateFilter)
      if (q.trim()) params.set('q', q.trim())
      return api.get<AttendanceResponse>(`/live/mentor/classes/${classId}/attendance?${params}`)
    },
  })

  const saveDecision = useMutation({
    mutationFn: (row: AttendanceRow) =>
      api.patch(`/live/mentor/classes/${classId}/attendance/${row.registrationId}`, {
        state: nextState,
        reasonCode,
        expectedRevision: row.revision,
        idempotencyKey: `${row.registrationId}-${row.revision}-${Date.now()}`,
        note: note.trim() || undefined,
      }),
    onSuccess: async () => {
      setConflictMsg(null)
      setEditing(null)
      setNote('')
      await queryClient.invalidateQueries({ queryKey: ['mentor-attendance', classId] })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError && err.status === 409) {
        setConflictMsg('Another reviewer updated this record. Refreshing list...')
        void queryClient.invalidateQueries({ queryKey: ['mentor-attendance', classId] })
      }
    },
  })

  const openEditor = (row: AttendanceRow) => {
    setConflictMsg(null)
    setEditing(row)
    setNextState(row.decisionState)
    setReasonCode(row.reasonCode)
    setNote('')
  }

  return (
    <div style={{ marginTop: '16px', borderTop: '1px solid #eef3f0', paddingTop: '14px' }}>
      <div className="row-between wrap" style={{ gap: '8px', marginBottom: '10px' }}>
        <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--master-muted)' }}>
          ATTENDANCE & VERIFICATION REVIEW
        </div>
        <div className="row wrap" style={{ gap: '6px' }}>
          <input
            type="search"
            placeholder="Filter student or cohort"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            style={{ padding: '4px 8px', fontSize: '13px' }}
          />
          <select
            aria-label="Filter by attendance status"
            value={stateFilter}
            onChange={(e) => {
              setStateFilter(e.target.value)
              setPage(1)
            }}
            style={{ padding: '4px 8px', fontSize: '13px' }}
          >
            <option value="">All statuses</option>
            {ATTENDANCE_DECISION_STATES.map((s) => (
              <option key={s} value={s}>
                {ATTENDANCE_DECISION_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {conflictMsg && (
        <div style={{ marginBottom: '10px' }}>
          <Alert tone="warn">{conflictMsg}</Alert>
        </div>
      )}

      {query.isLoading && <Loading rows={2} />}
      {query.error && <ErrorNote error={query.error} />}

      {query.data && query.data.rows.length === 0 && (
        <div style={{ color: 'var(--master-muted)', fontSize: '13px' }}>
          No matching registrations.
        </div>
      )}

      {query.data &&
        query.data.rows.map((row) => (
          <div
            key={row.registrationId}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '8px 0',
              borderBottom: '1px solid #f4f7f5',
              fontSize: '13px',
            }}
          >
            <div className="row-between wrap" style={{ gap: '8px' }}>
              <div>
                <strong>{row.studentName}</strong>
                <span style={{ color: 'var(--master-muted)' }}> · {row.cohort ?? 'no cohort'}</span>
                {row.meetingLinkOpenedAt && (
                  <span style={{ color: 'var(--master-muted)' }}>
                    {' '}
                    · Meeting link opened {formatDateTime(row.meetingLinkOpenedAt)}
                  </span>
                )}
              </div>
              <div className="row wrap" style={{ gap: '6px', alignItems: 'center' }}>
                <Pill tone={DECISION_TONE[row.decisionState]}>
                  {ATTENDANCE_DECISION_LABELS[row.decisionState]}
                </Pill>
                <Pill>{ATTENDANCE_EVIDENCE_LABELS[row.evidenceSource]}</Pill>
                <span style={{ color: 'var(--master-muted)' }}>rev {row.revision}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => openEditor(row)}
                >
                  Review
                </button>
              </div>
            </div>

            {row.activitySummary && (
              <div style={{ color: 'var(--master-muted)', fontSize: '12px' }}>
                In-app checks: {row.activitySummary.observedCount} observed ·{' '}
                {row.activitySummary.deliveredCount} delivered / {row.activitySummary.expectedCount}{' '}
                expected · {row.activitySummary.unconfirmedCount} unconfirmed
              </div>
            )}

            {editing?.registrationId === row.registrationId && (
              <div
                style={{
                  background: '#f8fbf9',
                  padding: '10px',
                  borderRadius: '10px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  alignItems: 'center',
                }}
              >
                <select
                  aria-label="Decision state"
                  value={nextState}
                  onChange={(e) => setNextState(e.target.value as AttendanceDecisionState)}
                >
                  {ATTENDANCE_DECISION_STATES.map((s) => (
                    <option key={s} value={s}>
                      {ATTENDANCE_DECISION_LABELS[s]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Reason code"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value as AttendanceReasonCode)}
                >
                  {ATTENDANCE_REASON_CODES.map((c) => (
                    <option key={c} value={c}>
                      {ATTENDANCE_REASON_LABELS[c]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Optional reviewer note"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={saveDecision.isPending}
                  onClick={() => saveDecision.mutate(row)}
                >
                  {saveDecision.isPending ? 'Saving...' : 'Save decision'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        ))}
    </div>
  )
}
