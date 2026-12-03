import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { Card, Pill } from './ui'

export interface StudentMeActivity {
  streak: {
    currentDays: number
    longestDays: number
    activeToday: boolean
    totalActiveDays: number
    last7Days: Array<{ date: string; active: boolean }>
  }
  lectureAttendance: Array<{
    classId: string
    title: string
    classStatus: string
    scheduledAt: string
    durationMinutes: number
    isInApp: boolean
    meetingLinkOpenedAt: string | null
    decisionState: 'pending_review' | 'present' | 'absent' | 'excused'
    evidenceSource: 'in_app_activity' | 'meeting_link_opened' | 'mentor_review' | 'provider_report'
    reasonCode: string
    decidedAt: string | null
    activitySummary: {
      expectedCount: number
      deliveredCount: number
      observedCount: number
      unconfirmedCount: number
    } | null
  }>
}

export function useStudentActivityMe() {
  const { me } = useAuth()
  return useQuery({
    queryKey: ['student-activity-me'],
    queryFn: () => api.get<StudentMeActivity>('/activity/me'),
    enabled: me?.role === 'student',
  })
}

export function StudentStreakBanner() {
  const { me } = useAuth()
  const { data } = useStudentActivityMe()

  if (me?.role !== 'student' || !data) return null

  const { streak } = data

  return (
    <Card className="card-tight" accent>
      <div className="row-between wrap" style={{ gap: '0.75rem' }}>
        <div>
          <div className="row wrap" style={{ gap: '0.5rem', alignItems: 'center' }}>
            <span style={{ fontSize: '1.25rem' }}>🔥</span>
            <strong style={{ fontSize: '1.05rem' }}>
              {streak.currentDays > 0
                ? `${streak.currentDays}-day learning streak`
                : 'Start your learning streak today'}
            </strong>
            <Pill tone={streak.activeToday ? 'ok' : 'warn'}>
              {streak.activeToday ? 'Active today ✓' : 'Join a lecture or lesson today'}
            </Pill>
          </div>
          <div className="tiny faint" style={{ marginTop: '0.35rem' }}>
            Best streak: <strong>{streak.longestDays}</strong> days · Total active days:{' '}
            <strong>{streak.totalActiveDays}</strong>
          </div>
        </div>

        <div className="row" style={{ gap: '0.35rem', alignItems: 'center' }} aria-label="Last 7 days activity">
          {streak.last7Days.map((day) => {
            const label = new Date(`${day.date}T00:00:00Z`).toLocaleDateString([], {
              weekday: 'short',
            })
            return (
              <div
                key={day.date}
                title={`${day.date}: ${day.active ? 'Active' : 'No activity'}`}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '8px',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  background: day.active ? '#dcfce7' : '#f1f5f9',
                  color: day.active ? '#166534' : '#64748b',
                  border: day.active ? '1px solid #86efac' : '1px solid #e2e8f0',
                }}
              >
                {label.slice(0, 2)}
              </div>
            )
          })}
        </div>
      </div>
    </Card>
  )
}
