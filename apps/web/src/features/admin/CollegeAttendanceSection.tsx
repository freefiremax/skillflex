import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { Alert, Card, ErrorNote, Loading, Pill } from '../../components/ui'

interface OrgAttendanceReport {
  cohortSize: number
  cohorts: Array<{ id: string; name: string; year: number }>
  range: { from: string | null; to: string | null }
  liveClasses: {
    registrations: number
    cancelledRegistrations: number
    meetingLinkOpened: number
    decisions: {
      pendingReview: number
      present: number
      absent: number
      excused: number
    }
  }
  inAppActivity: {
    sessionsFinalized: number
    expectedCheckpoints: number
    deliveredCheckpoints: number
    observedCheckpoints: number
    unconfirmedCheckpoints: number
  }
  note: string
}

export function CollegeAttendanceSection() {
  const [cohortId, setCohortId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const query = useQuery({
    queryKey: ['org-attendance-report', cohortId, from, to],
    queryFn: () => {
      const params = new URLSearchParams()
      if (cohortId) params.set('cohortId', cohortId)
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      const qs = params.toString()
      return api.get<OrgAttendanceReport>(`/orgs/attendance-report${qs ? `?${qs}` : ''}`)
    },
  })

  const d = query.data

  return (
    <>
      <div className="section-title">Attendance & activity summary</div>
      <Card className="card-tight">
        <div className="row wrap" style={{ gap: '0.5rem', marginBottom: '0.75rem' }}>
          <select
            aria-label="Filter by cohort"
            value={cohortId}
            onChange={(e) => setCohortId(e.target.value)}
          >
            <option value="">All cohorts</option>
            {(d?.cohorts ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.year})
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>

        {query.isLoading && <Loading rows={2} />}
        {query.error && <ErrorNote error={query.error} />}

        {d && (
          <div className="stack-sm">
            <div className="row wrap" style={{ gap: '0.5rem' }}>
              <Pill>Students: {d.cohortSize}</Pill>
              <Pill>Registrations: {d.liveClasses.registrations}</Pill>
              <Pill tone="warn">Meeting link opened: {d.liveClasses.meetingLinkOpened}</Pill>
              <Pill>Cancelled excluded: {d.liveClasses.cancelledRegistrations}</Pill>
            </div>

            <div className="row wrap" style={{ gap: '0.5rem' }}>
              <Pill tone="ok">Present: {d.liveClasses.decisions.present}</Pill>
              <Pill tone="warn">Pending review: {d.liveClasses.decisions.pendingReview}</Pill>
              <Pill tone="danger">Absent: {d.liveClasses.decisions.absent}</Pill>
              <Pill>Excused: {d.liveClasses.decisions.excused}</Pill>
            </div>

            <div className="small faint">
              In-app 4-minute activity ({d.inAppActivity.sessionsFinalized} finalized sessions):{' '}
              <strong>{d.inAppActivity.observedCheckpoints}</strong> observed ·{' '}
              <strong>{d.inAppActivity.deliveredCheckpoints}</strong> delivered /{' '}
              <strong>{d.inAppActivity.expectedCheckpoints}</strong> expected ·{' '}
              <strong>{d.inAppActivity.unconfirmedCheckpoints}</strong> unconfirmed
            </div>

            <Alert tone="info">{d.note}</Alert>
          </div>
        )}
      </Card>
    </>
  )
}
