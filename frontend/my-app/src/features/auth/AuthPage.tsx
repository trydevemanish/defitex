import { ArrowRight, BriefcaseBusiness, LockKeyhole } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { InlineMessage } from '../../components/Feedback'

export function AuthPage({
  title,
  subtitle,
  onSubmit,
  isSubmitting,
  error,
  footer,
  children,
}: {
  title: string
  subtitle: string
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  isSubmitting: boolean
  error: string | null
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1fr_0.9fr]">
      <section className="relative hidden overflow-hidden bg-[#10152e] p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div className="absolute -left-28 -top-32 h-96 w-96 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="absolute -bottom-40 -right-24 h-[460px] w-[460px] rounded-full bg-cyan-400/10 blur-3xl" />
        <Link to="/login" className="relative flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-500">
            <BriefcaseBusiness className="h-5 w-5" />
          </span>
          <span className="text-sm font-bold tracking-tight">TalentDesk</span>
        </Link>
        <div className="relative max-w-xl">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-indigo-100">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            A clearer view of your hiring pipeline
          </div>
          <h1 className="text-4xl font-semibold leading-[1.14] tracking-tight xl:text-5xl">
            Great teams start with <span className="text-indigo-300">better hiring.</span>
          </h1>
          <p className="mt-5 max-w-md text-sm leading-6 text-slate-300">
            Keep jobs, candidates, and hiring decisions connected in one thoughtful workspace.
          </p>
        </div>
        <p className="relative text-xs text-slate-400">Recruitment, with a little more clarity.</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-[410px]">
          <Link to="/login" className="mb-10 flex items-center gap-2 text-sm font-bold text-slate-900 lg:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-600 text-white">
              <BriefcaseBusiness className="h-4 w-4" />
            </span>
            TalentDesk
          </Link>
          <div className="mb-8">
            <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
              <LockKeyhole className="h-5 w-5" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">{subtitle}</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            {children}
            {error && <InlineMessage message={error} kind="error" />}
            <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
              {isSubmitting ? 'Please wait…' : title}
              {!isSubmitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>
          <div className="mt-6 text-center text-sm text-slate-500">{footer}</div>
          <p className="mt-8 text-center text-[11px] leading-5 text-slate-400">
            Your session is stored only for this browser tab.
          </p>
        </div>
      </section>
    </div>
  )
}
