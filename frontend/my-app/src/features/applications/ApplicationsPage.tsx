import { ChevronLeft, ChevronRight, Filter, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { applicationsApi, jobsApi } from '../../api/services'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/Feedback'
import type { Application, HiringStage, Job, Paginated } from '../../types/api'
import { label } from '../../utils/format'

const stages: HiringStage[] = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN']
const pageSize = 10

export function ApplicationsPage() {
  const [result, setResult] = useState<Paginated<Application> | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [jobId, setJobId] = useState('')
  const [stage, setStage] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadJobs = useCallback(async () => {
    try {
      setJobs((await jobsApi.list()).data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load jobs for filtering.')
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setResult(await applicationsApi.list(page, pageSize, jobId, stage))
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load applications.')
    } finally {
      setLoading(false)
    }
  }, [page, jobId, stage])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadJobs() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadJobs])
  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  return (
    <>
      <PageHeader eyebrow="Hiring pipeline" title="Applications" description="Follow candidate progress across your open roles." />
      <section className="panel mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500"><Filter className="h-4 w-4" />Filters</div>
        <select className="form-input sm:w-64" value={jobId} onChange={(event) => { setJobId(event.target.value); setPage(1) }} aria-label="Filter by job">
          <option value="">All jobs</option>{jobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}
        </select>
        <select className="form-input sm:w-48" value={stage} onChange={(event) => { setStage(event.target.value); setPage(1) }} aria-label="Filter by stage">
          <option value="">All stages</option>{stages.map((value) => <option key={value} value={value}>{label(value)}</option>)}
        </select>
        <span className="ml-auto whitespace-nowrap text-xs text-slate-400">{result?.pagination.total ?? 0} result{result?.pagination.total === 1 ? '' : 's'}</span>
      </section>

      {loading ? <LoadingState label="Loading applications…" /> : error ? <ErrorState message={error} onRetry={() => void load()} /> : !result?.data.length ? (
        <EmptyState title="No applications found" description={jobId || stage ? 'Adjust your filters to see more results.' : 'Applications will appear here as candidates apply for jobs.'} icon />
      ) : (
        <>
          <div className="panel overflow-hidden">
            <div className="hidden grid-cols-[minmax(190px,1fr)_minmax(180px,1fr)_1fr_150px_120px] gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 md:grid">
              <span>Candidate</span><span>Job</span><span>Applied</span><span>Stage</span><span>Details</span>
            </div>
            <div className="divide-y divide-slate-100">
              {result.data.map((application) => (
                <div key={application.id} className="grid gap-3 px-5 py-4 hover:bg-slate-50/70 md:grid-cols-[minmax(190px,1fr)_minmax(180px,1fr)_1fr_150px_120px] md:items-center md:gap-4">
                  <Link to={`/candidates/${application.candidateId}`} className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-800 hover:text-indigo-700">{application.candidate?.name ?? 'Candidate'}</span><span className="mt-1 block truncate text-[11px] text-slate-400">{application.candidate?.email}</span></Link>
                  <Link to={`/jobs/${application.jobId}`} className="min-w-0"><span className="block truncate text-xs font-medium text-slate-700 hover:text-indigo-700">{application.job?.title ?? 'Job'}</span><span className="mt-1 block text-[11px] text-slate-400">{application.job?.department}</span></Link>
                  <span className="text-xs text-slate-500">{new Date(application.appliedAt).toLocaleDateString()}</span>
                  <span><span className={`badge ${application.currentStage === 'HIRED' ? 'badge-green' : application.currentStage === 'REJECTED' ? 'badge-rose' : 'badge-indigo'}`}>{label(application.currentStage)}</span></span>
                  <Link to={`/applications/${application.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900"><Search className="h-3.5 w-3.5" />View application</Link>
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
    </>
  )
}
