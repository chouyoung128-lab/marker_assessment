# DocQueue Architecture

## 1) System Overview

DocQueue is a single Next.js 14 application that combines:

- A browser dashboard for creating and monitoring document-processing jobs.
- Server-side API routes for job lifecycle operations.
- A SQLite database accessed through Prisma ORM.

The architecture is intentionally simple: UI and API live in the same codebase and deploy as one app, while Prisma handles data access and schema management.

## 2) Tech Stack

- Framework: Next.js 14 (App Router)
- Language: TypeScript
- UI: React + Tailwind CSS
- API: Next.js Route Handlers (`src/app/api`)
- ORM: Prisma
- Database: SQLite
- Testing (configured): Jest + ts-jest

## 3) Repository Structure

```text
docqueue-candidate/
  src/
    app/
      api/
        jobs/
          route.ts               # GET list, POST create
          [id]/
            route.ts             # GET/PUT/DELETE single job
            claim/route.ts       # claim pending job
            transition/route.ts  # move job to new status
        stats/
          route.ts               # dashboard aggregates
      components/
        CreateJobForm.tsx        # create job UI
        JobTable.tsx             # paginated/polling job list UI
        StatsCards.tsx           # status counters UI
      globals.css
      layout.tsx
      page.tsx                   # dashboard page composition
    lib/
      prisma.ts                  # shared Prisma client singleton
  prisma/
    schema.prisma                # data model
    seed.ts                      # seed script
    migrations/                  # migration SQL artifacts
  README.md
  package.json
  tsconfig.json
  next.config.js
  tailwind.config.js
  postcss.config.js
  jest.config.js
```

## 4) Runtime Components

### Frontend (Dashboard)

The dashboard is rendered from `src/app/page.tsx`, which composes:

- `StatsCards`: fetches aggregate counts from `/api/stats`.
- `CreateJobForm`: submits new jobs to `/api/jobs`.
- `JobTable`: fetches paginated jobs from `/api/jobs` and displays status, assignee, creation date, and errors.

### Backend (API Routes)

Route handlers in `src/app/api` provide the backend contract:

- `GET /api/jobs`: list jobs (supports `page`, `pageSize`, `status`).
- `POST /api/jobs`: create a new job.
- `GET /api/jobs/:id`: fetch a job by id.
- `PUT /api/jobs/:id`: update mutable fields on a job.
- `DELETE /api/jobs/:id`: delete a job.
- `POST /api/jobs/:id/claim`: atomically claim a pending job for a worker.
- `POST /api/jobs/:id/transition`: move job state (`pending|running|completed|failed`) and set status-related fields.
- `GET /api/stats`: aggregate counts and recent failures for dashboard cards.

### Data Layer

`src/lib/prisma.ts` exports a shared Prisma client singleton to avoid creating many connections during local development hot reload.

All API handlers use this client and map request input to Prisma queries/mutations.

## 5) Data Model

The core entity is `Job` in `prisma/schema.prisma`.

Key fields:

- Identity & metadata: `id`, `title`, `description`, `documentUrl`
- Lifecycle state: `status` (`pending`, `running`, `completed`, `failed`)
- Assignment: `claimedBy`, `claimedAt`
- Completion/failure: `completedAt`, `errorMessage`
- Auditing: `createdAt`, `updatedAt`

Indexes:

- `@@index([status])` for status filtering
- `@@index([createdAt])` for recency-based listing

## 6) End-to-End Data Flow

### A) Dashboard Load

1. Browser loads `/`.
2. `StatsCards` requests `/api/stats`.
3. `JobTable` requests `/api/jobs?page=1&pageSize=10`.
4. API reads from SQLite through Prisma and returns JSON.
5. UI renders counts and table rows.

### B) Create Job

1. User submits form in `CreateJobForm`.
2. UI sends `POST /api/jobs` with title/description/document URL.
3. API writes a new `Job` (default status `pending`).
4. UI refreshes list/state.

### C) Claim Job

1. Worker sends `POST /api/jobs/:id/claim` with `workerId`.
2. API validates the job exists and is `pending`.
3. API updates job to `running`, sets `claimedBy` and `claimedAt`.

### D) Transition Job

1. Worker sends `POST /api/jobs/:id/transition` with next `status`.
2. API validates status is in allowed set.
3. API updates state and conditional fields:
   - `completed` sets `completedAt`
   - `failed` may set `errorMessage`

## 7) Configuration and Environment

### Environment Variables

- `DATABASE_URL` (from `.env`), default example: `file:./dev.db`

### Build / Run Scripts (`package.json`)

- `npm run dev`: start development server
- `npm run build`: production build
- `npm run start`: run production server
- `npm run lint`: lint project
- `npm test`, `npm run test:watch`: run Jest

### TypeScript and Imports

- `tsconfig.json` enables strict TypeScript checks and `@/*` path alias.

## 8) Operational Notes

- Prisma migrations live under `prisma/migrations` and define schema evolution.
- `.next/` and `node_modules/` are generated artifacts and not source-of-truth architecture.
- SQLite is suitable for local/dev simplicity; scaling to multi-instance production would usually require migrating to a networked database.

## 9) Testing Status

Jest is configured (`jest.config.js`), but there are currently no first-party tests in the repository matching the configured test pattern. Critical paths to test next:

- Job creation validation and persistence
- Claim endpoint concurrency/availability rules
- Transition endpoint status validation and side effects
- Pagination/filter behavior in `/api/jobs`
- Dashboard stats aggregation correctness

## 10) Current Architectural Characteristics

Strengths:

- Fast local setup and minimal moving parts
- Clear route-based API boundaries
- Straightforward Prisma data model

Known tradeoffs:

- UI and backend are tightly coupled in one deployable
- Limited explicit domain/service layer between routes and ORM
- No eventing/queue worker process yet beyond API-driven state transitions
- SQLite limits horizontal scaling and concurrent write throughput
