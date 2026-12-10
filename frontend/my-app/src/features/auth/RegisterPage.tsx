import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { authApi } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { AuthPage } from './AuthPage'

export function RegisterPage() {
  const { user, setAuthenticated, isLoading } = useAuth()
  const navigate = useNavigate()
  const [name, setName] = useState('')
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
      const { data } = await authApi.register(name, email, password)
      setAuthenticated(data)
      navigate('/', { replace: true })
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Unable to create your account right now.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthPage
      title="Create your account"
      subtitle="Set up your profile to view the recruitment workspace."
      onSubmit={submit}
      isSubmitting={isSubmitting}
      error={error}
      footer={<>Already have an account? <Link className="font-semibold text-indigo-700 hover:text-indigo-800" to="/login">Sign in</Link></>}
    >
      <label className="form-label">
        Full name
        <input
          className="form-input"
          autoComplete="name"
          required
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Your name"
        />
      </label>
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
        Password <span className="font-normal text-slate-400">(at least 12 characters)</span>
        <input
          className="form-input"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={72}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Create a secure password"
        />
      </label>
      <p className="rounded-xl border border-amber-100 bg-amber-50 px-3.5 py-3 text-xs leading-5 text-amber-800">
        New accounts start with read-only access. An administrator can assign a recruiter role.
      </p>
    </AuthPage>
  )
}
