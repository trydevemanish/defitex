import { ArrowDownRight, ArrowUpRight, BriefcaseBusiness, Users, Workflow } from 'lucide-react'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { applicationsApi, candidatesApi, jobsApi } from '../../api/services'
import { ApiError } from '../../api/client'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/Feedback'
import type { Application, HiringStage, Job } from '../../types/api'

const stages: HiringStage[] = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED', 'WITHDRAWN']
const stageColors: Record<HiringStage, string> = {
  APPLIED: 'bg-indigo-500',
  SCREENING: 'bg-sky-500',
  INTERVIEW: 'bg-violet-500',
  OFFER: 'bg-amber-500',
  HIRED: 'bg-emerald-500',
  REJECTED: 'bg-rose-500',
  WITHDRAWN: 'bg-slate-400',
}

export function DashboardPage() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [candidateTotal, setCandidateTotal] = useState(0)
  const [applications, setApplications] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [jobResponse, candidatesResponse, firstApplications] = await Promise.all([
        jobsApi.list(),
        candidatesApi.list(1, 1),
        applicationsApi.list(1, 100),
      ])
      const pages = Array.from(
        { length: Math.max(0, firstApplications.pagination.totalPages - 1) },
        (_, index) => index + 2,
      )
      const remaining = await Promise.all(pages.map((page) => applicationsApi.list(page, 100)))
      setJobs(jobResponse.data)
      setCandidateTotal(candidatesResponse.pagination.total)
      setApplications([
        ...firstApplications.data,
        ...remaining.flatMap((page) => page.data),
      ])
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Could not load the dashboard.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const stageCounts = stages.map((stage) => ({
    stage,
    count: applications.filter((application) => application.currentStage === stage).length,
  }))
  const maxStageCount = Math.max(1, ...stageCounts.map(({ count }) => count))

  return (
    <>
      <PageHeader
        eyebrow="Your workspace"
        title="Hiring at a glance"
        description="A live snapshot of your roles, candidates, and hiring pipeline."
        action={<span className="badge badge-green"><span className="status-dot" />Live data</span>}
      />
      {loading ? <LoadingState label="Gathering recruitment stats…" /> : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <>
          <section aria-label="Recruitment statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard label="Total jobs" value={jobs.length} icon={<BriefcaseBusiness className="h-5 w-5" />} detail={`${jobs.filter((job) => job.status === 'OPEN').length} currently open`} tone="indigo" />
            <StatCard label="Total candidates" value={candidateTotal} icon={<Users className="h-5 w-5" />} detail="Across your talent pool" tone="blue" />
            <StatCard label="Applications" value={applications.length} icon={<Workflow className="h-5 w-5" />} detail={`${applications.filter((app) => app.currentStage === 'INTERVIEW').length} in interview`} tone="violet" />
          </section>

          <section className="mt-6 grid gap-5 xl:grid-cols-[1.4fr_0.8fr]">
            <div className="panel p-5 sm:p-6">
              <div className="mb-6 flex items-start justify-between">
                <div>
                  <h2 className="section-title">Hiring pipeline</h2>
                  <p className="mt-1 text-xs text-slate-500">Applications grouped by current stage</p>
                </div>
                <Link to="/applications" className="text-xs font-semibold text-indigo-700 hover:text-indigo-900">View all <span aria-hidden>→</span></Link>
              </div>
              {applications.length === 0 ? (
                <EmptyState title="Your pipeline is ready" description="Create an application to see candidates move through hiring stages." />
              ) : (
                <div className="space-y-4">
                  {stageCounts.map(({ stage, count }) => (
                    <div key={stage} className="grid grid-cols-[92px_1fr_34px] items-center gap-3">
                      <span className="text-[11px] font-medium text-slate-500">{stageLabel(stage)}</span>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${stageColors[stage]} transition-all`} style={{ width: `${(count / maxStageCount) * 100}%` }} />
                      </div>
                      <span className="text-right text-xs font-semibold text-slate-700">{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="panel p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <h2 className="section-title">Open roles</h2>
                  <p className="mt-1 text-xs text-slate-500">Roles accepting applicants</p>
                </div>
                <Link to="/jobs" className="text-xs font-semibold text-indigo-700 hover:text-indigo-900">All jobs</Link>
              </div>
              {jobs.filter((job) => job.status === 'OPEN').length === 0 ? (
                <EmptyState title="No open roles yet" description="Open a job to begin building your pipeline." />
              ) : (
                <div className="divide-y divide-slate-100">
                  {jobs.filter((job) => job.status === 'OPEN').slice(0, 5).map((job) => (
                    <Link key={job.id} to={`/jobs/${job.id}`} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:text-indigo-700">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">{job.title}</p>
                        <p className="mt-1 text-[11px] text-slate-400">{job.department}{job.location ? ` · ${job.location}` : ''}</p>
                      </div>
                      <span className="text-xs font-semibold text-slate-600">{applications.filter((application) => application.jobId === job.id).length} apps</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            <QuickLink to="/candidates" label="Browse candidates" description="Search your candidate database" icon={<Users className="h-4 w-4" />} />
            <QuickLink to="/applications" label="Review applications" description="Keep the hiring process moving" icon={<Workflow className="h-4 w-4" />} />
          </section>
        </>
      )}
    </>
  )
}

function StatCard({ label, value, icon, detail, tone }: {
  label: string
  value: number
  icon: ReactNode
  detail: string
  tone: 'indigo' | 'blue' | 'violet'
}) {
  const colors = {
    indigo: 'bg-indigo-50 text-indigo-700',
    blue: 'bg-sky-50 text-sky-700',
    violet: 'bg-violet-50 text-violet-700',
  }[tone]
  return (
    <div className="panel p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span className={`grid h-9 w-9 place-items-center rounded-xl ${colors}`}>{icon}</span>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-slate-950">{value.toLocaleString()}</p>
      <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500">
        {value ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" /> : <ArrowDownRight className="h-3.5 w-3.5 text-slate-400" />}
        {detail}
      </p>
    </div>
  )
}

function QuickLink({ to, label, description, icon }: { to: string; label: string; description: string; icon: ReactNode }) {
  return (
    <Link to={to} className="panel flex items-center gap-4 p-4 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-800">{label}</span>
        <span className="mt-1 block text-xs text-slate-500">{description}</span>
      </span>
      <span className="text-slate-400" aria-hidden>→</span>
    </Link>
  )
}

function stageLabel(stage: HiringStage) {
  return stage.charAt(0) + stage.slice(1).toLowerCase()
}
