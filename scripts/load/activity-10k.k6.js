/**
 * k6 arrival-rate load test for SkillFlex 4-minute activity checkpoints.
 * Target: 10,000 concurrent eligible sessions (~41.7 checkpoint RPS -> 42 RPS).
 *
 * Usage:
 *   k6 run \
 *     -e BASE_URL=https://staging.example.in \
 *     -e TOKEN_FILE=scripts/load/tokens.json \
 *     scripts/load/activity-10k.k6.js
 */
import http from 'k6/http'
import { check } from 'k6'

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:4000'
const ACTIVITY_ENABLED = __ENV.ACTIVITY_ENABLED === 'true'

// Provide a JSON array of { token, sessionId, anchorAt, phaseSeconds } for synthetic sessions.
const SESSIONS = __ENV.TOKEN_FILE ? JSON.parse(open(__ENV.TOKEN_FILE)) : []

export const options = {
  scenarios: {
    checkpoints_10k: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.TARGET_RPS || 42),
      timeUnit: '1s',
      duration: __ENV.DURATION || '10m',
      preAllocatedVUs: 50,
      maxVUs: 250,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<300', 'p(99)<1000'],
    http_req_failed: ['rate<0.005'],
  },
}

export default function () {
  if (!ACTIVITY_ENABLED || SESSIONS.length === 0) {
    const res = http.get(`${BASE_URL}/api/health`)
    check(res, {
      'health 200': (r) => r.status === 200,
    })
    return
  }

  const idx = (__VU * 100000 + __ITER) % SESSIONS.length
  const s = SESSIONS[idx]
  const now = new Date()
  const anchorMs = new Date(s.anchorAt).getTime()
  const slot = Math.max(0, Math.floor((now.getTime() - anchorMs) / 240000))

  const payload = JSON.stringify({
    version: 1,
    samples: [
      {
        slot,
        sampledAt: now.toISOString(),
        signal: 'activity',
        evidence: 'player_progress',
      },
    ],
  })

  const res = http.post(`${BASE_URL}/api/activity/sessions/${s.sessionId}/checkpoints`, payload, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${s.token}`,
    },
  })

  check(res, {
    'checkpoint 200': (r) => r.status === 200,
    'no 5xx': (r) => r.status < 500,
  })
}
