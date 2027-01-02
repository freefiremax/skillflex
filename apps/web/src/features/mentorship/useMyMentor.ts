import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Language } from '@skillflex/shared'
import { api } from '../../lib/api'

interface MyMentor {
  canSwitch: boolean
  serverTime: string
  nextSwitchAt: string | null
  since: string | null
  mentor: {
    id: string
    name: string
    headline: string | null
    bio: string | null
    languages: Language[]
    skills: string[]
  } | null
}

export function useMyMentor() {
  const query = useQuery({
    queryKey: ['my-mentor'],
    queryFn: () => api.get<MyMentor>('/mentorship/me'),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  const { data, refetch } = query
  useEffect(() => {
    if (!data?.nextSwitchAt) return
    // Recheck with the server at expiry, even if the device clock is wrong.
    const delay = Date.parse(data.nextSwitchAt) - Date.parse(data.serverTime)
    const timer = window.setTimeout(() => void refetch(), Math.max(1000, delay))
    return () => window.clearTimeout(timer)
  }, [data, refetch])
  return query
}

export function switchMessage(data?: MyMentor) {
  if (!data) return 'Checking switch eligibility…'
  if (data.nextSwitchAt) return `You can switch again on ${new Date(data.nextSwitchAt).toLocaleString()} (local time).`
  return 'You can choose an available verified mentor now. After a switch, wait seven days before switching again.'
}
