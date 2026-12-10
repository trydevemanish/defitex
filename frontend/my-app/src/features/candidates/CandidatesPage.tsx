import { ChevronLeft, ChevronRight, Mail, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { candidatesApi, type CandidateInput } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { EmptyState, ErrorState, InlineMessage, LoadingState, PageHeader } from '../../components/Feedback'
import type { Candidate, Paginated } from '../../types/api'
import { CandidateForm } from './CandidateForm'

const pageSize = 10

export function CandidatesPage() {
  const { user } = useAuth()
  const canWrite = user?.role === 'ADMIN' || user?.role === 'RECRUITER'
  const canDelete = user?.role === 'ADMIN'
  const [result, setResult] = useState<Paginated<Candidate> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Candidate | null | undefined>(undefined)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [query])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setResult(await candidatesApi.list(page, pageSize, debouncedQuery))
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load candidates.')
    } finally {
      setLoading(false)
    }
  }, [page, debouncedQuery])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  async function save(input: CandidateInput) {
    if (editing) {
      await candidatesApi.update(editing.id, input)
      setMessage('Candidate details updated.')
    } else {
      await candidatesApi.create(input)
      setMessage('Candidate added.')
    }
    await load()
  }

  async function remove(candidate: Candidate) {
    if (!window.confirm(`Delete ${candidate.name}? This cannot be undone.`)) return
    setMessage(null)
    try {
      await candidatesApi.delete(candidate.id)
      setMessage('Candidate deleted.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete the candidate.')
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Talent pool"
        title="Candidates"
        description="Find and manage candidate profiles across your hiring pipeline."
        action={<>
          {canWrite && <Link className="btn-secondary" to="/candidates/import"><Upload className="h-4 w-4" />Import CSV</Link>}
          {canWrite && <button className="btn-primary" onClick={() => setEditing(null)}><Plus className="h-4 w-4" />Add candidate</button>}
        </>}
      />
      {message && <div className="mb-5"><InlineMessage message={message} /></div>}
      <section className="panel mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="form-input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, email, or company" aria-label="Search candidates" />
        </label>
        <span className="whitespace-nowrap px-1 text-xs text-slate-400">{result?.pagination.total ?? 0} candidate{result?.pagination.total === 1 ? '' : 's'}</span>
      </section>

      {loading ? <LoadingState label="Loading candidates…" /> : error ? <ErrorState message={error} onRetry={() => void load()} /> : !result?.data.length ? (
        <EmptyState title={debouncedQuery ? 'No matching candidates' : 'No candidates yet'} description={debouncedQuery ? 'Try another name, email, or company.' : 'Add a candidate or import a CSV to build your talent pool.'} icon />
      ) : (
        <>
          <div className="panel overflow-hidden">
            <div className="hidden grid-cols-[minmax(220px,1.3fr)_1fr_1.2fr_110px_100px] gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:grid">
              <span>Candidate</span><span>Experience</span><span>Skills</span><span>Company</span><span>Actions</span>
            </div>
            <div className="divide-y divide-slate-100">
              {result.data.map((candidate) => (
                <div key={candidate.id} className="grid gap-3 px-5 py-4 hover:bg-slate-50/70 md:grid-cols-[minmax(220px,1.3fr)_1fr_1.2fr_110px_100px] md:items-center md:gap-4">
                  <Link to={`/candidates/${candidate.id}`} className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-50 text-xs font-bold text-sky-700">{initials(candidate.name)}</span>
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-800 hover:text-indigo-700">{candidate.name}</span><span className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-400"><Mail className="h-3 w-3" />{candidate.email}</span></span>
                  </Link>
                  <span className="text-xs text-slate-600">{candidate.experience == null ? 'Not specified' : `${candidate.experience} years`}{candidate.currentCompany ? <span className="mt-1 block text-[11px] text-slate-400">{candidate.currentCompany}</span> : null}</span>
                  <span className="flex flex-wrap gap-1.5">{candidate.skills?.length ? candidate.skills.slice(0, 3).map((skill) => <span key={skill} className="badge badge-slate">{skill}</span>) : <span className="text-xs text-slate-400">No skills added</span>}{(candidate.skills?.length ?? 0) > 3 && <span className="text-[11px] text-slate-400">+{candidate.skills!.length - 3}</span>}</span>
                  <span className="text-xs text-slate-600">{candidate.currentCompany ?? 'Company not specified'}</span>
                  <span className="flex items-center gap-1">
                    {canWrite && <button className="icon-button" aria-label={`Edit ${candidate.name}`} onClick={() => setEditing(candidate)}><Pencil className="h-4 w-4" /></button>}
                    {canDelete && <button className="icon-button text-rose-600 hover:bg-rose-50" aria-label={`Delete ${candidate.name}`} onClick={() => void remove(candidate)}><Trash2 className="h-4 w-4" /></button>}
                  </span>
                </div>
              ))}
            </div>
          </div>
          {result.pagination.totalPages > 1 && <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
            <span>Page {result.pagination.page} of {result.pagination.totalPages}</span>
            <div className="flex gap-2">
              <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft className="h-4 w-4" />Previous</button>
              <button className="btn-secondary" disabled={page >= result.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next<ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>}
        </>
      )}
      {editing !== undefined && <CandidateForm candidate={editing ?? undefined} onClose={() => setEditing(undefined)} onSave={save} />}
    </>
  )
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
}
