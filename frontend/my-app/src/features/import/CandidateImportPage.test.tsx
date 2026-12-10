import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { candidatesApi } from '../../api/services'
import type { CandidateImportSummary } from '../../types/api'
import { CandidateImportPage } from './CandidateImportPage'

vi.mock('../../api/services', () => ({
  candidatesApi: {
    importCsv: vi.fn(),
  },
}))

vi.mock('../../auth/useAuth', () => ({
  useAuth: () => ({ user: { id: 'recruiter-1', role: 'RECRUITER' } }),
}))

const summary: CandidateImportSummary = {
  totalRows: 3,
  successfullyImported: 1,
  skippedDuplicates: 1,
  failedRows: 1,
  duplicateDetails: [{ row: 4, email: 'alex@example.com', source: 'csv' }],
  validationErrors: [{ row: 3, field: 'experience', message: 'Must be a valid number' }],
}

describe('CandidateImportPage', () => {
  beforeEach(() => vi.mocked(candidatesApi.importCsv).mockReset())

  it('uploads the selected CSV and displays the complete partial-success report', async () => {
    vi.mocked(candidatesApi.importCsv).mockResolvedValue({ data: summary })
    const user = userEvent.setup()
    render(<MemoryRouter><CandidateImportPage /></MemoryRouter>)
    const file = new File(['name,email\nAlex,alex@example.com'], 'candidates.csv', { type: 'text/csv' })
    await user.upload(screen.getByLabelText('Choose CSV file'), file)
    expect(screen.getByText('candidates.csv')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /import candidates/i }))

    expect(candidatesApi.importCsv).toHaveBeenCalledWith(file)
    expect(await screen.findByText('Validation errors (1)')).toBeInTheDocument()
    expect(screen.getByText('Failed rows')).toBeInTheDocument()
    expect(screen.getByText('Duplicate rows (1)')).toBeInTheDocument()
    expect(screen.getByText('Must be a valid number')).toBeInTheDocument()
    expect(screen.getByText('4', { selector: 'td' })).toBeInTheDocument()
  })

  it('shows client-side upload validation errors', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><CandidateImportPage /></MemoryRouter>)
    const file = new File(['not csv'], 'candidates.txt', { type: 'text/plain' })
    Object.defineProperty(screen.getByLabelText('Choose CSV file'), 'files', {
      configurable: true,
      value: [file],
    })
    screen.getByLabelText('Choose CSV file').dispatchEvent(new Event('change', { bubbles: true }))
    await user.click(screen.getByRole('button', { name: /import candidates/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Select a file with the .csv extension.')
    expect(candidatesApi.importCsv).not.toHaveBeenCalled()
  })
})
