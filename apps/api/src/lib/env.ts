import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'

/**
 * One .env at the repo root, shared by api + web + prisma. `dotenv/config` reads
 * from process.cwd(), which would be apps/api here — so find the root ourselves.
 *
 * Walk up looking for the file rather than counting directories: this module is
 * loaded from src/lib/ under tsx and from dist/ once esbuild has bundled it for
 * Vercel, and those are different depths. A hardcoded ../../../../ silently
 * resolves to the wrong directory in one of the two, and dotenv does not
 * complain about a path that isn't there.
 */
function findEnvFile(): string | undefined {
  // Workers may expose neither a file: module URL nor bindings during module evaluation.
  if (!import.meta.url?.startsWith('file:')) return undefined
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, '.env')
    if (existsSync(candidate)) return candidate
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

// On Vercel or Cloudflare the platform injects env vars directly and there is no .env to find.
if (!process.env.VERCEL && !process.env.CLOUDFLARE && !process.env.CF_PAGES && !process.env.WORKER) {
  const envFile = findEnvFile()
  if (envFile) dotenv.config({ path: envFile })
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 chars')
    .refine((v) => !v.trim().startsWith('dev-only-'), 'Replace the public example secret'),
  AUTH_LOGIN_FAILURES: z.coerce.number().int().min(1).max(1000000).default(5),
  AUTH_LOGIN_PER_IP: z.coerce.number().int().min(1).max(1000000).default(100),
  AUTH_REGISTER_PER_IP: z.coerce.number().int().min(1).max(1000000).default(30),
  AUTH_LOGIN_WINDOW_SECONDS: z.coerce.number().int().min(1).max(1000000).default(900),
  AUTH_REGISTER_WINDOW_SECONDS: z.coerce.number().int().min(1).max(1000000).default(3600),
  AUTH_GLOBAL_PER_MINUTE: z.coerce.number().int().min(1).max(1000000).default(600),
  JWT_EXPIRES_IN: z.string().regex(/^[1-9]\d{0,6}[smhd]$/).default('7d')
    .transform(value => Number(value.slice(0, -1)) *
      ({ s: 1, m: 60, h: 3600, d: 86400 }[value.slice(-1)] ?? 0))
    .pipe(z.number().int().min(1).max(30 * 86400)),
  MEDIA_PROVIDER: z.enum(['local', 'supabase', 'r2', 'cloudflare']).default('local'),
  STORAGE_DIR: z.string().default('../../storage'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Supabase Storage — required only when MEDIA_PROVIDER=supabase, enforced below.
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default('submissions'),

  /**
   * Cloudflare R2 — required when MEDIA_PROVIDER=r2 or cloudflare. The bucket is
   * private; playback goes through SigV4-signed URLs minted per request.
   * Reject legacy public domain settings for private recordings.
   */
  R2_ACCOUNT_ID: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  R2_BUCKET: z.string().default('pymedia'),
  R2_PUBLIC_BASE_URL: z.string().url().optional(),

  /** Shared secret for the retention cron. Vercel Cron sends it as a Bearer token. */
  CRON_SECRET: z.string().min(16).optional(),

  // --- AI Support chatbot -------------------------------------------------
  // Any OpenAI-compatible chat-completions endpoint. Groq by default because it
  // has a free tier; swapping to OpenRouter or Together is a URL change, not a
  // code change. With no key set the support bot falls back to a deterministic
  // responder, so /ai-support works out of the box.
  SUPPORT_LLM_BASE_URL: z.string().url().default('https://api.groq.com/openai/v1'),
  SUPPORT_LLM_API_KEY: z.string().min(1).optional(),
  // Not an enum: hosted model IDs get retired on their own schedule, and a stale
  // one should surface as the chat saying it is unavailable, never as a boot
  // failure that takes the rest of the API with it.
  SUPPORT_LLM_MODEL: z.string().default('llama-3.3-70b-versatile'),

  // --- Four-minute activity & attendance (gated off by default) ------------
  ACTIVITY_TRACKING_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ACTIVITY_COHORT_IDS: z.string().optional(),
  ACTIVITY_SCHEDULER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  ACTIVITY_INTERVAL_SECONDS: z.coerce.number().int().min(10).max(3600).default(240),
  ACTIVITY_SAMPLE_LATE_TOLERANCE_SECONDS: z.coerce.number().int().min(5).max(120).default(30),
  ACTIVITY_RECEIPT_GRACE_SECONDS: z.coerce.number().int().min(10).max(600).default(120),
  ACTIVITY_CLOCK_SKEW_SECONDS: z.coerce.number().int().min(0).max(30).default(5),
  ACTIVITY_LESSON_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(60).max(14400).default(1800),
  ACTIVITY_LESSON_MAX_DURATION_SECONDS: z.coerce.number().int().min(300).max(28800).default(14400),
  ACTIVITY_CHECKPOINT_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  ACTIVITY_SUMMARY_RETENTION_DAYS: z.coerce.number().int().min(30).max(1825).default(365),
  ACTIVITY_PHASE_SECRET: z.string().min(16).optional(),
  REDIS_URL: z.string().url().optional(),
})

