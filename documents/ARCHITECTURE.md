# DocQueue — Architecture Review

This document describes the current architecture of DocQueue, with a focus on **logic and main flow**. It is a snapshot of the system as it exists in the repo today; it does not prescribe fixes or new features.

---

## 1. Overview

DocQueue is a small internal tool for managing document-processing jobs. A user submits a job describing a document, the job enters a queue with status `pending`, a worker claims it (status becomes `running`), and the worker eventually transitions it to `completed` or `failed`. A dashboard renders summary stats and a paginated job table that auto-refreshes.

The system is a single Next.js application: the same process serves the dashboard UI and the API routes that read/write the database.

---

## 2. Tech Stack

| Layer        | Choice                       | Source                |
|--------------|------------------------------|-----------------------|
| Framework    | Next.js 14 (App Router)      | `package.json`        |
| Language     | TypeScript 5                 | `tsconfig.json`       |
| ORM          | Prisma 5                     | `prisma/schema.prisma`|
| Database     | SQLite (`file:./dev.db`)     | `.env.example`        |
| Styling      | Tailwind CSS 3               | `tailwind.config.js`  |
| Testing      | Jest + ts-jest               | `jest.config.js`      |

There is no separate worker process, message broker, or background runner. "Workers" are external HTTP clients that call the claim/transition endpoints.

---

## 3. Directory Layout

```
docqueue-candidate/
├── prisma/
│   ├── schema.prisma          # Job model + SQLite datasource
│   └── seed.ts                # Inserts 10 sample jobs
├── src/
│   ├── lib/
│   │   └── prisma.ts          # Singleton PrismaClient
│   └── app/
│       ├── layout.tsx         # Root HTML shell
│       ├── page.tsx           # Dashboard: StatsCards + CreateJobForm + JobTable
│       ├── globals.css
│       ├── components/
│       │   ├── StatsCards.tsx
│       │   ├── CreateJobForm.tsx
│       │   └── JobTable.tsx
│       └── api/
│           ├── jobs/
│           │   ├── route.ts                 # GET (list), POST (create)
│           │   └── [id]/
│           │       ├── route.ts             # GET, PATCH
│           │       ├── claim/route.ts       # POST claim
│           │       └── transition/route.ts  # POST status transition
│           └── stats/
│               └── route.ts                 # GET counts + recent failures
├── next.config.js
├── tailwind.config.js
├── postcss.config.js
└── jest.config.js
```

---

## 4. Data Model

There is exactly one model. From `prisma/schema.prisma`:

```prisma
model Job {
  id           String    @id @default(cuid())
  title        String
  description  String?
  status       String    @default("pending")  // pending | running | completed | failed
  documentUrl  String?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  claimedBy    String?
  claimedAt    DateTime?
  completedAt  DateTime?
  errorMessage String?

  @@index([status])
  @@index([createdAt])
}
```

Notes on the shape:
- **`status` is a free-form `String`**, not a Prisma `enum`. The four valid values are documented only in a comment and re-asserted in the transition route's `validStatuses` array.
- Two indexes are present: one on `status` (filter queries) and one on `createdAt` (default ordering).
- Worker identity (`claimedBy`) is a plain string — there is no `Worker` table.
- `completedAt` is set on success only; `errorMessage` is set on failure only. There is no field for retry count or attempt history.

---

## 5. Job Lifecycle / State Machine

```
              ┌─────────┐
   create →   │ pending │
              └────┬────┘
                   │  POST /api/jobs/:id/claim
                   │  (sets claimedBy, claimedAt)
                   ▼
              ┌─────────┐
              │ running │
              └────┬────┘
                   │  POST /api/jobs/:id/transition
        ┌──────────┴──────────┐
        │                     │
        ▼                     ▼
 ┌───────────┐         ┌──────────┐
 │ completed │         │  failed  │
 │ (sets     │         │  (sets   │
 │ completedAt)        │ errorMessage)
 └───────────┘         └──────────┘
```

Important properties of the current implementation:
- The **claim route enforces a precondition** (`status === "pending"`) and returns 409 otherwise — this is the only place a state guard exists.
- The **transition route does not enforce any state guard**. It validates that `status` is one of the four allowed values, but it will happily move a `completed` job back to `pending` or skip `running` entirely. The state machine above describes intent, not enforcement.
- `updatedAt` is maintained automatically by Prisma's `@updatedAt`.

