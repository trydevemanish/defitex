export type UserRole = 'ADMIN' | 'RECRUITER' | 'VIEWER'
export type JobStatus = 'DRAFT' | 'OPEN' | 'ON_HOLD' | 'CLOSED'
export type HiringStage =
  | 'APPLIED'
  | 'SCREENING'
  | 'INTERVIEW'
  | 'OFFER'
  | 'HIRED'
  | 'REJECTED'
  | 'WITHDRAWN'

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
  createdAt: string
}

export interface Job {
  id: string
  title: string
  department: string
  location: string | null
  description: string | null
  status: JobStatus
  createdAt: string
  updatedAt: string
  _count?: { applications: number }
}

export interface Candidate {
  id: string
  name: string
  email: string
  phone: string | null
  skills: string[] | null
  experience: number | null
  currentCompany: string | null
  noticePeriodDays: number | null
  availabilityDate: string | null
  createdAt: string
  updatedAt: string
  applications?: Application[]
}

export interface ApplicationStageHistory {
  id: string
  previousStage: HiringStage | null
  newStage: HiringStage
  changedById: string
  note: string | null
  createdAt: string
}

export interface Application {
  id: string
  candidateId: string
  jobId: string
  currentStage: HiringStage
  appliedAt: string
  updatedAt: string
  candidate?: Candidate
  job?: Job
  stageHistory?: ApplicationStageHistory[]
}

export interface Paginated<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface CandidateImportSummary {
  totalRows: number
  successfullyImported: number
  skippedDuplicates: number
  failedRows: number
  duplicateDetails: Array<{
    row: number
    email: string
    source: 'csv' | 'database'
  }>
  validationErrors: Array<{
    row: number
    field: string
    message: string
  }>
}

export interface AuthResponse {
  user: User
  accessToken: string
  tokenType: 'Bearer'
  expiresIn: number
}