/**
 * Treat obvious paste artefacts as "not set" rather than as real values.
 *
 * Hosting dashboards make two mistakes easy: pasting a variable's own name into
 * its value field, and pasting a REPLACE_WITH_* placeholder straight out of a
 * template. Both satisfy `z.string().min(1)` and then fail much later, somewhere
 * with no obvious connection to the real cause. This deploy hit exactly that:
 * Vercel held SUPABASE_STORAGE_BUCKET="SUPABASE_STORAGE_BUCKET", so the API went
 * looking for a bucket named after the variable and only complained at upload
 * time, three layers away from the field that was wrong.
 *
 * Dropping the value lets a zod default apply where there is one, and turns a
 * required-but-placeholder var into a boot failure that names the variable.
 *
 * Only keys this schema knows about are inspected — process.env is full of
 * unrelated OS entries and some of them legitimately echo their own name.
 */
function scrubPlaceholders(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...source }
  for (const key of Object.keys(envSchema.shape)) {
    const raw = out[key]
    if (raw === undefined) continue
    const value = raw.trim()

    // Present-but-blank is the same mistake as a placeholder and harder to spot.
    // `.optional()` does not apply to "" — the key exists, so zod validates it and
    // rejects, which takes down every route over a variable the schema calls
    // optional. `.env.example` ships SUPABASE_URL=, CRON_SECRET= and the support
    // LLM keys blank on purpose, so this is the common case, not the edge case.
    // No warning: three blank lines in a template are not a misconfiguration.
    if (!value) {
      delete out[key]
      continue
    }

    const isPlaceholder =
      value === key ||
      value === `<${key}>` ||
      value === `\${${key}}` ||
      /^replace[-_ ]?with/i.test(value) ||
      /^(your|my|the)[-_ ]?(value|key|secret|url|password)[-_ ]?here$/i.test(value)
    if (isPlaceholder) {
      console.warn(`[env] ${key} is set to a placeholder — treating it as unset.`)
      delete out[key]
    }
  }
  return out
}

let cachedEnv: z.infer<typeof envSchema> | undefined

export function loadEnv(extra?: Record<string, unknown>): z.infer<typeof envSchema> {
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (typeof value === 'string' && value.length > 0) {
        process.env[key] = value
      }
    }
  }

  const parsed = envSchema
    .superRefine((value, ctx) => {
      if (value.NODE_ENV === 'production' || isServerless()) {
        if (value.JWT_SECRET.trim().length < 32) {
          ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Use a random production secret of at least 32 characters' })
        }
        if (value.DATABASE_URL.includes('<') || !/^postgres(ql)?:\/\//.test(value.DATABASE_URL)) {
          ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'Configure the deployment database' })
        }
        const origins = value.CORS_ORIGIN.split(',').map(origin => origin.trim())
        if (!origins.every(origin => {
          try {
            const url = new URL(origin)
            return url.protocol === 'https:' && url.origin === origin && !url.hostname.includes('*')
          } catch { return false }
        })) {
          ctx.addIssue({ code: 'custom', path: ['CORS_ORIGIN'], message: 'Set exact HTTPS application origins' })
        }
        if (value.MEDIA_PROVIDER === 'local') {
          ctx.addIssue({ code: 'custom', path: ['MEDIA_PROVIDER'], message: 'Private cloud storage is required' })
        }
        if (value.MEDIA_PROVIDER === 'supabase' && !value.SUPABASE_URL?.startsWith('https://')) {
          ctx.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'HTTPS is required' })
        }
      }
      if (value.R2_PUBLIC_BASE_URL) {
        ctx.addIssue({ code: 'custom', path: ['R2_PUBLIC_BASE_URL'], message: 'Remove the public bucket domain' })
      }
      // Fail at boot rather than on the first upload, which is where a missing
      // key would otherwise surface — long after the deploy looked healthy.
      const required: Record<string, readonly string[]> = {
        supabase: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
        r2: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
        cloudflare: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'],
      }
      for (const key of required[value.MEDIA_PROVIDER] ?? []) {
        if (!(value as Record<string, unknown>)[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when MEDIA_PROVIDER=${value.MEDIA_PROVIDER}`,
          })
        }
      }
    })
    .safeParse(scrubPlaceholders({
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || (isServerless() ? 'production' : 'development'),
    }))

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `   - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n')
    // Throw, don't process.exit(1): on Vercel/Cloudflare the exit code is swallowed
    throw new Error(`Invalid environment configuration:\n${detail}`)
  }

  cachedEnv = parsed.data
  return cachedEnv
}

export const env: z.infer<typeof envSchema> = new Proxy({} as z.infer<typeof envSchema>, {
  get(_target, prop: string) {
    const settings = cachedEnv ?? loadEnv()
    return settings[prop as keyof typeof settings]
  },
})

/** True inside a Vercel or Cloudflare serverless function: read-only FS, no long-lived timers. */
export const isServerless = () => Boolean(
  process.env.VERCEL || process.env.CLOUDFLARE || process.env.CF_PAGES || process.env.WORKER,
)
