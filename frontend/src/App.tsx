import { lazy } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Toaster } from './components/ui/sonner'
import AdminLayout from './components/AdminLayout'
import EmployeeLayout from './components/EmployeeLayout'
import AdminLoginPage from './pages/AdminLoginPage'
import EmployeeChangePasswordPage from './pages/EmployeeChangePasswordPage'
import EmployeeHomePage from './pages/EmployeeHomePage'
import EmployeeLoginPage from './pages/EmployeeLoginPage'
import MyTicketsPage from './pages/MyTicketsPage'
import NewTicketPage from './pages/NewTicketPage'
import TicketDetailPage from './pages/TicketDetailPage'

// Admin pages are downloaded when first opened, so employees never load them
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'))
const AdminTicketsPage = lazy(() => import('./pages/AdminTicketsPage'))
const AdminTicketDetailPage = lazy(() => import('./pages/AdminTicketDetailPage'))
const AdminAuditPage = lazy(() => import('./pages/AdminAuditPage'))
const AdminCategoriesPage = lazy(() => import('./pages/AdminCategoriesPage'))
const AdminAccountsPage = lazy(() => import('./pages/AdminAccountsPage'))
const AdminEmployeesPage = lazy(() => import('./pages/AdminEmployeesPage'))
const AdminChangePasswordPage = lazy(() => import('./pages/AdminChangePasswordPage'))
const AdminReportsPage = lazy(() => import('./pages/AdminReportsPage'))

function App() {
  return (
    <BrowserRouter>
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