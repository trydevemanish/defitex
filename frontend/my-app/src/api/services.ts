import { apiRequest } from './client'
import type {
  Application,
  ActionProposal,
  AuthResponse,
  Candidate,
  CandidateImportSummary,
  ChatResponse,
  HiringStage,
  Job,
  JobStatus,
  Paginated,
  User,
} from '../types/api'

type DataResponse<T> = { data: T }

export const authApi = {
  login: (email: string, password: string) =>
    apiRequest<DataResponse<AuthResponse>>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (name: string, email: string, password: string) =>
    apiRequest<DataResponse<AuthResponse>>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  me: () => apiRequest<DataResponse<User>>('/auth/me'),
}

export interface JobInput {
  title: string
  department: string
  location?: string | null
  description?: string | null
  status?: JobStatus
}

export const jobsApi = {
  list: () => apiRequest<DataResponse<Job[]>>('/jobs'),
  get: (id: string) => apiRequest<DataResponse<Job>>(`/jobs/${encodeURIComponent(id)}`),
  create: (input: JobInput) =>
    apiRequest<DataResponse<Job>>('/jobs', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: Partial<JobInput>) =>
    apiRequest<DataResponse<Job>>(`/jobs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  delete: (id: string) =>
    apiRequest<void>(`/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}

export interface CandidateInput {
  name: string
  email: string
  phone?: string | null
  skills?: string[] | null
  experience?: number | null
  currentCompany?: string | null
  noticePeriodDays?: number | null
  availabilityDate?: string | null
}

export const candidatesApi = {
  list: (page = 1, limit = 20, q = '') => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (q) query.set('q', q)
    return apiRequest<Paginated<Candidate>>(`/candidates?${query}`)
  },
  get: (id: string) =>
    apiRequest<DataResponse<Candidate>>(`/candidates/${encodeURIComponent(id)}`),
  create: (input: CandidateInput) =>
    apiRequest<DataResponse<Candidate>>('/candidates', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  update: (id: string, input: Partial<CandidateInput>) =>
    apiRequest<DataResponse<Candidate>>(`/candidates/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  delete: (id: string) =>
    apiRequest<void>(`/candidates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  importCsv: (file: File) => {
    const body = new FormData()
    body.append('file', file)
    return apiRequest<DataResponse<CandidateImportSummary>>('/candidates/import', {
      method: 'POST',
      body,
    })
  },
}

export interface ApplicationInput {
  candidateId: string
  jobId: string
}

export const applicationsApi = {
  list: (page = 1, limit = 20, jobId = '', stage = '') => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (jobId) query.set('jobId', jobId)
    if (stage) query.set('stage', stage)
    return apiRequest<Paginated<Application>>(`/applications?${query}`)
  },
  get: (id: string) =>
    apiRequest<DataResponse<Application>>(`/applications/${encodeURIComponent(id)}`),
  create: (input: ApplicationInput) =>
    apiRequest<DataResponse<Application>>('/applications', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateStage: (id: string, newStage: HiringStage, note?: string) =>
    apiRequest<DataResponse<Application>>(`/applications/${encodeURIComponent(id)}/stage`, {
      method: 'PATCH',
      body: JSON.stringify({ newStage, note }),
    }),
}

export const chatApi = {
  send: (message: string) =>
    apiRequest<DataResponse<ChatResponse>>('/chat', {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
}

export const actionsApi = {
  pending: () => apiRequest<DataResponse<ActionProposal[]>>('/actions/pending'),
  approve: (id: string) =>
    apiRequest<DataResponse<ActionProposal>>(`/actions/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
    }),
  reject: (id: string) =>
    apiRequest<DataResponse<ActionProposal>>(`/actions/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
    }),
}
