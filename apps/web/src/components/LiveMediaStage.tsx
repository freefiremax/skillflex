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

function createBlankVideoTrack(): MediaStreamTrack | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#0f172a'
      ctx.fillRect(0, 0, 2, 2)
    }
    const stream = canvas.captureStream(1)
    const track = stream.getVideoTracks()[0]
    if (track) track.enabled = false
    return track ?? null
  } catch {
    return null
  }
}

function RemoteVideoTile({
  stream,
  isMain,
  muted,
}: {
  stream: MediaStream
  isMain?: boolean
  muted?: boolean
}) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [autoplayMuted, setAutoplayMuted] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    el.muted = Boolean(muted)
    void el.play().catch(() => {
      // Browsers block unmuted autoplay before a user gesture; mute so video renders immediately
      el.muted = true
      setAutoplayMuted(true)
      void el.play().catch(() => {})
    })
  }, [stream, muted])

  return (
    <div style={{ position: 'relative' }}>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted || autoplayMuted}
        style={{
          width: '100%',
          height: isMain ? '420px' : '150px',
          objectFit: isMain ? 'contain' : 'cover',
          display: 'block',
          background: '#0f172a',
          borderRadius: isMain ? 0 : '14px',
        }}
      />
      {autoplayMuted && (
        <button
          type="button"
          className="master-btn-primary"
          style={{
            position: 'absolute',
            right: '16px',
            bottom: '16px',
            padding: '8px 14px',
            fontSize: '13px',
            zIndex: 2,
          }}
          onClick={() => {
            if (ref.current) {
              ref.current.muted = false
              void ref.current.play().catch(() => {})
            }
            setAutoplayMuted(false)
          }}
        >
          🔊 Unmute audio
        </button>
      )}
    </div>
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
  const retryTimerRef = useRef<number | null>(null)

  const [micOn, setMicOn] = useState(false)
  const [camOn, setCamOn] = useState(false)
  const [screenOn, setScreenOn] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'waiting' | 'ice_failed'>('connecting')
  const [remotePeers, setRemotePeers] = useState<RemotePeerView[]>([])

  const getOutgoingStream = useCallback((): MediaStream => {
    const stream = new MediaStream()
    const screenVideo = screenStreamRef.current?.getVideoTracks()[0]
    const camVideo = localStreamRef.current?.getVideoTracks().find((t) => t.enabled)
    const videoTrack = screenVideo ?? camVideo
    if (videoTrack) {
      stream.addTrack(videoTrack)
    } else {
      const blank = createBlankVideoTrack()
      if (blank) stream.addTrack(blank)
    }

    const audioTrack = localStreamRef.current?.getAudioTracks().find((t) => t.enabled)
    if (audioTrack) {
      stream.addTrack(audioTrack)
    } else {
      const silent = createSilentAudioTrack()
      if (silent) stream.addTrack(silent)
    }
    return stream
  }, [])

  const attachCallHandlers = useCallback(
    (call: MediaConnection) => {
      callsRef.current.set(call.peer, call)
      const pc = call.peerConnection
      if (pc) {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (pc.iceConnectionState === 'failed') {
            setConnStatus('ice_failed')
          }
        })
      }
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
    },
    [hostName, role],
  )

  const syncTracksToPeers = useCallback(() => {
    const outgoing = getOutgoingStream()
    const videoTrack = outgoing.getVideoTracks()[0] ?? null
    const audioTrack = outgoing.getAudioTracks()[0] ?? null
    const peer = peerRef.current

    for (const [remotePeerId, call] of callsRef.current.entries()) {
      const pc = call.peerConnection
      if (!pc) continue
      const senders = pc.getSenders()
      const videoSender = senders.find((s) => s.track?.kind === 'video')
      const audioSender = senders.find((s) => s.track?.kind === 'audio')

      if (audioSender && audioTrack) {
        void audioSender.replaceTrack(audioTrack).catch(() => {})
      }

      if (videoSender && videoTrack) {
        void videoSender.replaceTrack(videoTrack).catch(() => {})
      } else if (videoTrack && !videoSender && peer && role === 'mentor') {
        const newCall = peer.call(remotePeerId, outgoing, { metadata: { name: hostName } })
        if (newCall) attachCallHandlers(newCall)
      }
    }

    if (peer && role === 'mentor' && videoTrack) {
      for (const remotePeerId of connsRef.current.keys()) {
        if (!callsRef.current.has(remotePeerId)) {
          const newCall = peer.call(remotePeerId, outgoing, { metadata: { name: hostName } })
          if (newCall) attachCallHandlers(newCall)
        }
      }
    }
  }, [attachCallHandlers, getOutgoingStream, hostName, role])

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

  useEffect(() => {
    let active = true

    const createPeerInstance = () => {
      if (!active) return
      const peer = new Peer(role === 'mentor' ? hostPeerId : (undefined as unknown as string), {
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' },
          ],
        },
      })
      peerRef.current = peer

      const connectStudentToHost = () => {
        if (!active || role !== 'student' || peer.destroyed) return
        if (callsRef.current.has(hostPeerId)) return

        setConnStatus('waiting')
        const conn = peer.connect(hostPeerId, { metadata: { name: userName } })
        connsRef.current.set(hostPeerId, conn)
        conn.on('open', () => {
          conn.send({ type: 'hello', name: userName })
        })

        const call = peer.call(hostPeerId, getOutgoingStream(), {
          metadata: { name: userName },
        })
        if (call) attachCallHandlers(call)
      }

      peer.on('open', () => {
        if (!active) return
        if (role === 'mentor') {
          setConnStatus('connected')
          syncTracksToPeers()
        } else {
          connectStudentToHost()
          if (retryTimerRef.current) window.clearInterval(retryTimerRef.current)
          retryTimerRef.current = window.setInterval(() => {
            if (!callsRef.current.has(hostPeerId)) {
              connectStudentToHost()
            }
          }, 3000)
        }
      })

      peer.on('disconnected', () => {
        if (active && !peer.destroyed) {
          peer.reconnect()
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
        attachCallHandlers(call)
      })

      peer.on('error', (err) => {
        if (!active) return
        const errType = (err as { type?: string }).type
        if (role === 'mentor' && errType === 'unavailable-id') {
          // Previous mentor tab socket is still expiring on signaling server; retry shortly
          peer.destroy()
          window.setTimeout(() => {
            if (active) createPeerInstance()
          }, 2500)
          return
        }
        if (role === 'student') {
          callsRef.current.delete(hostPeerId)
          setConnStatus('waiting')
        }
      })
    }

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

      if (active) createPeerInstance()
    }

    void initMediaAndPeer()

    return () => {
      active = false
      if (retryTimerRef.current) {
        window.clearInterval(retryTimerRef.current)
        retryTimerRef.current = null
      }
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
  }, [attachCallHandlers, classId, hostName, hostPeerId, role, userName, getOutgoingStream, syncTracksToPeers])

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

  const statusLabel =
    connStatus === 'connected'
      ? role === 'mentor'
        ? `Live room ready · ${remotePeers.length} connected`
        : 'Connected to mentor stream'
      : connStatus === 'ice_failed'
        ? 'Network blocked P2P video — use an external room link or TURN server'
        : role === 'mentor'
          ? 'Connecting live room...'
          : 'Waiting for mentor video...'

  return (
    <article className="master-card" style={{ padding: '16px' }}>
      <div className="row-between wrap" style={{ marginBottom: '10px', gap: '8px' }}>
        <Pill tone={connStatus === 'connected' ? 'ok' : connStatus === 'ice_failed' ? 'danger' : 'warn'}>
          {statusLabel}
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
          <RemoteVideoTile stream={mentorRemote.stream} isMain />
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
              <RemoteVideoTile stream={p.stream} />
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

        {role === 'mentor' && (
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
        )}

        {extraControls}
      </div>
    </article>
  )
}
