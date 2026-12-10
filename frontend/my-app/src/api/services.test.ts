import { afterEach, describe, expect, it, vi } from 'vitest'
import { applicationsApi, authApi, candidatesApi, jobsApi } from './services'

function jsonResponse(data: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('API service functions', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends bearer tokens and handles job CRUD requests', async () => {
    sessionStorage.setItem('accessToken', 'test-access-token')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [] }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'job-1' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'job-1' } }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'job-1' } }))
      .mockResolvedValueOnce(jsonResponse(null, 204))
    vi.stubGlobal('fetch', fetchMock)

    await jobsApi.list()
    await jobsApi.get('job-1')
    await jobsApi.create({ title: 'Engineer', department: 'Engineering' })
    await jobsApi.update('job-1', { status: 'OPEN' })
    await jobsApi.delete('job-1')

    expect(fetchMock.mock.calls.map(([url, options]) => [url, options?.method ?? 'GET'])).toEqual([
      ['/api/jobs', 'GET'],
      ['/api/jobs/job-1', 'GET'],
      ['/api/jobs', 'POST'],
      ['/api/jobs/job-1', 'PATCH'],
      ['/api/jobs/job-1', 'DELETE'],
    ])
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer test-access-token')
  })

  it('integrates candidate pagination, application filters, and stage update requests', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: [], pagination: { page: 2, limit: 10, total: 0, totalPages: 0 } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'application-1' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'candidate-1' } }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'candidate-1' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'candidate-1' } }))
      .mockResolvedValueOnce(jsonResponse(null, 204))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'application-1' } }, 201))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'application-1' } }))
    vi.stubGlobal('fetch', fetchMock)

    await candidatesApi.list(2, 10, 'Alex Smith')
    await applicationsApi.list(1, 10, 'job 1', 'SCREENING')
    await applicationsApi.updateStage('application-1', 'INTERVIEW', 'Passed review')
    await candidatesApi.create({ name: 'Alex Smith', email: 'alex@example.com' })
    await candidatesApi.get('candidate-1')
    await candidatesApi.update('candidate-1', { phone: '+15555550123' })
    await candidatesApi.delete('candidate-1')
    await applicationsApi.create({ candidateId: 'candidate-1', jobId: 'job-1' })
    await applicationsApi.get('application-1')

    expect(fetchMock.mock.calls[0][0]).toBe('/api/candidates?page=2&limit=10&q=Alex+Smith')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/applications?page=1&limit=10&jobId=job+1&stage=SCREENING')
    expect(JSON.parse(fetchMock.mock.calls[2][1].body as string)).toEqual({
      newStage: 'INTERVIEW',
      note: 'Passed review',
    })
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options?.method ?? 'GET']).slice(3)).toEqual([
      ['/api/candidates', 'POST'],
      ['/api/candidates/candidate-1', 'GET'],
      ['/api/candidates/candidate-1', 'PATCH'],
      ['/api/candidates/candidate-1', 'DELETE'],
      ['/api/applications', 'POST'],
      ['/api/applications/application-1', 'GET'],
    ])
  })

  it('uploads CSV as multipart form data and does not override the browser boundary', async () => {
    const file = new File(['name,email\nAlex,alex@example.com'], 'people.csv', { type: 'text/csv' })
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: { totalRows: 1 } }))
    vi.stubGlobal('fetch', fetchMock)

    await candidatesApi.importCsv(file)

    const [, options] = fetchMock.mock.calls[0]
    expect(fetchMock.mock.calls[0][0]).toBe('/api/candidates/import')
    expect(options.body).toBeInstanceOf(FormData)
    expect((options.body as FormData).get('file')).toBe(file)
    expect(new Headers(options.headers).has('Content-Type')).toBe(false)
  })

  it('preserves useful API error details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      error: { code: 'CONFLICT', message: 'Already exists' },
    }, 409)))

    await expect(jobsApi.list()).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'Already exists',
    })
  })

  it('uses the auth endpoints', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ data: { accessToken: 'token' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { accessToken: 'token' } }))
      .mockResolvedValueOnce(jsonResponse({ data: { id: 'user-1' } }))
    vi.stubGlobal('fetch', fetchMock)

    await authApi.login('recruiter@example.com', 'password')
    await authApi.register('Recruiter', 'recruiter@example.com', 'password')
    await authApi.me()

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/login',
      '/api/auth/register',
      '/api/auth/me',
    ])
  })
})
