import { Bot, Check, Clock3, Send, ShieldCheck, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../../api/client'
import { actionsApi, chatApi } from '../../api/services'
import { useAuth } from '../../auth/useAuth'
import { EmptyState, InlineMessage, LoadingState, PageHeader } from '../../components/Feedback'
import type { ActionProposal, ActionProposalStatus, ChatResponse } from '../../types/api'

interface ConversationEntry {
  id: string
  question: string
  response?: ChatResponse
  error?: string
  loading?: boolean
}

function actionLabel(action: ActionProposal['action']) {
  if (action === 'UPDATE_APPLICATION_STAGE') return 'Move application stage'
  if (action === 'UPDATE_CANDIDATE') return 'Update candidate'
  return 'Update job'
}

function fieldLabel(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (character) => character.toUpperCase())
}

function valueLabel(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function statusLabel(status: ActionProposalStatus) {
  if (status === 'PENDING_APPROVAL') return 'Awaiting approval'
  if (status === 'EXECUTED') return 'Executed'
  if (status === 'REJECTED') return 'Rejected'
  return 'Stale — target changed'
}

export function AssistantPage() {
  const { user } = useAuth()
  const [question, setQuestion] = useState('')
  const [entries, setEntries] = useState<ConversationEntry[]>([])
  const [pending, setPending] = useState<ActionProposal[]>([])
  const [reviewed, setReviewed] = useState<Record<string, ActionProposal>>({})
  const [pendingLoading, setPendingLoading] = useState(true)
  const [pendingError, setPendingError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [recentReviewed, setRecentReviewed] = useState<ActionProposal[]>([])
  const [actionNotice, setActionNotice] = useState<{ message: string; kind: 'success' | 'error' } | null>(null)

  const loadPending = useCallback(async () => {
    setPendingLoading(true)
    setPendingError(null)
    try {
      setPending((await actionsApi.pending()).data)
    } catch (reason) {
      setPendingError(reason instanceof ApiError ? reason.message : 'Could not load pending actions.')
    } finally {
      setPendingLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user?.role === 'VIEWER') return
    const timer = window.setTimeout(() => { void loadPending() }, 0)
    return () => window.clearTimeout(timer)
  }, [loadPending, user?.role])

  async function sendQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = question.trim()
    if (!message || sending) return

    const id = crypto.randomUUID()
    setQuestion('')
    setSending(true)
    setActionNotice(null)
    setEntries((current) => [...current, { id, question: message, loading: true }])
    try {
      const response = (await chatApi.send(message)).data
      setEntries((current) => current.map((entry) =>
        entry.id === id ? { id, question: message, response } : entry,
      ))
      if (response.proposals.length) await loadPending()
    } catch (reason) {
      const message = reason instanceof ApiError ? reason.message : 'The assistant could not answer right now.'
      setEntries((current) => current.map((entry) =>
        entry.id === id ? { id, question: entry.question, error: message } : entry,
      ))
    } finally {
      setSending(false)
    }
  }

  async function review(proposal: ActionProposal, decision: 'approve' | 'reject') {
    setReviewingId(proposal.id)
    setActionNotice(null)
    try {
      const result = decision === 'approve'
        ? await actionsApi.approve(proposal.id)
        : await actionsApi.reject(proposal.id)
      setReviewed((current) => ({ ...current, [proposal.id]: result.data }))
      setPending((current) => current.filter(({ id }) => id !== proposal.id))
      const notice = decision === 'approve'
        ? 'The approved change was executed and recorded.'
        : 'The proposal was rejected; no recruitment data was changed.'
      setRecentReviewed((current) => [result.data, ...current.filter(({ id }) => id !== proposal.id)])
      setActionNotice({ message: notice, kind: 'success' })
    } catch (reason) {
      const message = reason instanceof ApiError ? reason.message : 'The action could not be reviewed.'
      if (reason instanceof ApiError && reason.code === 'STALE_PROPOSAL') {
        setReviewed((current) => ({
          ...current,
          [proposal.id]: {
            ...proposal,
            status: 'STALE',
            reviewedById: user?.id ?? null,
            reviewedAt: new Date().toISOString(),
          },
        }))
        const staleProposal: ActionProposal = {
          ...proposal,
          status: 'STALE',
          reviewedById: user?.id ?? null,
          reviewedAt: new Date().toISOString(),
        }
        setRecentReviewed((current) => [staleProposal, ...current.filter(({ id }) => id !== proposal.id)])
        await loadPending()
      }
      setActionNotice({ message, kind: 'error' })
    } finally {
      setReviewingId(null)
    }
  }

  function renderProposal(proposal: ActionProposal) {
    const current = reviewed[proposal.id] ?? proposal
    const isPending = current.status === 'PENDING_APPROVAL'
    const isSelf = current.proposedById === user?.id
    const changes = current.action === 'UPDATE_APPLICATION_STAGE'
      ? [{
          field: 'stage',
          currentValue: current.currentValues.currentStage,
          proposedValue: current.proposedValues.proposedStage,
        }]
      : Object.keys(current.proposedValues).map((field) => ({
          field,
          currentValue: current.currentValues[field],
          proposedValue: current.proposedValues[field],
        }))
    return (
      <article key={proposal.id} className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">{actionLabel(current.action)}</p>
            <p className="mt-1 break-all text-xs text-slate-500">Record: {current.targetId}</p>
            <p className="mt-1 text-xs text-slate-500">Proposed by {current.proposedBy.name}</p>
          </div>
          <span className={`badge ${current.status === 'EXECUTED' ? 'badge-green' : current.status === 'PENDING_APPROVAL' ? 'badge-indigo' : 'badge-rose'}`}>
            {statusLabel(current.status)}
          </span>
        </div>
        <dl className="mt-4 divide-y divide-indigo-100 rounded-lg bg-white/80 px-3">
          {changes.map(({ field, currentValue, proposedValue }) => (
            <div key={field} className="grid gap-1 py-2 sm:grid-cols-[130px_1fr_1fr] sm:gap-3">
              <dt className="text-xs font-medium text-slate-500">{fieldLabel(field)}</dt>
              <dd className="break-words text-xs text-slate-600"><span className="mr-1 text-slate-400 sm:hidden">Current:</span>{valueLabel(currentValue)}</dd>
              <dd className="break-words text-xs font-semibold text-slate-800"><span className="mr-1 text-slate-400 sm:hidden">Proposed:</span>{valueLabel(proposedValue)}</dd>
            </div>
          ))}
        </dl>
        {isPending && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              className="btn-primary"
              disabled={isSelf || reviewingId === current.id}
              onClick={() => void review(current, 'approve')}
              title={isSelf ? 'A different authorized user must approve this proposal.' : undefined}
            >
              <Check className="h-4 w-4" />{reviewingId === current.id ? 'Reviewing…' : 'Approve and execute'}
            </button>
            <button
              className="btn-secondary"
              disabled={reviewingId === current.id}
              onClick={() => void review(current, 'reject')}
            >
              <X className="h-4 w-4" />Reject
            </button>
            {isSelf && <span className="text-xs text-amber-700">A different authorized user must approve.</span>}
          </div>
        )}
      </article>
    )
  }

  if (user?.role === 'VIEWER') {
    return (
      <>
        <PageHeader eyebrow="AI assistant" title="Recruitment assistant" description="Ask questions about recruitment records and uploaded policies." />
        <InlineMessage kind="error" message="Assistant actions are available to administrators and recruiters only." />
      </>
    )
  }

  return (
    <>
      <PageHeader
        eyebrow="AI assistant"
        title="Recruitment assistant"
        description="Ask about live recruitment records or request a change. The assistant can only propose updates; a different authorized user must approve them."
      />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(360px,1fr)]">
        <section className="panel flex min-h-[620px] flex-col overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-50 text-indigo-700"><Bot className="h-5 w-5" /></span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Assistant chat</h2>
              <p className="text-xs text-slate-500">Each message is sent as a separate request.</p>
            </div>
          </div>
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {entries.length === 0 ? (
              <EmptyState title="How can I help?" description="Ask about candidates, jobs, application stages, or recruitment policies. You can also request an update for approval." icon />
            ) : entries.map((entry) => (
              <div key={entry.id} className="space-y-3">
                <div className="ml-auto flex max-w-[90%] items-start gap-2 rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-3 text-sm text-white">
                  <UserRound className="mt-0.5 h-4 w-4 shrink-0" /><p className="whitespace-pre-wrap">{entry.question}</p>
                </div>
                {entry.loading ? (
                  <div className="max-w-[90%]"><LoadingState label="Checking records and documents…" /></div>
                ) : entry.error ? (
                  <InlineMessage kind="error" message={entry.error} />
                ) : entry.response && (
                  <div className="max-w-[95%] space-y-3 rounded-2xl rounded-tl-sm border border-slate-200 bg-white p-4">
                    <div className="flex items-start gap-2 text-sm leading-6 text-slate-700">
                      <Bot className="mt-1 h-4 w-4 shrink-0 text-indigo-600" />
                      <p className="whitespace-pre-wrap">{entry.response.message}</p>
                    </div>
                    {entry.response.sources.length > 0 && (
                      <div className="border-t border-slate-100 pt-3">
                        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Document sources</p>
                        {entry.response.sources.map((source) => (
                          <p key={source.chunkId} className="text-xs text-slate-600">
                            [{source.citationId}] {source.documentName}{source.pageNumber === null ? '' : ` · Page ${source.pageNumber}`}
                          </p>
                        ))}
                      </div>
                    )}
                    {entry.response.proposals.map(renderProposal)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={sendQuestion} className="flex items-end gap-3 border-t border-slate-100 bg-slate-50/70 p-4">
            <label className="sr-only" htmlFor="assistant-question">Message the assistant</label>
            <textarea
              id="assistant-question"
              className="form-input min-h-12 resize-y"
              rows={2}
              maxLength={4000}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask a question or request a change…"
              disabled={sending}
            />
            <button className="btn-primary mb-0.5" type="submit" disabled={sending || !question.trim()}>
              <Send className="h-4 w-4" />Send
            </button>
          </form>
        </section>

        <aside className="space-y-4">
          <section className="panel p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-indigo-600" />
                <h2 className="text-sm font-semibold text-slate-900">Pending approvals</h2>
              </div>
              <span className="badge badge-indigo">{pending.length}</span>
            </div>
            {actionNotice && <div className="mb-4"><InlineMessage message={actionNotice.message} kind={actionNotice.kind} /></div>}
            {pendingLoading ? <LoadingState label="Loading proposals…" /> : pendingError ? (
              <InlineMessage kind="error" message={pendingError} />
            ) : pending.length === 0 && recentReviewed.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No proposals are awaiting approval.</p>
            ) : (
              <div className="space-y-3">
                {pending.length > 0 && <div className="space-y-3">{pending.map(renderProposal)}</div>}
                {recentReviewed.length > 0 && (
                  <div className="space-y-3">
                    <p className="pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Recently reviewed</p>
                    {recentReviewed.map(renderProposal)}
                  </div>
                )}
              </div>
            )}
          </section>
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-800">
            <Clock3 className="mt-0.5 h-4 w-4 shrink-0" />
            <p>Recruitment data changes only after approval. Proposals are checked again before execution; if the record has changed, the proposal is marked stale.</p>
          </div>
        </aside>
      </div>
    </>
  )
}
