import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Toaster } from './components/ui/sonner'
import ThemeToggle from './components/ThemeToggle'
import AdminLayout from './components/AdminLayout'
import EmployeeLayout from './components/EmployeeLayout'
import AdminDashboardPage from './pages/AdminDashboardPage'
import AdminLoginPage from './pages/AdminLoginPage'
import EmployeeChangePasswordPage from './pages/EmployeeChangePasswordPage'
import EmployeeHomePage from './pages/EmployeeHomePage'
import EmployeeLoginPage from './pages/EmployeeLoginPage'
import MyTicketsPage from './pages/MyTicketsPage'
import NewTicketPage from './pages/NewTicketPage'
import TicketDetailPage from './pages/TicketDetailPage'
import AdminTicketsPage from './pages/AdminTicketsPage'
import AdminTicketDetailPage from './pages/AdminTicketDetailPage'
import AdminAuditPage from './pages/AdminAuditPage'
import AdminCategoriesPage from './pages/AdminCategoriesPage'
import AdminAccountsPage from './pages/AdminAccountsPage'
import AdminEmployeesPage from './pages/AdminEmployeesPage'
import AdminChangePasswordPage from './pages/AdminChangePasswordPage'
import AdminReportsPage from './pages/AdminReportsPage'

function App() {
  return (
    <BrowserRouter>
      {/* Temporary position: moves into the layouts in Step 3 */}
      <ThemeToggle className="fixed right-4 bottom-4 z-50" />
      <Toaster />
      <Routes>
        <Route path="/" element={<EmployeeLoginPage />} />

        <Route element={<EmployeeLayout />}>
          <Route path="/portal" element={<EmployeeHomePage />} />
          <Route path="/portal/new" element={<NewTicketPage />} />
          <Route path="/portal/tickets" element={<MyTicketsPage />} />
          <Route path="/portal/tickets/:ticketNumber" element={<TicketDetailPage />} />
          <Route path="/portal/account/password" element={<EmployeeChangePasswordPage />} />
        </Route>

        <Route path="/admin" element={<AdminLoginPage />} />
        <Route element={<AdminLayout />}>
          <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
          <Route path="/admin/tickets" element={<AdminTicketsPage />} />
          <Route path="/admin/tickets/:ticketNumber" element={<AdminTicketDetailPage />} />
          <Route path="/admin/categories" element={<AdminCategoriesPage />} />
          <Route path="/admin/audit" element={<AdminAuditPage />} />
          <Route path="/admin/admins" element={<AdminAccountsPage />} />
          <Route path="/admin/employees" element={<AdminEmployeesPage />} />
          <Route path="/admin/account/password" element={<AdminChangePasswordPage />} />
          <Route path="/admin/reports" element={<AdminReportsPage />} />
        </Route>

        <Route path="*" element={<p>Page not found</p>} />
      </Routes>
    </BrowserRouter>
  )
}

export default App