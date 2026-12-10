import { useState, type FormEvent } from 'react'
import type { Job, JobStatus } from '../../types/api'
import type { JobInput } from '../../api/services'
import { InlineMessage, Modal } from '../../components/Feedback'
import { label } from '../../utils/format'

const statuses: JobStatus[] = ['DRAFT', 'OPEN', 'ON_HOLD', 'CLOSED']

export function JobForm({
  job,
  onClose,
  onSave,
}: {
  job?: Job
  onClose: () => void
  onSave: (input: JobInput) => Promise<void>
}) {
  const [title, setTitle] = useState(job?.title ?? '')
  const [department, setDepartment] = useState(job?.department ?? '')
  const [location, setLocation] = useState(job?.location ?? '')
  const [description, setDescription] = useState(job?.description ?? '')
  const [status, setStatus] = useState<JobStatus>(job?.status ?? 'DRAFT')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave({
        title: title.trim(),
        department: department.trim(),
        location: location.trim() || null,
        description: description.trim() || null,
        status,
      })
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save this job.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={job ? 'Edit job' : 'Create a job'} description="Keep the role details clear and up to date." onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <label className="form-label">Job title<input className="form-input" required maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Senior Product Designer" /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="form-label">Department<input className="form-input" required maxLength={120} value={department} onChange={(event) => setDepartment(event.target.value)} placeholder="e.g. Product" /></label>
          <label className="form-label">Location<input className="form-input" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="e.g. Remote" /></label>
        </div>
        <label className="form-label">Description<textarea className="form-input min-h-28 resize-y" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Role overview and responsibilities" /></label>
        <label className="form-label">Status<select className="form-input" value={status} onChange={(event) => setStatus(event.target.value as JobStatus)}>{statuses.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label>
        {error && <InlineMessage message={error} kind="error" />}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : job ? 'Save changes' : 'Create job'}</button>
        </div>
      </form>
    </Modal>
  )
}
