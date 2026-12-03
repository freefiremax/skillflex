import { useCallback, useEffect, useRef, useState } from 'react'
import Peer, { type DataConnection, type MediaConnection } from 'peerjs'
import { Alert, Pill } from './ui'

interface RemotePeerView {
  peerId: string
  name: string
  stream: MediaStream
}

function createSilentAudioTrack(): MediaStreamTrack | null {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const dst = ctx.createMediaStreamDestination()
    osc.connect(dst)
    osc.start()
    const track = dst.stream.getAudioTracks()[0]
    if (track) track.enabled = false
    return track ?? null
  } catch {
    return null
  }
}

function RemoteVideoTile({
  stream,
  label,
  isMain,
}: {
  stream: MediaStream
  label: string
  isMain?: boolean
}) {
  const ref = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream
    }
  }, [stream])

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      style={{
        width: '100%',
        height: isMain ? '420px' : '150px',
        objectFit: isMain ? 'contain' : 'cover',
        display: 'block',
        background: '#0f172a',
        borderRadius: isMain ? 0 : '14px',
      }}
    />
  )
}

export function LiveMediaStage(props: {
  classId: string
  role: 'mentor' | 'student'
  userName: string
  title: string
  hostName: string
  extraControls?: React.ReactNode
}) {
  const { classId, role, userName, title, hostName, extraControls } = props
  const hostPeerId = `skillflex-host-${classId}`

  const localVideoRef = useRef<HTMLVideoElement | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const peerRef = useRef<Peer | null>(null)
  const callsRef = useRef<Map<string, MediaConnection>>(new Map())
  const connsRef = useRef<Map<string, DataConnection>>(new Map())
  const namesRef = useRef<Map<string, string>>(new Map())

  const [micOn, setMicOn] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [screenOn, setScreenOn] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'waiting'>('connecting')
  const [remotePeers, setRemotePeers] = useState<RemotePeerView[]>([])

  const getOutgoingStream = useCallback((): MediaStream => {
    const stream = new MediaStream()
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0]
    const camVideo = localStreamRef.current?.getVideoTracks().find((t) => t.enabled)
    const videoTrack = screenVideo ?? camVideo
    if (videoTrack) stream.addTrack(videoTrack)

    const audioTrack = localStreamRef.current?.getAudioTracks().find((t) => t.enabled)
    if (audioTrack) {
      stream.addTrack(audioTrack)
    } else {
      const silent = createSilentAudioTrack()
      if (silent) stream.addTrack(silent)
    }
    return stream
  }, [])

  const syncTracksToPeers = useCallback(() => {
    const outgoing = getOutgoingStream()
    const videoTrack = outgoing.getVideoTracks()[0] ?? null
    const audioTrack = outgoing.getAudioTracks()[0] ?? null

    for (const call of callsRef.current.values()) {
      const pc = call.peerConnection
      if (!pc) continue
      const senders = pc.getSenders()
      const videoSender = senders.find((s) => s.track?.kind === 'video')
      const audioSender = senders.find((s) => s.track?.kind === 'audio')

      if (videoSender && videoTrack) {
        void videoSender.replaceTrack(videoTrack).catch(() => {})
      } else if (videoTrack && !videoSender) {
        try {
          pc.addTrack(videoTrack, outgoing)
        } catch {
          // Ignore renegotiation errors on closed connections
        }
      }

      if (audioSender && audioTrack) {
        void audioSender.replaceTrack(audioTrack).catch(() => {})
      }
    }
  }, [getOutgoingStream])

  const attachLocalPreview = useCallback(() => {
    if (!localVideoRef.current) return
    const stream = new MediaStream()
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0]
    const camVideo = localStreamRef.current?.getVideoTracks().find((t) => t.enabled)
    const track = screenVideo ?? camVideo
    if (track) stream.addTrack(track)
    localVideoRef.current.srcObject = stream.getTracks().length > 0 ? stream : null
  }, [])

  useEffect(() => {
    attachLocalPreview()
  }, [camOn, screenOn, attachLocalPreview])

  // Auto-enable mentor camera + mic on entering the live room
  useEffect(() => {
    let active = true

    async function initMediaAndPeer() {
      if (role === 'mentor') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
          if (!active) {
            stream.getTracks().forEach((t) => t.stop())
            return
          }
          localStreamRef.current = stream
          setCamOn(stream.getVideoTracks().some((t) => t.enabled))
          setMicOn(stream.getAudioTracks().some((t) => t.enabled))
        } catch {
          setMediaError(
            'Camera/microphone permission was not granted. Use the Mic/Cam buttons below to enable.',
          )
        }
      }

      const peer = new Peer(role === 'mentor' ? hostPeerId : undefined as unknown as string, {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      })
      peerRef.current = peer

      const attachCall = (call: MediaConnection) => {
        callsRef.current.set(call.peer, call)
        call.on('stream', (remoteStream) => {
          setRemotePeers((prev) => {
            const label =
              namesRef.current.get(call.peer) ?? (role === 'student' ? hostName : 'Student')
            const filtered = prev.filter((p) => p.peerId !== call.peer)
            return [...filtered, { peerId: call.peer, name: label, stream: remoteStream }]
          })
          setConnStatus('connected')
        })
        call.on('close', () => {
          callsRef.current.delete(call.peer)
          setRemotePeers((prev) => prev.filter((p) => p.peerId !== call.peer))
        })
      }

      peer.on('open', () => {
        if (!active) return
        if (role === 'mentor') {
          setConnStatus('connected')
        } else {
          setConnStatus('waiting')
          const conn = peer.connect(hostPeerId, { metadata: { name: userName } })
          connsRef.current.set(hostPeerId, conn)
          conn.on('open', () => {
            conn.send({ type: 'hello', name: userName })
          })
          const call = peer.call(hostPeerId, getOutgoingStream(), {
            metadata: { name: userName },
          })
          if (call) attachCall(call)
        }
      })

      peer.on('connection', (conn) => {
        connsRef.current.set(conn.peer, conn)
        conn.on('data', (data: unknown) => {
          if (
            typeof data === 'object' &&
            data !== null &&
            'name' in data &&
            typeof (data as { name: unknown }).name === 'string'
          ) {
            namesRef.current.set(conn.peer, (data as { name: string }).name)
          }
        })
      })

      peer.on('call', (call) => {
        const metaName =
          typeof call.metadata === 'object' && call.metadata && 'name' in call.metadata
            ? String((call.metadata as { name: unknown }).name)
            : undefined
        if (metaName) namesRef.current.set(call.peer, metaName)
        call.answer(getOutgoingStream())
        attachCall(call)
      })

      peer.on('error', () => {
        if (!active) return
        if (role === 'student') setConnStatus('waiting')
      })
    }

    void initMediaAndPeer()

    return () => {
      active = false
      for (const call of callsRef.current.values()) call.close()
      callsRef.current.clear()
      for (const conn of connsRef.current.values()) conn.close()
      connsRef.current.clear()
      peerRef.current?.destroy()
      peerRef.current = null
      localStreamRef.current?.getTracks().forEach((t) => t.stop())
      localStreamRef.current = null
      screenStreamRef.current?.getTracks().forEach((t) => t.stop())
      screenStreamRef.current = null
    }
  }, [classId, hostName, hostPeerId, role, userName, getOutgoingStream])

  const toggleMic = async () => {
    setMediaError(null)
    const existing = localStreamRef.current?.getAudioTracks() ?? []
    if (micOn && existing.length > 0) {
      existing.forEach((t) => {
        t.enabled = false
      })
      setMicOn(false)
      syncTracksToPeers()
      return
    }
    if (existing.length > 0) {
      existing.forEach((t) => {
        t.enabled = true
      })
      setMicOn(true)
      syncTracksToPeers()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!localStreamRef.current) localStreamRef.current = new MediaStream()
      stream.getAudioTracks().forEach((t) => localStreamRef.current!.addTrack(t))
      setMicOn(true)
      syncTracksToPeers()
    } catch {
      setMediaError('Microphone access was blocked or unavailable in this browser.')
    }
  }

  const toggleCam = async () => {
    setMediaError(null)
    const existing = localStreamRef.current?.getVideoTracks() ?? []
    if (camOn && existing.length > 0) {
      existing.forEach((t) => {
        t.enabled = false
      })
      setCamOn(false)
      syncTracksToPeers()
      return
    }
    if (existing.length > 0) {
      existing.forEach((t) => {
        t.enabled = true
      })
      setCamOn(true)
      syncTracksToPeers()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      if (!localStreamRef.current) localStreamRef.current = new MediaStream()
      stream.getVideoTracks().forEach((t) => localStreamRef.current!.addTrack(t))
      setCamOn(true)
      syncTracksToPeers()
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
      syncTracksToPeers()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const track = stream.getVideoTracks()[0]
      if (track) {
        track.onended = () => {
          screenStreamRef.current = null
          setScreenOn(false)
          syncTracksToPeers()
        }
      }
      screenStreamRef.current = stream
      setScreenOn(true)
      syncTracksToPeers()
    } catch {
      setMediaError('Screen sharing was cancelled or is unavailable in this browser.')
    }
  }

  const mentorRemote = role === 'student' ? remotePeers.find((p) => p.peerId === hostPeerId) : null
  const showLocalMain = role === 'mentor' && (camOn || screenOn)

  return (
    <article className="master-card" style={{ padding: '16px' }}>
      <div className="row-between wrap" style={{ marginBottom: '10px', gap: '8px' }}>
        <Pill tone={connStatus === 'connected' ? 'ok' : 'warn'}>
          {connStatus === 'connected'
            ? role === 'mentor'
              ? `Live room ready · ${remotePeers.length} connected`
              : 'Connected to mentor stream'
            : role === 'mentor'
              ? 'Connecting live room...'
              : 'Waiting for mentor video...'}
        </Pill>
        <span className="tiny faint">SkillFlex Live Meet</span>
      </div>

      <div
        style={{
          borderRadius: '22px',
          overflow: 'hidden',
          position: 'relative',
          background: '#16202b',
        }}
      >
        {role === 'student' && mentorRemote ? (
          <RemoteVideoTile stream={mentorRemote.stream} label={hostName} isMain />
        ) : showLocalMain ? (
          <video
            ref={localVideoRef}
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
          {role === 'mentor'
            ? `${micOn ? '🎙' : '🔇'} ${hostName}${screenOn ? ' · Sharing screen' : camOn ? ' · Camera on' : ''}`
            : `🎙 ${hostName}`}
        </span>
      </div>

      {role === 'mentor' && remotePeers.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: '10px',
            marginTop: '12px',
          }}
        >
          {remotePeers.map((p) => (
            <div key={p.peerId} style={{ position: 'relative' }}>
              <RemoteVideoTile stream={p.stream} label={p.name} />
              <span
                style={{
                  position: 'absolute',
                  left: '8px',
                  bottom: '8px',
                  background: 'rgba(0,0,0,0.7)',
                  color: '#fff',
                  padding: '2px 8px',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              >
                {p.name}
              </span>
            </div>
          ))}
        </div>
      )}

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
