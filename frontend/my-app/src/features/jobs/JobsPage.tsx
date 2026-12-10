import { BriefcaseBusiness, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { jobsApi, type JobInput } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { EmptyState, ErrorState, InlineMessage, LoadingState, PageHeader } from '../../components/Feedback'
import type { Job, JobStatus } from '../../types/api'
import { label } from '../../utils/format'
import { JobForm } from './JobForm'

const statusClass: Record<JobStatus, string> = {
  DRAFT: 'badge badge-slate',
  OPEN: 'badge badge-green',
  ON_HOLD: 'badge badge-amber',
  CLOSED: 'badge badge-rose',
}

export function JobsPage() {
  const { user } = useAuth()
  const canWrite = user?.role === 'ADMIN' || user?.role === 'RECRUITER'
  const canDelete = user?.role === 'ADMIN'
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'ALL' | JobStatus>('ALL')
  const [editing, setEditing] = useState<Job | null | undefined>(undefined)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { data } = await jobsApi.list()
      setJobs(data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load jobs.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const visibleJobs = useMemo(() => jobs.filter((job) => {
    const matchesText = `${job.title} ${job.department} ${job.location ?? ''}`.toLowerCase().includes(query.toLowerCase())
    return matchesText && (filter === 'ALL' || job.status === filter)
  }), [jobs, query, filter])

  async function save(input: JobInput) {
    if (editing) {
      await jobsApi.update(editing.id, input)
      setMessage('Job details updated.')
    } else {
      await jobsApi.create(input)
      setMessage('Job created.')
    }
    await load()
  }

  async function remove(job: Job) {
    if (!window.confirm(`Delete "${job.title}"? This cannot be undone.`)) return
    setMessage(null)
    try {
      await jobsApi.delete(job.id)
      setMessage('Job deleted.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete the job.')
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Talent acquisition"
        title="Jobs"
        description="Manage open roles and keep your hiring plan current."
        action={canWrite ? <button className="btn-primary" onClick={() => setEditing(null)}><Plus className="h-4 w-4" />New job</button> : undefined}
      />
      {message && <div className="mb-5"><InlineMessage message={message} /></div>}
      <section className="panel mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="form-input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, team, or location" aria-label="Search jobs" />
        </label>
        <select className="form-input sm:w-44" value={filter} onChange={(event) => setFilter(event.target.value as 'ALL' | JobStatus)} aria-label="Filter by status">
          <option value="ALL">All statuses</option>
          {(['OPEN', 'DRAFT', 'ON_HOLD', 'CLOSED'] as JobStatus[]).map((status) => <option key={status} value={status}>{label(status)}</option>)}
        </select>
        <span className="whitespace-nowrap px-1 text-xs text-slate-400">{visibleJobs.length} role{visibleJobs.length === 1 ? '' : 's'}</span>
      </section>

      {loading ? <LoadingState label="Loading jobs…" /> : error ? <ErrorState message={error} onRetry={() => void load()} /> : visibleJobs.length === 0 ? (
        <EmptyState title={query || filter !== 'ALL' ? 'No matching jobs' : 'No jobs yet'} description={query || filter !== 'ALL' ? 'Try another search or status filter.' : 'Create your first job to start organizing recruitment.'} icon />
      ) : (
        <div className="panel overflow-hidden">
          <div className="hidden grid-cols-[minmax(240px,1.5fr)_1fr_1fr_120px_112px] gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:grid">
            <span>Job title</span><span>Department</span><span>Location</span><span>Status</span><span>Actions</span>
          </div>
          <div className="divide-y divide-slate-100">
            {visibleJobs.map((job) => (
              <div key={job.id} className="grid gap-3 px-5 py-4 transition hover:bg-slate-50/70 md:grid-cols-[minmax(240px,1.5fr)_1fr_1fr_120px_112px] md:items-center md:gap-4">
                <Link to={`/jobs/${job.id}`} className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><BriefcaseBusiness className="h-4 w-4" /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-800 hover:text-indigo-700">{job.title}</span><span className="mt-1 block text-[11px] text-slate-400">Updated {new Date(job.updatedAt).toLocaleDateString()}</span></span>
                </Link>
                <span className="text-xs text-slate-600"><span className="mr-2 text-[10px] text-slate-400 md:hidden">TEAM</span>{job.department}</span>
                <span className="flex items-center gap-1.5 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5 text-slate-400" />{job.location || 'Not specified'}</span>
                <span><span className={statusClass[job.status]}>{label(job.status)}</span></span>
                <span className="flex items-center gap-1">
                  {canWrite && <button className="icon-button" aria-label={`Edit ${job.title}`} onClick={() => setEditing(job)}><Pencil className="h-4 w-4" /></button>}
                  {canDelete && <button className="icon-button text-rose-600 hover:bg-rose-50" aria-label={`Delete ${job.title}`} onClick={() => void remove(job)}><Trash2 className="h-4 w-4" /></button>}
                  {!canWrite && <span className="text-[11px] text-slate-400">View only</span>}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {editing !== undefined && <JobForm job={editing ?? undefined} onClose={() => setEditing(undefined)} onSave={save} />}
    </>
  )
}
