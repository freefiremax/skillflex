import { useEffect, useRef, useState } from 'react'
import { Alert } from './ui'

export function LiveMediaStage(props: {
  title: string
  hostName: string
  extraControls?: React.ReactNode
}) {
  const { title, hostName, extraControls } = props
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const camStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)

  const [micOn, setMicOn] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [screenOn, setScreenOn] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const attachPreview = () => {
    const el = videoRef.current
    if (!el) return
    const stream = screenStreamRef.current ?? camStreamRef.current ?? null
    el.srcObject = stream
  }

  useEffect(() => {
    attachPreview()
  }, [camOn, screenOn])

  useEffect(() => {
    return () => {
      camStreamRef.current?.getTracks().forEach((t) => t.stop())
      screenStreamRef.current?.getTracks().forEach((t) => t.stop())
      micStreamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const toggleMic = async () => {
    setMediaError(null)
    if (micOn) {
      micStreamRef.current?.getTracks().forEach((t) => t.stop())
      micStreamRef.current = null
      setMicOn(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      micStreamRef.current = stream
      setMicOn(true)
    } catch {
      setMediaError('Microphone access was blocked or unavailable in this browser.')
    }
  }

  const toggleCam = async () => {
    setMediaError(null)
    if (camOn) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop())
      camStreamRef.current = null
      setCamOn(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      camStreamRef.current = stream
      setCamOn(true)
    } catch {
      setMediaError('Camera access was blocked or unavailable in this browser.')
    }
  }

  const toggleScreen = async () => {
    setMediaError(null)
    if (screenOn) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop())
      screenStreamRef.current = null
      setScreenOn(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const track = stream.getVideoTracks()[0]
      if (track) {
        track.onended = () => {
          screenStreamRef.current = null
          setScreenOn(false)
        }
      }
      screenStreamRef.current = stream
      setScreenOn(true)
    } catch {
      setMediaError('Screen sharing was cancelled or is unavailable in this browser.')
    }
  }

  const hasVideo = camOn || screenOn

  return (
    <article className="master-card" style={{ padding: '16px' }}>
      <div
        style={{
          borderRadius: '22px',
          overflow: 'hidden',
          position: 'relative',
          background: '#16202b',
        }}
      >
        {hasVideo ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              width: '100%',
              height: '420px',
              objectFit: screenOn ? 'contain' : 'cover',
              display: 'block',
              background: '#0f172a',
            }}
          />
        ) : (
          <img
            src="/assets/master/mentor-live-now/main-live.png"
            alt={title}
            style={{ width: '100%', height: '420px', objectFit: 'cover', display: 'block' }}
          />
        )}

        <span
          style={{
            position: 'absolute',
            left: '16px',
            top: '16px',
            background: '#f22f45',
            color: '#fff',
            padding: '8px 14px',
            borderRadius: '20px',
            fontWeight: 800,
            fontSize: '13px',
          }}
        >
          ◆ LIVE
        </span>

        <span
          style={{
            position: 'absolute',
            left: '16px',
            bottom: '16px',
            background: 'rgba(0,0,0,0.72)',
            color: '#fff',
            padding: '8px 14px',
            borderRadius: '14px',
            fontWeight: 700,
            fontSize: '14px',
          }}
        >
          {micOn ? '🎙' : '🔇'} {hostName}
          {screenOn ? ' · Sharing screen' : camOn ? ' · Camera on' : ''}
        </span>
      </div>

      {mediaError && (
        <div style={{ marginTop: '12px' }}>
          <Alert tone="warn">{mediaError}</Alert>
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(90px, 100%), 1fr))',
          gap: '10px',
          marginTop: '14px',
        }}
      >
        <button
          type="button"
          className="master-chip"
          style={{
            textAlign: 'center',
            padding: '12px 6px',
            background: micOn ? '#e5f7ee' : undefined,
            borderColor: micOn ? 'var(--master-green)' : undefined,
            fontWeight: micOn ? 800 : undefined,
          }}
          onClick={() => void toggleMic()}
        >
          <span style={{ display: 'block', fontSize: '20px' }}>{micOn ? '🎙' : '🔇'}</span>
          {micOn ? 'Mic On' : 'Mic Off'}
        </button>

        <button
          type="button"
          className="master-chip"
          style={{
            textAlign: 'center',
            padding: '12px 6px',
            background: camOn ? '#e5f7ee' : undefined,
            borderColor: camOn ? 'var(--master-green)' : undefined,
            fontWeight: camOn ? 800 : undefined,
          }}
          onClick={() => void toggleCam()}
        >
          <span style={{ display: 'block', fontSize: '20px' }}>▣</span>
          {camOn ? 'Cam On' : 'Cam Off'}
        </button>

        <button
          type="button"
          className="master-chip"
          style={{
            textAlign: 'center',
            padding: '12px 6px',
            background: screenOn ? '#e5f7ee' : undefined,
            borderColor: screenOn ? 'var(--master-green)' : undefined,
            fontWeight: screenOn ? 800 : undefined,
          }}
          onClick={() => void toggleScreen()}
        >
          <span style={{ display: 'block', fontSize: '20px' }}>▱</span>
          {screenOn ? 'Stop Share' : 'Share Screen'}
        </button>

        {extraControls}
      </div>
    </article>
  )
}