---

## 6. API Surface

| Method | Path                              | File                                              | Purpose                                       |
|--------|-----------------------------------|---------------------------------------------------|-----------------------------------------------|
| GET    | `/api/jobs`                       | `src/app/api/jobs/route.ts`                       | Paginated list, optional `status` filter      |
| POST   | `/api/jobs`                       | `src/app/api/jobs/route.ts`                       | Create a job (defaults to `pending`)          |
| GET    | `/api/jobs/:id`                   | `src/app/api/jobs/[id]/route.ts`                  | Fetch a single job                            |
| PATCH  | `/api/jobs/:id`                   | `src/app/api/jobs/[id]/route.ts`                  | Update title / description / documentUrl     |
| POST   | `/api/jobs/:id/claim`             | `src/app/api/jobs/[id]/claim/route.ts`            | Worker claims a `pending` job                 |
| POST   | `/api/jobs/:id/transition`        | `src/app/api/jobs/[id]/transition/route.ts`       | Move a job to `pending`/`running`/`completed`/`failed` |
| GET    | `/api/stats`                      | `src/app/api/stats/route.ts`                      | Status counts + 5 most recent failures        |

Query parameters on `GET /api/jobs`: `page`, `pageSize`, `status`.

Request bodies:
- `POST /api/jobs` → `{ title, description?, documentUrl? }`
- `PATCH /api/jobs/:id` → `{ title?, description?, documentUrl? }`
- `POST /api/jobs/:id/claim` → `{ workerId }`
- `POST /api/jobs/:id/transition` → `{ status, errorMessage? }`

---

## 7. Main Flows

### 7.1 Create a job

1. User fills `CreateJobForm` (title, description, documentUrl) and clicks **Create Job**.
2. Component sends `POST /api/jobs` with a JSON body.
3. Route handler in `src/app/api/jobs/route.ts` calls `prisma.job.create({ data: { title, description, documentUrl } })`. Status is not provided, so the schema default `"pending"` applies.
4. Returns the created job with HTTP 201.
5. Form clears and calls the optional `onCreated` callback (note: in the current dashboard, `onCreated` is not wired up by `page.tsx`).

### 7.2 List jobs (dashboard table)

1. `JobTable` mounts and calls `fetchJobs(page, statusFilter)` from a `useEffect` that depends on `[page, statusFilter]`.
2. A second `useEffect` (mount-only) starts a 5-second `setInterval` that re-calls `fetchJobs(page, statusFilter)`.
3. The route handler builds `where = status ? { status } : {}`, runs `findMany` ordered by `createdAt desc` with `skip: page * pageSize, take: pageSize`, then runs a `count` for the same filter.
4. Returns `{ jobs, pagination: { page, pageSize, total, totalPages } }`.
5. The interval enables near-real-time updates without explicit cache invalidation.

### 7.3 Claim a job (worker → API)

1. Worker calls `POST /api/jobs/:id/claim` with `{ workerId }`.
2. Handler validates `workerId` is present.
3. Handler does `findUnique` to load the job; 404 if missing.
4. Checks `job.status === "pending"`; 409 if not.
5. `prisma.job.update` sets `status: "running"`, `claimedBy: workerId`, `claimedAt: new Date()`.
6. Returns the updated job.

This is a read-then-write sequence with no transaction wrapping, so two workers racing on the same `pending` job can both pass the precondition before either writes. SQLite's serialized writes mitigate but do not eliminate the race window in the application logic.

### 7.4 Transition a job (worker → API)

1. Worker calls `POST /api/jobs/:id/transition` with `{ status, errorMessage? }`.
2. Handler validates `status` against `["pending", "running", "completed", "failed"]`; 400 if invalid.
3. Builds an update payload:
   - Always sets `status`.
   - If `status === "completed"`, sets `completedAt = new Date()`.
   - If `status === "failed"` *and* `errorMessage` is provided, sets `errorMessage`.
4. `prisma.job.update` applies the payload and returns the result.

There is no check that the job exists before update (Prisma will throw and surface a 500), no check on the transition itself (any-to-any is allowed), and no clearing of `errorMessage` when moving back out of `failed`.

