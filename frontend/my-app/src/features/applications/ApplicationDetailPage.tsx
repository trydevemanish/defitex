import { ArrowLeft, BriefcaseBusiness, CalendarDays, CircleUserRound, History, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { applicationsApi } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { ErrorState, InlineMessage, LoadingState } from '../../components/Feedback'
import type { Application, HiringStage } from '../../types/api'
import { label } from '../../utils/format'

const stages: HiringStage[] = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN']

export function ApplicationDetailPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const canWrite = user?.role === 'ADMIN' || user?.role === 'RECRUITER'
  const [application, setApplication] = useState<Application | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [newStage, setNewStage] = useState<HiringStage | ''>('')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setApplication((await applicationsApi.get(id)).data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load this application.')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function updateStage() {
    if (!newStage) return
    setSaving(true)
    setError(null)
    setMessage(null)
    try {
      const { data } = await applicationsApi.updateStage(id, newStage, note.trim() || undefined)
      setApplication(data)
      setNewStage('')
      setNote('')
      setMessage(`Application moved to ${label(data.currentStage)}.`)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not update the application stage.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingState label="Loading application details…" />
  if (error && !application) return <ErrorState message={error} onRetry={() => void load()} />
  if (!application) return null

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/applications" className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-indigo-700"><ArrowLeft className="h-4 w-4" />Back to applications</Link>
      <div className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
        <section className="panel p-6 sm:p-7">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600">Application</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{application.candidate?.name ?? 'Candidate'}</h1>
          <Link to={`/candidates/${application.candidateId}`} className="mt-1 inline-block text-xs text-slate-500 hover:text-indigo-700">{application.candidate?.email}</Link>
          <div className="my-6 space-y-3 border-y border-slate-100 py-5 text-sm text-slate-600">
            <Link to={`/jobs/${application.jobId}`} className="flex items-center gap-2 hover:text-indigo-700"><BriefcaseBusiness className="h-4 w-4 text-slate-400" />{application.job?.title ?? 'Job'}</Link>
            <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-slate-400" />Applied {new Date(application.appliedAt).toLocaleDateString()}</p>
            <p>Department: {application.job?.department ?? '—'}</p>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">Current stage</span>
            <span className="badge badge-indigo">{label(application.currentStage)}</span>
          </div>
          {canWrite && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <h2 className="text-sm font-semibold text-slate-800">Move to another stage</h2>
              <p className="mt-1 text-xs leading-5 text-slate-500">The server checks whether this transition is allowed.</p>
              <label className="form-label mt-4">New stage
                <select className="form-input" value={newStage} onChange={(event) => setNewStage(event.target.value as HiringStage | '')}>
                  <option value="">Select a stage</option>
                  {stages.filter((stage) => stage !== application.currentStage).map((stage) => <option key={stage} value={stage}>{label(stage)}</option>)}
                </select>
              </label>
              <label className="form-label mt-3">Note <span className="font-normal text-slate-400">(optional)</span><textarea className="form-input min-h-20" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add context for this decision" /></label>
              <button className="btn-primary mt-4 w-full" disabled={!newStage || saving} onClick={() => void updateStage()}>{saving && <LoaderCircle className="h-4 w-4 animate-spin" />}{saving ? 'Updating…' : 'Update stage'}</button>
            </div>
          )}
          {message && <div className="mt-4"><InlineMessage message={message} /></div>}
          {error && application && <div className="mt-4"><InlineMessage message={error} kind="error" /></div>}
        </section>
        <section className="panel p-6 sm:p-7">
          <div className="mb-6 flex items-start justify-between">
            <div><h2 className="section-title">Stage history</h2><p className="mt-1 text-xs text-slate-500">A record of every hiring-stage update</p></div>
            <History className="h-5 w-5 text-slate-400" />
          </div>
          {!application.stageHistory?.length ? <p className="text-sm text-slate-500">No stage history recorded yet.</p> : (
            <ol className="space-y-0">
              {application.stageHistory.map((entry, index) => (
                <li key={entry.id} className="relative flex gap-4 pb-7 last:pb-0">
                  {index < application.stageHistory!.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-14px)] w-px bg-slate-200" />}
                  <span className={`relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full ${index === 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'}`}><CircleUserRound className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-800">{entry.previousStage ? `${label(entry.previousStage)} → ${label(entry.newStage)}` : `Application ${label(entry.newStage)}`}</p>
                      <time className="text-[11px] text-slate-400">{new Date(entry.createdAt).toLocaleString()}</time>
                    </div>
                    {entry.note && <p className="mt-1.5 text-xs leading-5 text-slate-500">{entry.note}</p>}
                    <p className="mt-1.5 text-[10px] text-slate-400">Updated by {entry.changedById}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  )
}
