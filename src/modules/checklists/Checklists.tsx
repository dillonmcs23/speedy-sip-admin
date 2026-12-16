import { Route, Routes } from 'react-router-dom'
import Today from './Today'
import RunPage from './RunPage'
import History from './History'
import { TemplateEdit, TemplateList } from './Templates'
import './checklists.css'

export default function Checklists() {
  return (
    <Routes>
      <Route index element={<Today />} />
      <Route path="history" element={<History />} />
      <Route path="templates" element={<TemplateList />} />
      <Route path="templates/:id" element={<TemplateEdit />} />
      <Route path=":storeId/:date/:templateId" element={<RunPage />} />
    </Routes>
  )
}
