# TalentDesk Recruitment Management

TalentDesk is an MVP recruitment management application with a React dashboard, an Express API, a SQLite database managed by Prisma, and an AI assistant for read-only recruiting questions and approval-gated updates.

## Features

- JWT login, registration, and role-based API access (`ADMIN`, `RECRUITER`, `VIEWER`).
- Job and candidate CRUD APIs and dashboard pages.
- CSV candidate import with field normalization, row-level errors, and duplicate detection.
- Applications linked to candidates and jobs, with validated stage transitions and stage history.
- PDF, DOCX, and TXT upload; text extraction, chunking, and embedding persistence.
- Semantic policy search and a Groq-powered assistant with read-only recruitment tools and document citations.
- Safe assistant proposals for application-stage, candidate, and job updates. A different authorized user must approve a proposal before any data is changed.
- Audit logs for approved assistant actions.

## Tech stack

- Frontend: React, TypeScript, Vite, Tailwind CSS, React Router.
- Backend: Node.js, Express, TypeScript, Zod.
- Database: SQLite and Prisma.
- Authentication: bcrypt password hashes and JWT.
- AI: Groq chat completions and OpenAI embeddings.
- Tests: Vitest, Supertest, and React Testing Library.

Use Node.js 20.19+ (or 22.12+) and npm. The backend and frontend have separate package manifests and lockfiles.

## Architecture

The frontend sends JSON and multipart requests to `/api` using shared API services. During development, Vite proxies `/api` to the backend. Express routes apply authentication and role checks, validate inputs with Zod, and call feature-specific services. Prisma is the persistence layer.

Backend feature code lives under `backend/src/modules`:

- `auth`: registration, login, and current-user lookup.
- `jobs`, `candidates`, `applications`: recruiting CRUD and stage history.
- `documents`: upload validation, text extraction, chunking, embeddings, and document management.
- `knowledge`: embedding-based semantic retrieval.
- `chat`: Groq configuration, tool definitions, and assistant orchestration.
- `actions`: safe-action proposals, approvals/rejections, and transactional execution.

Frontend pages and API service functions live under `frontend/my-app/src/features` and `frontend/my-app/src/api`.

## Database relationships

- A candidate and a job each have many applications. A unique constraint on `(candidateId, jobId)` prevents duplicate applications.
- Each application owns its current hiring stage and has ordered `ApplicationStageHistory` records. Candidate/job deletion is restricted while applications reference them.
- A document has many chunks; deleting the document cascades to its chunks.
- Users are referenced by document uploads, stage changes, audit logs, and action proposals. These relations restrict deletion while records refer to the user.
- An action proposal stores a typed action, target ID, current-value snapshot, proposed values, proposer, reviewer, and status. Since a proposal can target different record models, approval rechecks the target and snapshot before executing it.

The Prisma schema is `backend/prisma/schema.prisma`. This MVP uses `prisma db push` rather than checked-in SQL migration files.

## Installation and configuration

From the repository root, install the two projects:

```powershell
npm ci --prefix backend
npm ci --prefix frontend/my-app
```

Create local environment files:

```powershell
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
if (-not (Test-Path frontend\my-app\.env)) { Copy-Item frontend\my-app\.env.example frontend\my-app\.env }
```

Edit `backend/.env` with a random `JWT_SECRET` of at least 32 bytes and provider keys. For example, generate a secret with `openssl rand -base64 32`. Never commit `.env` files or real credentials.

### Backend environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | API port; defaults to `4000`. |
| `DATABASE_URL` | SQLite URL; the example `file:./dev.db` is relative to the backend directory. |
| `JWT_SECRET` | Required signing secret, at least 32 bytes. |
| `OPENAI_API_KEY` | Required for document/query embeddings and semantic policy search. |
| `OPENAI_EMBEDDING_MODEL` | Embedding model; ingestion and search must use the same model. |
| `RAG_SIMILARITY_THRESHOLD` | Optional cosine-similarity cutoff between `0` and `1`; defaults to `0.35`. |
| `DOCUMENT_UPLOAD_DIR` | Document storage directory, relative to `backend` unless absolute. Defaults to `uploads`. |
| `GROQ_API_KEY` | Required for chatbot requests. |
| `GROQ_MODEL` | Optional Groq model ID; the example is `openai/gpt-oss-20b`. Check model availability and account quota/pricing in GroqCloud. |

Database questions use Groq. Document uploads and policy retrieval also require the OpenAI embedding key; a Groq key alone is not sufficient for RAG.

