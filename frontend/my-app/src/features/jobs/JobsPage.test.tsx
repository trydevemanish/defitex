import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client'
import { jobsApi } from '../../api/services'
import type { Job } from '../../types/api'
import { JobsPage } from './JobsPage'

vi.mock('../../api/services', () => ({
  jobsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ user: { id: 'recruiter-1', role: 'RECRUITER' } }),
}))

const job: Job = {
  id: 'job-1',
  title: 'Product Designer',
  department: 'Design',
  location: 'Remote',
  description: 'Design product experiences.',
  status: 'OPEN',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('JobsPage', () => {
  beforeEach(() => {
    vi.mocked(jobsApi.list).mockReset()
    vi.mocked(jobsApi.create).mockReset()
    vi.mocked(jobsApi.update).mockReset()
    vi.mocked(jobsApi.delete).mockReset()
  })

  it('shows loading state, renders API data, and creates a job', async () => {
    vi.mocked(jobsApi.list).mockResolvedValue({ data: [job] })
    vi.mocked(jobsApi.create).mockResolvedValue({ data: job })
    const user = userEvent.setup()
    render(<MemoryRouter><JobsPage /></MemoryRouter>)

    expect(screen.getByText('Loading jobs…')).toBeInTheDocument()
    expect(await screen.findByText('Product Designer')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /new job/i }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Job title'), 'Backend Engineer')
    await user.type(within(dialog).getByLabelText('Department'), 'Engineering')
    await user.click(within(dialog).getByRole('button', { name: 'Create job' }))

    await waitFor(() => expect(jobsApi.create).toHaveBeenCalledWith({
      title: 'Backend Engineer',
      department: 'Engineering',
      location: null,
      description: null,
      status: 'DRAFT',
    }))
    expect(await screen.findByRole('status')).toHaveTextContent('Job created.')
  })

  it('displays API errors and can retry', async () => {
    vi.mocked(jobsApi.list)
      .mockRejectedValueOnce(new ApiError('Service unavailable', 503))
      .mockResolvedValueOnce({ data: [] })
    render(<MemoryRouter><JobsPage /></MemoryRouter>)

    expect(await screen.findByRole('alert')).toHaveTextContent('Service unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument()
  })
})
