import { ArrowLeft, BriefcaseBusiness, CalendarDays, Mail, Phone, UserRound } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { candidatesApi } from '../../api/services'
import { EmptyState, ErrorState, LoadingState } from '../../components/Feedback'
import type { Candidate } from '../../types/api'
import { label } from '../../utils/format'

export function CandidateDetailPage() {
  const { id = '' } = useParams()
  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setCandidate((await candidatesApi.get(id)).data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load this candidate.')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  if (loading) return <LoadingState label="Loading candidate details…" />
  if (error || !candidate) return <ErrorState message={error ?? 'Candidate not found.'} onRetry={() => void load()} />

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/candidates" className="mb-6 inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-indigo-700"><ArrowLeft className="h-4 w-4" />Back to candidates</Link>
      <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
        <section className="panel p-6 sm:p-7">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-sky-50 text-sky-700"><UserRound className="h-6 w-6" /></div>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-950">{candidate.name}</h1>
          <div className="mt-4 space-y-3 text-sm text-slate-600">
            <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" />{candidate.email}</p>
            {candidate.phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{candidate.phone}</p>}
            {candidate.currentCompany && <p className="flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 text-slate-400" />{candidate.currentCompany}</p>}
            <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-slate-400" />{candidate.experience == null ? 'Experience not specified' : `${candidate.experience} years experience`}</p>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5">
            <div><p className="text-[11px] text-slate-400">Notice period</p><p className="mt-1 text-sm font-medium text-slate-800">{candidate.noticePeriodDays == null ? 'Not specified' : `${candidate.noticePeriodDays} days`}</p></div>
            <div><p className="text-[11px] text-slate-400">Available from</p><p className="mt-1 text-sm font-medium text-slate-800">{candidate.availabilityDate ? new Date(candidate.availabilityDate).toLocaleDateString() : 'Not specified'}</p></div>
          </div>
          <div className="mt-6 border-t border-slate-100 pt-5">
            <h2 className="text-xs font-semibold text-slate-800">Skills</h2>
            <div className="mt-3 flex flex-wrap gap-2">{candidate.skills?.length ? candidate.skills.map((skill) => <span key={skill} className="badge badge-indigo">{skill}</span>) : <span className="text-xs text-slate-400">No skills added</span>}</div>
          </div>
        </section>
        <section className="panel p-6 sm:p-7">
          <div className="mb-5 flex items-center justify-between">
            <div><h2 className="section-title">Applications</h2><p className="mt-1 text-xs text-slate-500">Roles this candidate has applied to</p></div>
            <span className="badge badge-slate">{candidate.applications?.length ?? 0}</span>
          </div>
          {!candidate.applications?.length ? <EmptyState title="No applications yet" description="Applications for this candidate will appear here." /> : (
            <div className="space-y-3">
              {candidate.applications.map((application) => (
                <Link key={application.id} to={`/applications/${application.id}`} className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 p-4 transition hover:border-indigo-200 hover:bg-indigo-50/40">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{application.job?.title ?? 'Job'}</p><p className="mt-1 text-xs text-slate-500">{application.job?.department ?? ''} · Applied {new Date(application.appliedAt).toLocaleDateString()}</p></div>
                  <span className="badge badge-indigo">{label(application.currentStage)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
