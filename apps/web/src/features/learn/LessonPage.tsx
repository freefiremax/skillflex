import { useCallback, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LANGUAGE_LABELS, type Language } from '@skillflex/shared'
import { api } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useActivityTracker } from '../../lib/useActivityTracker'
import { ActivityStatusCard } from '../../components/ActivityStatusCard'
import { Card, ErrorNote, Loading, Pill, PlaybackVideo } from '../../components/ui'

interface LessonDetail {
  id: string
  title: string
  summary: string | null
  durationSeconds: number | null
  track: { id: string; title: string }
  module: { id: string; title: string }
  availableLanguages: Language[]
  playbackUrl: string | null
  assignments: Array<{
    id: string
    title: string
    brief: string
    maxDurationSeconds: number
    rubric: Array<{ key: string; label: string; max: number }>
    /** Null until this student records something. See curriculum/routes.ts. */
    mySubmission: {
      id: string
      status: string
      hasFeedback: boolean
      feedbackId: string | null
    } | null
  }>
}

export default function LessonPage() {
  const { id } = useParams<{ id: string }>()
  const { me, language, setLanguage } = useAuth()
  const navigate = useNavigate()
  const [lastInteractionAt, setLastInteractionAt] = useState(0)
  const lastVideoProgressRef = useRef<{ time: number; at: number }>({ time: 0, at: 0 })

  const { data, isLoading, error } = useQuery({
    queryKey: ['lesson', id, language],
    queryFn: () => api.get<LessonDetail>(`/curriculum/lessons/${id}?language=${language}`),
    enabled: Boolean(id),
  })

  const hasPlayerProgress = useCallback(() => {
    const { at } = lastVideoProgressRef.current
    return at > 0 && Date.now() - at <= 60_000
  }, [])

  const activity = useActivityTracker({
    contextType: 'lesson',
    contextId: id,
    studentId: me?.student?.id,
    enabled: Boolean(data && me?.role === 'student'),
    hasPlayerProgress,
    lastInteractionAt,
  })

  if (isLoading) return <Loading rows={3} />
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  const hasThisLanguage = data.availableLanguages.includes(language)

  return (
    <div className="stack">
      <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(-1)}>
        ← Back
      </button>

      <div>
        <div className="tiny faint">{data.track.title} · {data.module.title}</div>
        <h1>{data.title}</h1>
        {data.summary && <p className="small">{data.summary}</p>}
      </div>

      <div
        onTimeUpdateCapture={(e) => {
          const video = e.target as HTMLVideoElement
          if (!video || typeof video.currentTime !== 'number' || video.paused || video.seeking) return
          if (video.currentTime > lastVideoProgressRef.current.time + 1) {
            lastVideoProgressRef.current = { time: video.currentTime, at: Date.now() }
          }
        }}
      >
        <PlaybackVideo
          className="video-frame video-frame-wide"
          src={data.playbackUrl}
          missingTitle="Video coming soon"
          missingBody="This lesson's recording hasn't been uploaded to this environment yet."
        />
      </div>

      <ActivityStatusCard
        uiState={activity.uiState}
        schedule={activity.schedule}
        nextCheckAt={activity.nextCheckAt}
        onFinish={() => void activity.finishSession()}
        onRefresh={() => void activity.refreshStatus()}
      />

      {/* Language availability is honest: we say which languages exist rather
          than silently serving English and calling it multilingual. */}
      <Card className="card-tight">
        <div className="row-between wrap">
          <span className="tiny faint">AVAILABLE IN</span>
          <div className="row wrap" style={{ gap: '0.35rem' }}>
            {data.availableLanguages.map((l) => (
              <button
                key={l}
                type="button"
                className={`btn btn-sm ${l === language ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => {
                  setLanguage(l)
                  setLastInteractionAt(Date.now())
                }}
              >
                {LANGUAGE_LABELS[l]}
              </button>
            ))}
          </div>
        </div>
        {!hasThisLanguage && (
          <div className="tiny warn" style={{ marginTop: '0.5rem', color: 'var(--warn)' }}>
            Not available in {LANGUAGE_LABELS[language]} yet — showing the closest version.
          </div>
        )}
      </Card>

      {data.assignments.length > 0 && (
        <>
          <div className="section-title">Your task</div>
          {data.assignments.map((a) => (
            <Card key={a.id} accent>
              <div className="strong">{a.title}</div>
              <p className="small" style={{ marginTop: '0.3rem' }}>{a.brief}</p>

              <div className="tiny faint" style={{ marginTop: '0.5rem', marginBottom: '0.35rem' }}>
                YOUR MENTOR WILL SCORE
              </div>
              <div className="row wrap" style={{ gap: '0.35rem', marginBottom: '0.9rem' }}>
                {a.rubric.map((c) => (
                  <Pill key={c.key}>{c.label} /{c.max}</Pill>
                ))}
              </div>

              <button
                className="btn btn-primary btn-block"
                onClick={() => {
                  setLastInteractionAt(Date.now())
                  navigate(`/assignments/${a.id}/record`)
                }}
              >
                {a.mySubmission ? 'Record it again' : 'Record my answer'}
              </button>

              {/* The other end of the loop. Without this the video is where the
                  journey starts and stops — the feedback it earned lives two
                  taps away on a list with no idea which lesson you came from. */}
              {a.mySubmission?.hasFeedback && (
                <Link
                  to={
                    a.mySubmission.feedbackId
                      ? `/feedback?item=${a.mySubmission.feedbackId}`
                      : '/feedback'
                  }
                  className="btn btn-ghost btn-block"
                  style={{ marginTop: '0.5rem' }}
                >
                  ✎ See feedback →
                </Link>
              )}
            </Card>
          ))}
        </>
      )}
    </div>
  )
}
