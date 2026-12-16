import { Route, Routes } from 'react-router-dom'
import RepairList from './RepairList'
import ReportForm from './ReportForm'
import RepairDetail from './RepairDetail'

export default function Repairs() {
  return (
    <Routes>
      <Route index element={<RepairList />} />
      <Route path="new" element={<ReportForm />} />
      <Route path=":id" element={<RepairDetail />} />
    </Routes>
  )
}
