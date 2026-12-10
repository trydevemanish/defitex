import { AlertCircle, CheckCircle2, FileSpreadsheet, FileUp, LoaderCircle, RotateCcw, Upload } from 'lucide-react'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { candidatesApi } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { EmptyState, InlineMessage, PageHeader } from '../../components/Feedback'
import type { CandidateImportSummary } from '../../types/api'

export function CandidateImportPage() {
  const { user } = useAuth()
  const [file, setFile] = useState<File | null>(null)
  const [summary, setSummary] = useState<CandidateImportSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  if (user?.role === 'VIEWER') {
    return <InlineMessage message="Candidate imports require recruiter or administrator access." kind="error" />
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null)
    setSummary(null)
    setError(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) {
      setError('Choose a CSV file to upload.')
      return
    }
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Select a file with the .csv extension.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The CSV file must be smaller than 5 MB.')
      return
    }

    setUploading(true)
    setError(null)
    setSummary(null)
    try {
      const { data } = await candidatesApi.importCsv(file)
      setSummary(data)
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'The CSV import could not be completed.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <PageHeader eyebrow="Candidate data" title="Import candidates" description="Upload a CSV and review every imported, duplicate, or invalid row." />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.7fr)]">
        <section className="panel p-5 sm:p-7">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><FileSpreadsheet className="h-5 w-5" /></span>
            <div><h2 className="section-title">Upload a candidate file</h2><p className="mt-1 text-xs text-slate-500">CSV format · up to 5 MB · maximum 5,000 rows</p></div>
          </div>
          <form onSubmit={submit}>
            <label className="flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-5 py-8 text-center transition hover:border-indigo-300 hover:bg-indigo-50/30">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-indigo-600 shadow-sm"><FileUp className="h-5 w-5" /></span>
              <span className="mt-4 text-sm font-semibold text-slate-800">{file ? file.name : 'Choose a CSV file'}</span>
              <span className="mt-1.5 text-xs text-slate-500">{file ? `${(file.size / 1024).toFixed(1)} KB · Ready to upload` : 'Browse from your computer or drag a file here'}</span>
              <input className="sr-only" type="file" accept=".csv,text/csv" onChange={chooseFile} aria-label="Choose CSV file" />
            </label>
            {error && <div className="mt-4"><InlineMessage message={error} kind="error" /></div>}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] leading-5 text-slate-400">Required columns: candidate name and email. Header aliases are supported.</p>
              <button type="submit" className="btn-primary" disabled={uploading || !file}>
                {uploading ? <><LoaderCircle className="h-4 w-4 animate-spin" />Uploading…</> : <><Upload className="h-4 w-4" />Import candidates</>}
              </button>
            </div>
            {uploading && <p role="status" className="mt-3 text-right text-xs text-slate-500">Uploading and validating your file. This may take a moment.</p>}
          </form>
        </section>

        <aside className="panel p-5 sm:p-6">
          <h2 className="section-title">Before you import</h2>
          <ul className="mt-4 space-y-3 text-xs leading-5 text-slate-600">
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />Include a name and a valid email address for each candidate.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />Phone, company, experience, and notice period are optional.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />Existing and repeated emails are reported as duplicates.</li>
            <li className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />Valid rows can import even when other rows fail. Review all row-level errors below.</li>
          </ul>
          <div className="mt-5 rounded-xl bg-slate-50 p-4">
            <p className="text-[11px] font-semibold text-slate-700">Recognized headers include</p>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">candidate_name / name / full_name · email_address / email · phone_number / phone · experience_years / experience</p>
          </div>
          <Link to="/candidates" className="mt-5 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900">Back to candidates <span aria-hidden>→</span></Link>
        </aside>
      </div>

      {summary && <ImportResults summary={summary} onImportAnother={() => { setFile(null); setSummary(null); setError(null) }} />}
    </>
  )
}

function ImportResults({ summary, onImportAnother }: { summary: CandidateImportSummary; onImportAnother: () => void }) {
  const hasIssues = summary.failedRows > 0 || summary.skippedDuplicates > 0
  return (
    <section className="mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-indigo-600">Import report</p><h2 className="mt-1 text-lg font-semibold text-slate-950">Results</h2></div>
        <button className="btn-secondary" onClick={onImportAnother}><RotateCcw className="h-4 w-4" />Import another file</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Total rows" value={summary.totalRows} tone="slate" />
        <SummaryCard label="Imported" value={summary.successfullyImported} tone="green" />
        <SummaryCard label="Duplicates skipped" value={summary.skippedDuplicates} tone="amber" />
        <SummaryCard label="Failed rows" value={summary.failedRows} tone={summary.failedRows ? 'rose' : 'green'} />
      </div>
      {!hasIssues && <div className="mt-4"><InlineMessage message="All candidate rows were imported successfully." /></div>}

      {summary.duplicateDetails.length > 0 && (
        <div className="panel mt-5 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4"><AlertCircle className="h-4 w-4 text-amber-500" /><h3 className="text-sm font-semibold text-slate-800">Duplicate rows ({summary.duplicateDetails.length})</h3></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-5 py-3">CSV row</th><th className="px-5 py-3">Email</th><th className="px-5 py-3">Duplicate source</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{summary.duplicateDetails.map((duplicate, index) => <tr key={`${duplicate.row}-${duplicate.email}-${index}`}><td className="px-5 py-3 font-medium text-slate-700">{duplicate.row}</td><td className="px-5 py-3 text-slate-600">{duplicate.email}</td><td className="px-5 py-3 text-slate-500">{duplicate.source === 'csv' ? 'Repeated in this file' : 'Already in database'}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}

      {summary.validationErrors.length > 0 && (
        <div className="panel mt-5 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4"><AlertCircle className="h-4 w-4 text-rose-500" /><h3 className="text-sm font-semibold text-slate-800">Validation errors ({summary.validationErrors.length})</h3></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-400"><tr><th className="px-5 py-3">CSV row</th><th className="px-5 py-3">Field</th><th className="px-5 py-3">Issue</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{summary.validationErrors.map((issue, index) => <tr key={`${issue.row}-${issue.field}-${index}`}><td className="px-5 py-3 font-semibold text-rose-700">{issue.row}</td><td className="px-5 py-3 text-slate-600">{issue.field}</td><td className="px-5 py-3 text-slate-600">{issue.message}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
      {!summary.validationErrors.length && summary.failedRows > 0 && <div className="panel mt-5 p-5"><EmptyState title="Failed rows need attention" description="The API reported failed rows but did not return row-level validation details." /></div>}
      {summary.failedRows > 0 && <p className="mt-3 flex items-center gap-2 text-xs text-rose-700"><AlertCircle className="h-4 w-4" />Failed rows are not hidden; review the row details above before importing again.</p>}
      {!summary.failedRows && summary.successfullyImported > 0 && <p className="mt-4 flex items-center gap-2 text-xs text-emerald-700"><CheckCircle2 className="h-4 w-4" />Your valid candidate records are now available in the candidates list.</p>}
    </section>
  )
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: 'slate' | 'green' | 'amber' | 'rose' }) {
  const palette = {
    slate: 'text-slate-900 bg-slate-50',
    green: 'text-emerald-700 bg-emerald-50',
    amber: 'text-amber-700 bg-amber-50',
    rose: 'text-rose-700 bg-rose-50',
  }[tone]
  return <div className="panel p-4"><p className="text-[11px] text-slate-500">{label}</p><p className={`mt-3 inline-flex min-w-9 items-center justify-center rounded-lg px-2.5 py-1 text-xl font-semibold ${palette}`}>{value}</p></div>
}