### 7.5 Stats (dashboard cards)

1. `StatsCards` mounts and calls `GET /api/stats` once.
2. Handler runs four sequential `count` queries (pending, running, completed, failed), then `findMany` for the five most recent failed jobs ordered by `updatedAt desc`.
3. Returns `{ counts: { pending, running, completed, failed, total }, recentFailures }`.
4. Card renders five tiles plus a "Recent Failures" panel when there are any.

`StatsCards` does **not** poll — it fetches once on mount, while `JobTable` polls every five seconds. Stats can therefore drift relative to the table during a session.

---

## 8. Frontend Data Flow

- `src/app/layout.tsx` is the root server component (HTML shell + Tailwind body classes).
- `src/app/page.tsx` is a server component that simply composes three client components: `StatsCards`, `CreateJobForm`, `JobTable`.
- All data fetching happens in the **client components** via `fetch("/api/...")`. There is no server-side data fetching, no React Server Component using Prisma directly, and no shared store — each component owns its own state and request lifecycle.
- The Prisma client is created once in `src/lib/prisma.ts` and stashed on `globalThis` in non-production environments to survive Next.js dev hot reloads. All API routes import this same singleton.

---

## 9. Cross-Cutting Observations

These are structural facts a reader should know before changing the code. They are observations, not fix recommendations.

- **Status is stringly-typed.** The four allowed values exist as a comment in the schema, an array literal in the transition route, and a color map in `JobTable.tsx`. They are not centralized.
- **Pagination indexing is asymmetric.** The API does `skip: page * pageSize`, which is zero-indexed semantics, but the UI initializes `page = 1` and the `pagination.page` echoed back to the client is whatever was passed in. Page 1 therefore skips the first 10 rows.
- **`JobTable` polling has no cleanup.** The `setInterval` in `src/app/components/JobTable.tsx` is created in a `useEffect` with no return function. The comment fragment on line 57 hints this was known.
- **Claim is read-then-write without a transaction.** Two simultaneous claim requests for the same `pending` job can both observe `pending` before either writes `running`.
- **Transition allows any-to-any.** No state-machine guard, no clearing of `errorMessage`/`completedAt` when transitioning out of those states.
- **Stats endpoint runs five sequential queries.** Four counts plus one findMany, not batched. Acceptable at SQLite scale; worth noting for future scaling.
- **No authentication / authorization.** Any caller can claim, transition, create, or update any job. `workerId` is self-asserted in the request body.
- **No tests yet.** `jest` is configured but no test files exist outside `node_modules`.

---

## 10. Sequence Diagram (Worker Happy Path)

```
Worker            API (Next.js)         Prisma            SQLite
  │                    │                   │                 │
  │  POST /claim       │                   │                 │
  ├───────────────────▶│                   │                 │
  │                    │ findUnique(id)    │                 │
  │                    ├──────────────────▶│                 │
  │                    │                   ├────────────────▶│
  │                    │                   │◀────────────────┤
  │                    │◀──────────────────┤                 │
  │                    │ update(status=running, claimedBy)   │
  │                    ├──────────────────▶│                 │
  │                    │                   ├────────────────▶│
  │                    │                   │◀────────────────┤
  │                    │◀──────────────────┤                 │
  │  200 + job         │                   │                 │
  │◀───────────────────┤                   │                 │
  │                                                          │
  │   ... worker processes the document ...                  │
  │                                                          │
  │  POST /transition (status=completed)                     │
  ├───────────────────▶│                   │                 │
  │                    │ update(status=completed, completedAt)
  │                    ├──────────────────▶│                 │
  │                    │                   ├────────────────▶│
  │                    │◀──────────────────┤◀────────────────┤
  │  200 + job         │                                     │
  │◀───────────────────┤                                     │
```

---

## 11. Summary

DocQueue is a deliberately simple, single-process Next.js app with a one-table data model and five API endpoints. The dashboard's three client components (`StatsCards`, `CreateJobForm`, `JobTable`) each talk directly to those endpoints; there is no shared state layer. The job state machine is intent-only — only the claim route enforces a precondition. This shape makes the system easy to read end-to-end but leaves several invariants (status validity, transition legality, claim atomicity, polling lifecycle) to be hardened by the reader.
