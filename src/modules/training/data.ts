import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { AppRole } from '../../lib/roles'

export type Path = {
  id: string
  title: string
  description: string | null
  roles: AppRole[]
  sort: number
  active: boolean
}

export type LessonKind = 'lesson' | 'recipe' | 'sop'

export type Lesson = {
  id: string
  path_id: string | null
  kind: LessonKind
  category: string | null
  title: string
  body: string
  video_url: string | null
  minutes: number | null
  needs_signoff: boolean
  sort: number
  active: boolean
}

export type Assignment = { id: string; person_id: string; path_id: string; due_date: string | null; assigned_by: string | null }

export type Progress = {
  person_id: string
  lesson_id: string
  completed_at: string | null
  signed_off_by: string | null
  signed_off_at: string | null
  note: string | null
}

export type TeamMember = { id: string; name: string; role: AppRole; store_id: string | null; job_title: string | null }

export type LessonState = 'todo' | 'waiting' | 'done'

export const KIND_LABELS: Record<LessonKind, string> = { lesson: 'Lesson', recipe: 'Recipe card', sop: 'SOP' }

export const STATE_LABELS: Record<LessonState, string> = { todo: 'To do', waiting: 'Needs sign-off', done: 'Done' }

export const LESSON_COLUMNS = 'id, path_id, kind, category, title, body, video_url, minutes, needs_signoff, sort, active'
export const PATH_COLUMNS = 'id, title, description, roles, sort, active'

const RANK: Record<AppRole, number> = { owner: 5, dm: 4, gm: 3, shift_lead: 2, team_member: 1, tech: 0 }

// Same rules as the database. These only decide which buttons to show.
export const canCoach = (role: AppRole) => RANK[role] >= 2
export const canAssign = (role: AppRole) => RANK[role] >= 3
export const canEditContent = (role: AppRole) => role === 'owner' || role === 'dm'

export function lessonState(lesson: Lesson, p: Progress | undefined): LessonState {
  if (!p?.completed_at) return 'todo'
  if (lesson.needs_signoff && !p.signed_off_at) return 'waiting'
  return 'done'
}

// Paths someone is on: the ones for their role plus any assigned to them.
export function pathsFor(person: { id: string; role: AppRole }, paths: Path[], assignments: Assignment[]): Path[] {
  const assigned = new Set(assignments.filter((a) => a.person_id === person.id).map((a) => a.path_id))
  return paths.filter((p) => p.active && (p.roles.includes(person.role) || assigned.has(p.id)))
}

export function pathProgress(path: Path, lessons: Lesson[], progress: Progress[], personId: string) {
  const list = lessons.filter((l) => l.path_id === path.id && l.active)
  let done = 0
  let waiting = 0
  for (const l of list) {
    const s = lessonState(l, progress.find((p) => p.person_id === personId && p.lesson_id === l.id))
    if (s === 'done') done++
    else if (s === 'waiting') waiting++
  }
  return { total: list.length, done, waiting, pct: list.length ? Math.round((done / list.length) * 100) : 0 }
}

// Everything the Training pages need. Row-level security trims it to what
// this person may see, so a team member only gets their own progress.
export function useTraining() {
  const [paths, setPaths] = useState<Path[]>([])
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [progress, setProgress] = useState<Progress[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [p, l, a, g] = await Promise.all([
      supabase.from('training_paths').select(PATH_COLUMNS).order('sort'),
      supabase.from('training_lessons').select(LESSON_COLUMNS).order('sort'),
      supabase.from('training_assignments').select('id, person_id, path_id, due_date, assigned_by'),
      supabase.from('training_progress').select('person_id, lesson_id, completed_at, signed_off_by, signed_off_at, note'),
    ])
    setError(p.error?.message ?? l.error?.message ?? a.error?.message ?? g.error?.message ?? null)
    setPaths((p.data ?? []) as Path[])
    setLessons((l.data ?? []) as Lesson[])
    setAssignments((a.data ?? []) as Assignment[])
    setProgress((g.data ?? []) as Progress[])
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  return { paths, lessons, assignments, progress, loaded, error, reload }
}

// People this person coaches (empty for team members).
export function useTeam(enabled: boolean) {
  const [team, setTeam] = useState<TeamMember[]>([])
  const [loaded, setLoaded] = useState(!enabled)
  useEffect(() => {
    if (!enabled) return
    supabase.rpc('training_team').then(({ data }) => {
      setTeam((data ?? []) as TeamMember[])
      setLoaded(true)
    })
  }, [enabled])
  return { team, loaded }
}

export async function markDone(lessonId: string, done: boolean) {
  return supabase.rpc('training_mark_done', { lesson: lessonId, done })
}

export async function signOff(personId: string, lessonId: string, note?: string) {
  return supabase.rpc('training_sign_off', { person: personId, lesson: lessonId, note: note ?? null })
}

export async function undoSignOff(personId: string, lessonId: string) {
  return supabase.rpc('training_undo_sign_off', { person: personId, lesson: lessonId })
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return ''
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
