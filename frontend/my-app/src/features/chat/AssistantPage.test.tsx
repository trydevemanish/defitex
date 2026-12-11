import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionsApi, chatApi } from '../../api/services'
import type { ActionProposal, ChatResponse } from '../../types/api'
import { AssistantPage } from './AssistantPage'

const mocks = vi.hoisted(() => ({
  user: { id: 'reviewer-1', role: 'ADMIN' as 'ADMIN' | 'RECRUITER' },
  pending: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  send: vi.fn(),
}))

vi.mock('../../api/services', () => ({
  actionsApi: {
    pending: mocks.pending,
    approve: mocks.approve,
    reject: mocks.reject,
  },
  chatApi: { send: mocks.send },
}))
vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ user: mocks.user }),
}))

const proposal: ActionProposal = {
  id: 'proposal-1',
  action: 'UPDATE_APPLICATION_STAGE',
  targetId: 'application-1',
  currentValues: { currentStage: 'SCREENING' },
  proposedValues: { proposedStage: 'INTERVIEW' },
  status: 'PENDING_APPROVAL',
  proposedById: 'requester-1',
  proposedBy: { id: 'requester-1', name: 'Requester' },
  createdAt: '2026-01-01T00:00:00.000Z',
  reviewedById: null,
  reviewedAt: null,
}

const chatResponse: ChatResponse = {
  message: 'I created a proposal. Another recruiter must approve it.',
  sources: [],
  proposals: [proposal],
  metadata: { toolsUsed: ['propose_application_stage_change'] },
}

describe('AssistantPage', () => {
  beforeEach(() => {
    mocks.user = { id: 'reviewer-1', role: 'ADMIN' }
    mocks.pending.mockReset().mockResolvedValue({ data: [proposal] })
    mocks.approve.mockReset().mockResolvedValue({
      data: { ...proposal, status: 'EXECUTED', reviewedById: 'reviewer-1' },
    })
    mocks.reject.mockReset().mockResolvedValue({
      data: { ...proposal, status: 'REJECTED', reviewedById: 'reviewer-1' },
    })
    mocks.send.mockReset().mockResolvedValue({ data: chatResponse })
  })

  it('shows proposed values and displays execution status after approval', async () => {
    const user = userEvent.setup()
    render(<AssistantPage />)

    await screen.findByText('Awaiting approval')
    await user.type(screen.getByLabelText('Message the assistant'), 'Move application to interview')
    await user.click(screen.getByRole('button', { name: 'Send' }))

    expect(chatApi.send).toHaveBeenCalledWith('Move application to interview')
    expect(await screen.findByText(chatResponse.message)).toBeInTheDocument()
    expect(screen.getAllByText('SCREENING').length).toBeGreaterThan(0)
    expect(screen.getAllByText('INTERVIEW').length).toBeGreaterThan(0)
    const approveButtons = await screen.findAllByRole('button', { name: 'Approve and execute' })
    await user.click(approveButtons[0]!)

    await waitFor(() => expect(actionsApi.approve).toHaveBeenCalledWith(proposal.id))
    expect(await screen.findAllByText('Executed')).toHaveLength(2)
    expect(screen.getByRole('status')).toHaveTextContent('The approved change was executed and recorded.')
  })

  it('does not allow the proposing user to approve their own proposal', async () => {
    mocks.user = { id: 'requester-1', role: 'RECRUITER' }
    render(<AssistantPage />)

    const approve = await screen.findByRole('button', { name: 'Approve and execute' })
    expect(approve).toBeDisabled()
    expect(screen.getByText('A different authorized user must approve.')).toBeInTheDocument()
    expect(actionsApi.approve).not.toHaveBeenCalled()
  })

  it('shows assistant errors without hiding pending approvals', async () => {
    mocks.send.mockRejectedValue(new Error('Provider unavailable'))
    render(<AssistantPage />)
    fireEvent.change(await screen.findByLabelText('Message the assistant'), {
      target: { value: 'What is the hiring policy?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant could not answer right now.')
    expect(await screen.findByText('Awaiting approval')).toBeInTheDocument()
  })
})
