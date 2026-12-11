import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { AppShell } from './components/AppShell'
import { LoginPage } from './features/auth/LoginPage'
import { RegisterPage } from './features/auth/RegisterPage'
import { DashboardPage } from './features/dashboard/DashboardPage'
import { JobDetailPage } from './features/jobs/JobDetailPage'
import { JobsPage } from './features/jobs/JobsPage'
import { ApplicationDetailPage } from './features/applications/ApplicationDetailPage'
import { ApplicationsPage } from './features/applications/ApplicationsPage'
import { CandidateDetailPage } from './features/candidates/CandidateDetailPage'
import { CandidatesPage } from './features/candidates/CandidatesPage'
import { CandidateImportPage } from './features/import/CandidateImportPage'
import { AssistantPage } from './features/chat/AssistantPage'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="jobs" element={<JobsPage />} />
              <Route path="jobs/:id" element={<JobDetailPage />} />
              <Route path="candidates" element={<CandidatesPage />} />
              <Route path="candidates/import" element={<CandidateImportPage />} />
              <Route path="candidates/:id" element={<CandidateDetailPage />} />
              <Route path="applications" element={<ApplicationsPage />} />
              <Route path="applications/:id" element={<ApplicationDetailPage />} />
              <Route path="assistant" element={<AssistantPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
