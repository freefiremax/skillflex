import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { SUPPORTED_LANGUAGES, type Language, type Role } from '@skillflex/shared'
import { api, ApiRequestError, getToken, onUnauthorized, setToken } from './api'

export interface Me {
  id: string
  name: string
  email: string
  role: Role
  org: { id: string; name: string } | null
  student: { id: string; preferredLanguages: Language[]; cohort: string | null } | null
  mentor: {
    id: string
    headline: string | null
    /** Shown to students in the directory, so the profile form must round-trip it. */
    bio: string | null
    languages: Language[]
    skills: string[]
    maxActiveStudents: number
    isAcceptingStudents: boolean
  } | null
}

interface AuthState {
  me: Me | null
  loading: boolean
  /**
   * A server failure from the last /auth/me hydration that was NOT a 401.
   * Surfaced on the sign-in screen: without it a broken API is indistinguishable
   * from a wrong password, because both just re-render an empty form.
   */
  authError: unknown
  /** The language the student is currently learning in. */
  language: Language
  setLanguage: (l: Language) => void
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: Record<string, unknown>) => Promise<'pending' | void>
  signOut: () => void
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)
const LANG_KEY = 'skillflex.language'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queries = useQueryClient()
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<unknown>(null)
  const [language, setLanguageState] = useState<Language>(
    () => {
      const saved = localStorage.getItem(LANG_KEY)
      return SUPPORTED_LANGUAGES.find(l => l === saved) ?? 'en'
    },
  )

  async function load() {
    const token = getToken()
    if (!token) {
      setMe(null)
      setLoading(false)
      return
    }
    try {
      const data = await api.get<Me>('/auth/me')
      if (token !== getToken()) return
      setMe(data)
      setAuthError(null)
      // Default the UI language to the user's first preferred language (student or mentor)
      if (!localStorage.getItem(LANG_KEY)) {
        if (data.student?.preferredLanguages?.[0]) {
          setLanguage(data.student.preferredLanguages[0])
        } else if (data.mentor?.languages?.[0]) {
          setLanguage(data.mentor.languages[0])
        }
      }
    } catch (err) {
      setMe(null)
      // A 401 is the ordinary expired-token path: drop to the login form quietly.
      if (err instanceof ApiRequestError && err.status === 401) {
        setAuthError(null)
        return
      }
      // Anything else is a real server problem. Record it AND rethrow, so a
      // sign-in that fails during hydration rejects instead of silently
      // re-rendering a pristine form as though nothing had been submitted.
      setAuthError(err)
      throw err
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Initial hydration has no caller to reject to — authError carries it instead.
    void load().catch(() => {})
  }, [])

  useEffect(() => {
    // api.ts clears the token on a 401, but only this provider can clear `me`.
    onUnauthorized(() => {
      queries.clear()
      setMe(null)
      setAuthError(null)
    })
    return () => onUnauthorized(undefined)
  }, [queries])

  function setLanguage(l: Language) {
    try {
      localStorage.setItem(LANG_KEY, l)
    } catch {}
    setLanguageState(l)
  }

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const value = useMemo<AuthState>(
    () => ({
      me,
      loading,
      authError,
      language,
      setLanguage,
      async signIn(email, password) {
        const res = await api.post<{ token: string }>('/auth/login', { email, password })
        queries.clear()
        setToken(res.token)
        setLoading(true)
        await load()
      },
      async signUp(input) {
        const res = await api.post<{ token: string } | { pending: true }>('/auth/register', input)
        if ('pending' in res) return 'pending'
        queries.clear()
        setToken(res.token)
        setLoading(true)
        await load()
      },
      async signOut() {
        const token = getToken()
        let confirmed = true
        if (token) {
          try {
            await api.post('/auth/logout')
          } catch (error) {
            confirmed = error instanceof ApiRequestError && error.status === 401
          }
        }
        if (getToken() && token !== getToken()) return
        queries.clear()
        setToken(null)
        localStorage.removeItem(LANG_KEY)
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('skillflex.activity.outbox.')) {
            localStorage.removeItem(key)
          }
        }
        setMe(null)
        setAuthError(null)
        if (!confirmed) window.alert('Signed out on this device. The server could not confirm logout. A copied token may still work.')
      },
      refresh: load,
    }),
    [me, loading, authError, language, queries],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
