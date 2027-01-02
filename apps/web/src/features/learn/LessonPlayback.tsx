import { LANGUAGE_LABELS, type Language } from '@skillflex/shared'
import { useTranslation } from '../../lib/i18n'

export interface LessonPlayback {
  availableLanguages: Language[]
  playbackLanguage: Language | null
  playbackDurationSeconds: number | null
  playbackUrl: string | null
}

export function PlaybackLabel({ lesson }: { lesson: LessonPlayback }) {
  const { language, t } = useTranslation()
  const { playbackLanguage: selected, playbackDurationSeconds: seconds } = lesson
  if (!selected || !lesson.playbackUrl) return <span>{t('lessons.no_video')}</span>
  return (
    <span className="lesson-playback">
      {selected !== language && <>{t('lessons.not_available')} · </>}
      {t('lessons.video_language')} · {LANGUAGE_LABELS[selected]}
      {seconds != null && seconds > 0 && (
        <> · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</>
      )}
    </span>
  )
}
