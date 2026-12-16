import { NavLink, Route, Routes } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { canCoach, canEditContent } from './data'
import MyTraining from './MyTraining'
import LessonPage from './LessonPage'
import Library from './Library'
import TeamProgress from './TeamProgress'
import PersonProgress from './PersonProgress'
import Manage from './Manage'
import LessonEditor from './LessonEditor'
import './training.css'

export default function Training() {
  const { profile } = useAuth()
  if (!profile) return null
  const coach = canCoach(profile.role)
  const edit = canEditContent(profile.role)

  return (
    <>
      <nav className="tabs training-tabs" aria-label="Training">
        <NavLink to="/training" end>
          My training
        </NavLink>
        <NavLink to="/training/library">Library</NavLink>
        {coach && <NavLink to="/training/team">Team</NavLink>}
        {edit && <NavLink to="/training/manage">Manage</NavLink>}
      </nav>
      <Routes>
        <Route index element={<MyTraining />} />
        <Route path="library" element={<Library />} />
        <Route path="lesson/:id" element={<LessonPage />} />
        {coach && <Route path="team" element={<TeamProgress />} />}
        {coach && <Route path="team/:personId" element={<PersonProgress />} />}
        {edit && <Route path="manage" element={<Manage />} />}
        {edit && <Route path="manage/lesson/:id" element={<LessonEditor />} />}
        <Route path="*" element={<div className="card empty">That page isn't here.</div>} />
      </Routes>
    </>
  )
}
