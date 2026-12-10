import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { authApi } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { AuthPage } from './AuthPage'

export function LoginPage() {
  const { user, setAuthenticated, isLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (isLoading) return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Checking your session…</div>
  if (user) return <Navigate to="/" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setIsSubmitting(true)
    try {
      const { data } = await authApi.login(email, password)
      setAuthenticated(data)
      const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/'
      navigate(from, { replace: true })
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Unable to sign in right now.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthPage
      title="Welcome back"
      subtitle="Sign in to pick up where your hiring work left off."
      onSubmit={submit}
      isSubmitting={isSubmitting}
      error={error}
      footer={<>New to TalentDesk? <Link className="font-semibold text-indigo-700 hover:text-indigo-800" to="/register">Create an account</Link></>}
    >
      <label className="form-label">
        Work email
        <input
          className="form-input"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@company.com"
        />
      </label>
      <label className="form-label">
        Password
        <input
          className="form-input"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Enter your password"
        />
      </label>
    </AuthPage>
  )
}
