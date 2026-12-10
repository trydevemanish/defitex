import { ArrowLeft, BriefcaseBusiness, CalendarDays, MapPin } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { jobsApi } from '../../api/services'
import { ApiError } from '../../api/client'
import { ErrorState, LoadingState } from '../../components/Feedback'
import type { Job } from '../../types/api'
import { label } from '../../utils/format'

export function JobDetailPage() {
  const { id = '' } = useParams()
  const [job, setJob] = useState<Job | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await jobsApi.get(id)
      setJob(result.data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load this job.')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  if (loading) return <LoadingState label="Loading job details…" />
  if (error || !job) return <ErrorState message={error ?? 'Job not found.'} onRetry={() => void load()} />

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/jobs" className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-indigo-700"><ArrowLeft className="h-4 w-4" />Back to jobs</Link>
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-100 bg-gradient-to-r from-indigo-50/70 to-white p-6 sm:p-8">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-100 text-indigo-700"><BriefcaseBusiness className="h-5 w-5" /></span>
          <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
            <div><p className="text-xs font-semibold text-indigo-700">{job.department}</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">{job.title}</h1></div>
            <span className="badge badge-slate">{label(job.status)}</span>
          </div>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{job.location || 'Location not specified'}</span>
            <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />Created {new Date(job.createdAt).toLocaleDateString()}</span>
            <span>{job._count?.applications ?? 0} applications</span>
          </div>
        </div>
        <div className="p-6 sm:p-8">
          <h2 className="section-title">Role overview</h2>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-600">{job.description || 'No description has been added for this role.'}</p>
        </div>
      </section>
    </div>
  )
}
