import { useState, type FormEvent } from 'react'
import type { CandidateInput } from '../../api/services'
import type { Candidate } from '../../types/api'
import { InlineMessage, Modal } from '../../components/Feedback'

export function CandidateForm({
  candidate,
  onClose,
  onSave,
}: {
  candidate?: Candidate
  onClose: () => void
  onSave: (input: CandidateInput) => Promise<void>
}) {
  const [name, setName] = useState(candidate?.name ?? '')
  const [email, setEmail] = useState(candidate?.email ?? '')
  const [phone, setPhone] = useState(candidate?.phone ?? '')
  const [skills, setSkills] = useState(candidate?.skills?.join(', ') ?? '')
  const [experience, setExperience] = useState(candidate?.experience?.toString() ?? '')
  const [currentCompany, setCurrentCompany] = useState(candidate?.currentCompany ?? '')
  const [noticePeriodDays, setNoticePeriodDays] = useState(candidate?.noticePeriodDays?.toString() ?? '')
  const [availabilityDate, setAvailabilityDate] = useState(candidate?.availabilityDate?.slice(0, 10) ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        skills: skills.trim() ? skills.split(',').map((skill) => skill.trim()).filter(Boolean) : null,
        experience: experience === '' ? null : Number(experience),
        currentCompany: currentCompany.trim() || null,
        noticePeriodDays: noticePeriodDays === '' ? null : Number(noticePeriodDays),
        availabilityDate: availabilityDate ? new Date(`${availabilityDate}T00:00:00.000Z`).toISOString() : null,
      })
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save this candidate.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title={candidate ? 'Edit candidate' : 'Add a candidate'} description="Candidate details stay connected to every application." onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="form-label">Full name<input className="form-input" required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} placeholder="Candidate name" /></label>
          <label className="form-label">Email<input className="form-input" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" /></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="form-label">Phone<input className="form-input" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Optional" /></label>
          <label className="form-label">Current company<input className="form-input" value={currentCompany} onChange={(event) => setCurrentCompany(event.target.value)} placeholder="Optional" /></label>
        </div>
        <label className="form-label">Skills <span className="font-normal text-slate-400">(comma separated)</span><input className="form-input" value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="React, TypeScript, Product design" /></label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="form-label">Experience (years)<input className="form-input" type="number" step="0.1" min="0" value={experience} onChange={(event) => setExperience(event.target.value)} placeholder="e.g. 4" /></label>
          <label className="form-label">Notice (days)<input className="form-input" type="number" step="1" min="0" value={noticePeriodDays} onChange={(event) => setNoticePeriodDays(event.target.value)} placeholder="Optional" /></label>
          <label className="form-label">Available from<input className="form-input" type="date" value={availabilityDate} onChange={(event) => setAvailabilityDate(event.target.value)} /></label>
        </div>
        {error && <InlineMessage message={error} kind="error" />}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : candidate ? 'Save changes' : 'Add candidate'}</button>
        </div>
      </form>
    </Modal>
  )
}