### Frontend environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | API base path; defaults to `/api`. |
| `VITE_BACKEND_PROXY_TARGET` | Development-only Vite proxy target; defaults to `http://localhost:4000`. |

For production, serve the frontend and API on the same origin or configure a reverse proxy for `/api`.

## Database setup

After configuring `backend/.env`, generate and validate the Prisma client/schema and apply the schema:

```powershell
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:validate
npm --prefix backend run prisma:push
```

`prisma:push` applies the current schema to the database selected by `DATABASE_URL`. Back up data before applying schema changes to a database with valuable data.

New self-registered accounts receive the `VIEWER` role. Promote a trusted account to `RECRUITER` or `ADMIN` through a controlled administrative/database procedure; there is no public role-management API.

## Start the application

Run each command in a separate terminal from the repository root:

```powershell
npm --prefix backend run dev
```

```powershell
npm --prefix frontend/my-app run dev
```

Open the Vite URL printed in the frontend terminal (normally `http://localhost:5173`). The Vite development server proxies API requests to the configured backend target.

## Tests and checks

```powershell
npm --prefix backend test
npm --prefix backend run build
npm --prefix backend run prisma:validate
npm --prefix frontend/my-app test
npm --prefix frontend/my-app run build
npm --prefix frontend/my-app run lint
```

The backend test script pushes the schema to `backend/test.db`; it does not use the development database URL.

## API examples

### Login

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "recruiter@example.com",
  "password": "replace-with-a-password"
}
```

Use the returned `accessToken` as `Authorization: Bearer <token>` on protected endpoints.

### Create a job

```http
POST /api/jobs
Authorization: Bearer <token>
Content-Type: application/json

{
  "title": "Backend Engineer",
  "department": "Engineering",
  "location": "Remote",
  "status": "OPEN"
}
```

### Import candidates

`POST /api/candidates/import` accepts multipart form data with a `file` field containing a `.csv` file. The response includes imported, duplicate, and failed-row counts and row-numbered validation errors.

### Upload a policy document

`POST /api/documents/upload` accepts multipart form data with a `file` field containing a PDF, DOCX, or TXT file. The upload is processed synchronously and returns document metadata and stored chunks when successful.

### Ask the assistant

```http
POST /api/chat
Authorization: Bearer <token>
Content-Type: application/json

{
  "message": "What is the minimum experience for a backend developer?"
}
```

Responses include the assistant message, source metadata where retrieved, and any pending action proposals. Each chat request is independent; conversation history is not persisted.

### Review a safe-action proposal

```http
GET /api/actions/pending
Authorization: Bearer <reviewer-token>
```

```http
POST /api/actions/<proposal-id>/approve
Authorization: Bearer <different-authorized-user-token>
```

Or reject with `POST /api/actions/<proposal-id>/reject`. An approved action is revalidated and executed in a database transaction; its response status becomes `EXECUTED`. Rejected actions do not modify recruiting records.

API errors use a consistent envelope such as:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": []
  }
}
```

## AI and RAG workflow

Document text is extracted, split into overlapping ordered chunks, embedded, and stored with the embedding model identifier. A policy question is embedded using the same model; the knowledge service calculates cosine similarity against stored vectors, applies the configured threshold, and returns matching text with document/page metadata. Groq can call this retrieval tool and uses server-assigned source markers in its answer. The retrieval implementation is an in-process linear scan suited to a small SQLite dataset.

Groq also has a limited set of read-only database tools for candidates, jobs, and applications. Tool arguments are validated on the server; the model cannot execute SQL or write directly to recruitment records.

For requested changes, Groq may create a pending proposal only. The proposer cannot approve it. A different authenticated Admin or Recruiter must approve it; the server verifies permissions, target existence, current values, and stage-transition validity at approval time. The update, application stage history (when applicable), audit log, and `EXECUTED` status are committed together.

## Known limitations

- SQLite retrieval scans stored embeddings in application code. It is intended for a small dataset, not high-volume vector search.
- Document processing and embedding calls run synchronously in the upload request. Uploads are limited in size and extracted chunk count; large-scale processing would need background jobs.
- Chat requests do not retain multi-turn history. Provider availability, model access, rate limits, and cost depend on configured accounts.
- Embeddings use OpenAI, while chat uses Groq. Separate credentials are needed for policy-document RAG.
- Development uses Vite's same-origin proxy. A production deployment with different frontend/API origins needs a reverse proxy or an explicit CORS policy.
- Browser authentication tokens are held in `sessionStorage`; keep the frontend protected against script injection and use HTTPS outside local development.
- The project has no public role-management workflow, rate limiter, or separate production health/observability service.
