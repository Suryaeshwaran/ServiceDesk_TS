import { BrowserRouter, Route, Routes } from 'react-router-dom'
import AdminDashboardPage from './pages/AdminDashboardPage'
import AdminLoginPage from './pages/AdminLoginPage'
import EmployeeHomePage from './pages/EmployeeHomePage'
import EmployeeIdentifyPage from './pages/EmployeeIdentifyPage'
import NewTicketPage from './pages/NewTicketPage'
import MyTicketsPage from './pages/MyTicketsPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<EmployeeIdentifyPage />} />
        <Route path="/portal" element={<EmployeeHomePage />} />
        <Route path="/portal/new" element={<NewTicketPage />} />
        <Route path="/admin" element={<AdminLoginPage />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/portal/tickets" element={<MyTicketsPage />} />
        <Route path="*" element={<p>Page not found</p>} />
      </Routes>
    </BrowserRouter>
  )
}

export default App