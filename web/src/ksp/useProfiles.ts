import { useEffect, useState } from 'react'
import { api } from '../api'
import { defaultProfile, normalizeProfile, type KspProfile } from './profile'

export type ProfilesState = { profiles: KspProfile[]; schoolName: string; teacherName: string }

/** Profiles from the server; a fresh install gets the default profile (same form as the sample КСП). */
export function useKspProfiles() {
  const [state, setState] = useState<ProfilesState | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    api
      .kspProfiles()
      .then((r) => {
        const profiles = r.profiles.length ? r.profiles.map(normalizeProfile) : [defaultProfile()]
        setState({ profiles, schoolName: r.school_name, teacherName: r.teacher_name })
      })
      .catch(() => setError(true))
  }, [])
  return { state, setState, error }
}
