# DocQueue — Feature Plan: Priorities + Retry with Backoff

This document is the implementation plan for the two Part 2 features the project will deliver:

- **Feature A — Job Priorities**
- **Feature B — Retry with Backoff**

These two were chosen because they are **independent** (no shared abstractions to over-design), they **compose into a coherent story** (we prioritize work, and when it fails we retry it intelligently), and together they exercise every layer of the system (schema → claim algorithm → API → UI). They also produce the most surface area for `DECISIONS.md`, which the README scores hardest.

For each feature: **goals → schema → API → UI → key decisions → out-of-scope → tests**.

---

## Order of Work

1. **Feature A (Priorities) first.** Smaller blast radius and partly scaffolded already (the orphaned `priority` artifact in the cached Prisma client — see `BUGS.md` context). Finishing it validates the migration workflow we'll need for B.
2. **Feature B (Retry with Backoff) second.** Builds on the priority-aware claim ordering: a retry-due job re-enters the queue and gets ordered by priority along with everything else.
3. Each feature ships as one Prisma migration + matching code + seed updates + tests. No mega-migrations.

---

# Feature A — Job Priorities

## A.1 Goals

- Every job carries a priority level: `critical | high | normal | low`.
- Higher priority is processed before lower priority.
- The dashboard displays priority and allows filtering by it.
- Default priority for new jobs is `normal`.

## A.2 Schema Changes

Add to `Job` in `prisma/schema.prisma`:

```prisma
priority    Int      @default(2)   // 3=critical, 2=normal/high split, 1=low … see mapping below
```

**Storage = integer rank, presentation = named level.** The README contract is named levels, but ordering by name in SQL requires a CASE statement or a separate sort key. Storing an integer keeps `ORDER BY priority DESC, createdAt ASC` trivial and indexable, while a small TS map keeps the API contract human-readable.

Mapping (in a new `src/lib/priority.ts`):

```ts
export const PRIORITY = { critical: 3, high: 2, normal: 1, low: 0 } as const;
export type PriorityName = keyof typeof PRIORITY;
export const PRIORITY_NAMES: Record<number, PriorityName> = { 3:"critical", 2:"high", 1:"normal", 0:"low" };
```

Default in schema = `1` (normal).

Add an index that supports the claim query:

```prisma
@@index([status, priority, createdAt])
```

This composite index lets `WHERE status = 'pending' ORDER BY priority DESC, createdAt ASC` run as an index scan.

**Migration name:** `add_job_priority`.

## A.3 API Changes

| Route                              | Change                                                                                          |
|------------------------------------|-------------------------------------------------------------------------------------------------|
| `POST /api/jobs`                   | Accept optional `priority: PriorityName`. Validate against the four allowed names. Default `"normal"`. Translate to int before insert. |
| `GET /api/jobs`                    | Accept optional `priority` query param. Filter `where.priority = PRIORITY[name]`. Return jobs with `priority` translated back to a name in the response payload. |
| `GET /api/jobs/:id`                | Return `priority` as a name.                                                                    |
| `POST /api/jobs/:id/claim`         | Unchanged behavior on the by-id route. (Worker is choosing a specific job — priority doesn't apply.) |
| **NEW** `POST /api/jobs/claim/next`| Atomically claim the next available job, ordered by `priority DESC, createdAt ASC`. This is where priority semantics actually matter. |

The new "next" claim handler:

```ts
// pseudocode
const candidate = await prisma.job.findFirst({
  where: { status: "pending" },
  orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
});
if (!candidate) return 204; // nothing to do
const result = await prisma.job.updateMany({
  where: { id: candidate.id, status: "pending" },
  data:  { status: "running", claimedBy: workerId, claimedAt: new Date() },
});
if (result.count === 0) {
  // raced — caller can retry. Don't loop server-side; let the worker poll.
}
return updatedJob;
```

The two-step (find then conditional update) is fine because the conditional WHERE makes the write atomic — same pattern used by the claim fix in `BUGS.md` Bug 3.

## A.4 UI Changes

- **`JobTable`**: new column "Priority" between "Status" and "Claimed By", rendered as a colored badge (red/orange/gray/blue for critical/high/normal/low).
- **`JobTable` filter row**: add a second `<select>` for priority filter, alongside the existing status filter.
- **`CreateJobForm`**: add a "Priority" `<select>` (defaults to `normal`) before the submit button.
- **Color map** in a single shared module so the table and form agree on visuals.

## A.5 Key Decisions (for `DECISIONS.md`)

1. **Integer rank vs. string enum.** Chose integer for indexability and ordering simplicity; mapped to names at API boundaries. Tradeoff: one extra translation step in every route, but a single source of truth for the level ordering.
2. **`claim/next` as a new endpoint vs. modifying the existing claim.** The existing claim takes an explicit job id — that's a worker saying "give me *this* one." Priority-based selection is a different operation. Adding `claim/next` keeps both contracts clean instead of overloading one. Older callers don't break.
3. **Index choice.** `[status, priority, createdAt]` composite to make the claim ordering an index scan. Tradeoff: write amplification on three columns, but writes are dominated by status changes anyway.
4. **Starvation.** With a steady stream of `high`/`critical` jobs, `low` jobs can wait forever. Acceptable for v1 (matches Linux nice-level behavior). Note as a known limitation; a future "boost" pass that ages priority over wait time is a possible follow-up.
5. **Default priority.** `normal`, not `low`. `low` should be opt-in, since it's a real demotion.

## A.6 Out of Scope

- Changing priority of an existing job. (Possible to add to PATCH later; not required by README.)
- Per-priority rate limits or quotas.
- "Boost on age" anti-starvation logic.

## A.7 Tests

- `claim/next` returns a `critical` pending job before a `normal` pending job created earlier.
- Within the same priority, FIFO is preserved (older `createdAt` wins).
- `claim/next` returns 204 when nothing is pending.
- Two concurrent calls to `claim/next` for the same id at the bottom of the queue: only one wins, the other gets count===0 and signals retry.
- `POST /api/jobs` with invalid priority name returns 400.
- `GET /api/jobs?priority=critical` filters correctly.

---

# Feature B — Retry with Backoff

## B.1 Goals

- Failed jobs can be retried up to `maxAttempts` times.
- Each retry is delayed by an **exponential backoff with jitter**.
- Each attempt is **logged** with its timestamp and error message.
- A job that exhausts its retry budget stays `failed` permanently.

## B.2 Schema Changes

Add to `Job`:

```prisma
maxAttempts   Int       @default(3)
attemptCount  Int       @default(0)
nextRetryAt   DateTime?
```

New model:

```prisma
model JobAttempt {
  id             String    @id @default(cuid())
  jobId          String
  job            Job       @relation(fields: [jobId], references: [id], onDelete: Cascade)
  attemptNumber  Int
  startedAt      DateTime
  endedAt        DateTime
  outcome        String    // "succeeded" | "failed"
  errorMessage   String?

  @@index([jobId])
}
```

And the inverse on `Job`:

```prisma
attempts      JobAttempt[]
```

Index for the claim query (extending Feature A's index):

```prisma
@@index([status, priority, nextRetryAt, createdAt])
```

**Migration name:** `add_retry_with_backoff`.

## B.3 The Retry Trigger Model — The Core Decision

Three options were considered:

| Option                      | How it works                                                                                  | Verdict |
|-----------------------------|-----------------------------------------------------------------------------------------------|---------|
| **A. Pull-based (chosen)**  | Failed-but-retryable job goes back to `pending` with `nextRetryAt = now + backoff`. Claim queries filter by `nextRetryAt <= now()`. No scheduler, no background process. | ✅ |
| B. In-process scheduler     | A `setInterval` inside the Next.js process scans for due retries and flips them. Fragile across restarts; adds shared state. | ❌ |
| C. External scheduler       | Cron / worker / queue-runner outside the app. Out of scope for SQLite/Next.js single-process. | ❌ |

**Pull-based wins** because the existing architecture is already pull-based (workers call `claim/next`). Adding a `nextRetryAt <= now()` clause to the same query slots in cleanly without introducing a new runtime concept.

## B.4 The Status Lifecycle After Feature B

```
                     ┌─────────┐
   create  →         │ pending │ ◀──────────────┐
                     └────┬────┘                │
                          │  claim              │ (retry: status reverted,
                          ▼                     │  nextRetryAt set in future)
                     ┌─────────┐                │
                     │ running │                │
                     └────┬────┘                │
                          │  transition         │
              ┌───────────┴───────────┐         │
              ▼                       ▼         │
       ┌───────────┐           ┌──────────┐     │
       │ completed │           │  failed  │ ────┘  if attemptCount < maxAttempts
       └───────────┘           └──────────┘        else terminal
```

Important: we do **not** introduce a `scheduled` state. A job awaiting retry is `pending` with a future `nextRetryAt`. The claim query's `nextRetryAt IS NULL OR nextRetryAt <= now()` condition gates it.

## B.5 Backoff Formula

In a new `src/lib/backoff.ts`:

```ts
const BASE_MS = 30_000;          // 30s
const MAX_MS  = 60 * 60 * 1000;  // 1h cap

export function backoffDelayMs(attemptNumber: number, now = Date.now()): number {
  const exp = Math.min(BASE_MS * 2 ** (attemptNumber - 1), MAX_MS);
  const jitter = exp * 0.2 * (Math.random() * 2 - 1);  // ±20%
  return Math.max(0, Math.floor(exp + jitter));
}
```

Jitter is ±20% to spread thundering-herd retries across a window. The function takes `now` as a parameter so tests can mock it.

## B.6 API Changes

### `POST /api/jobs/:id/transition`

The transition route absorbs the retry logic. When status is being set to `"failed"`:

1. Insert a `JobAttempt` with `outcome = "failed"` (timestamps from `claimedAt → now`, error from body).
2. Increment `job.attemptCount`.
3. **If `attemptCount < maxAttempts`:** override the requested transition. Set `status = "pending"`, `nextRetryAt = now + backoffDelayMs(attemptCount + 1)`, clear `claimedBy`/`claimedAt`. Keep `errorMessage` (it's the most recent failure reason; `JobAttempt` has the full history).
4. **Else:** apply the failure as terminal. `status = "failed"`, `nextRetryAt = null`.

When status is `"completed"`:

1. Insert a `JobAttempt` with `outcome = "succeeded"`.
2. Apply normal completion (`completedAt = now`).

All of step 1–4 happens in a single `prisma.$transaction` so the attempt log and the status flip are atomic.

### `POST /api/jobs/claim/next` (introduced in Feature A)

Filter widens to:

```ts
where: {
  status: "pending",
  OR: [
    { nextRetryAt: null },
    { nextRetryAt: { lte: new Date() } },
  ],
}
```

Ordering unchanged: `priority DESC, createdAt ASC`. (Could weigh in `nextRetryAt` for fairness; not for v1.)

### **NEW** `GET /api/jobs/:id/attempts`

Returns the `JobAttempt` history for a job, ordered by `attemptNumber DESC`. Used by the UI's job-detail expansion.

### **NEW** `POST /api/jobs/:id/retry`

Manual retry. Resets `nextRetryAt = null` (immediate eligibility), bumps `maxAttempts` if needed, sets `status = "pending"`. For ops use when a permanently-failed job needs another chance after a fix.

## B.7 UI Changes

- **`JobTable`** new column: **Attempts**, e.g. `1/3` or `3/3` (red when exhausted).
- **`JobTable`** failed rows show "Retry in 2m 14s" if `nextRetryAt` is in the future and status is currently `pending` (i.e. mid-backoff).
- **`StatsCards`** add a small line under "Failed": "X scheduled for retry" (a count of `pending` rows with `nextRetryAt > now`).
- **Expandable row or job-detail panel**: shows the `JobAttempt` history (number, outcome, duration, error).

## B.8 Key Decisions (for `DECISIONS.md`)

1. **Pull-based vs. scheduler.** Chose pull-based for fit with existing architecture and zero new runtime state. Tradeoff: a job can only retry when a worker polls. For the assumed scale (tens to thousands of jobs/day), worker polling cadence dominates anyway.
2. **Reuse `pending` vs. add `scheduled` state.** Reuse. The state machine stays four-state. The `nextRetryAt <= now()` clause is the only gate. Tradeoff: `pending` is now slightly overloaded (it means "available now" *or* "available later"), but the alternative is a fifth state that every UI/API path has to know about.
3. **Separate `JobAttempt` table vs. JSON column on `Job`.** Separate table. Querying ("how many jobs failed on attempt 3 last week?") and indexing matter; JSON would force string-parsing analytics. Tradeoff: extra join for the attempts panel. Cheap.
4. **Where retry logic lives.** In the transition route, not in a separate retry route. Failure → retry decision is the same business event; splitting them would create two places that have to agree on `attemptCount` semantics.
5. **What counts as retryable.** All failures retry up to `maxAttempts`. No per-error-type retry policy in v1. A future "retryable: bool" hint on the failed transition could let the worker say "this is fatal, don't retry" — out of scope for now.
6. **Clearing `claimedBy` on retry.** Yes — the next attempt is a fresh claim, possibly by a different worker. Leaving it would be misleading on the dashboard.
7. **Idempotency.** A worker that crashes after writing `failed` but before getting the response: on retry, the original job is already back in `pending`; the worker re-claims and re-runs. Good. A worker that writes `failed` twice for the same attempt would inflate `attemptCount`. Mitigation: the transition route's transaction makes the increment atomic, but it does not deduplicate. Acceptable for v1; flag as known.
8. **Default `maxAttempts = 3`.** Standard. Configurable per-job at create time.

## B.9 Out of Scope

- Per-error-type retry policy (only retry on `RetryableError` etc.).
- Configurable backoff strategy per job (linear vs. exponential, custom base).
- Dead-letter queue. (That's Feature C territory; deliberately not implementing both.)
- Stuck-running detection (a worker that crashes mid-`running` without writing `failed` — that job stays running forever today). Note as known issue.

## B.10 Tests

- `backoffDelayMs(1)` is in `[24s, 36s]` (with jitter window).
- `backoffDelayMs(n)` is capped at `MAX_MS`.
- Failed transition with `attemptCount = 0`, `maxAttempts = 3` → status flips to `pending`, `nextRetryAt` set, `attemptCount = 1`, one `JobAttempt` row created with `outcome = "failed"`.
- Failed transition with `attemptCount = 2`, `maxAttempts = 3` → status `failed`, `nextRetryAt = null`, `attemptCount = 3`, terminal.
- Successful transition records a `JobAttempt` with `outcome = "succeeded"`.
- `claim/next` skips a pending job whose `nextRetryAt > now()`.
- `claim/next` picks up the same job once `nextRetryAt <= now()`.
- Manual `/retry` resets a permanently-failed job to `pending` with `nextRetryAt = null`.
- Concurrent transition + claim: the transaction prevents claim from picking up a job whose attempt-log write hasn't committed.

---

# Cross-Feature Concerns

## Schema Migration Discipline

```
prisma/migrations/
  ├── 20260508_init/                 # already exists
  ├── add_job_priority/              # Feature A
  └── add_retry_with_backoff/        # Feature B
```

Each migration is small and reviewable on its own. Seed data (`prisma/seed.ts`) gets updated alongside each migration to include realistic priority and attempt-count distribution.

## Type Safety

A new `src/lib/types.ts` (or extending `priority.ts` and `backoff.ts`) holds:

- The `PriorityName` literal union and `PRIORITY` map.
- A `JobStatus` literal union (`"pending" | "running" | "completed" | "failed"`) — replaces the magic strings sprinkled through routes and the UI.
- A `serializeJob()` helper that translates Prisma's int-based `priority` into the named API form, used by every route that returns jobs.

This is small but important: it's the centralization the audit in `BUGS.md` (item: "status is stringly-typed") flagged. Doing it as part of Feature A pays off again in Feature B.

## Backward Compatibility

- `POST /api/jobs/:id/claim` (by-id) continues to work unchanged.
- `GET /api/jobs` payload gains `priority`, `attemptCount`, `maxAttempts`, `nextRetryAt`. Existing clients ignore unknown fields.
- The `priority` and retry fields all have schema defaults, so old jobs (and old test fixtures) don't need backfill.

## Testing Layer

- **Unit:** `backoff.ts`, `priority.ts` — pure functions, mocked time/random.
- **Integration:** route handlers against an in-memory or temp-file SQLite (`DATABASE_URL=file::memory:?cache=shared`), each test resets the DB.
- **No UI tests in this round.** The README explicitly says "we don't expect 100% coverage." UI logic is thin and visible by hand-running.

## Verification (Manual)

After implementing both features:

1. `npx prisma migrate dev` runs both new migrations cleanly.
2. `npx prisma db seed` produces jobs across all four priorities and a couple of mid-retry jobs.
3. `npm run dev` and visit `/`:
   - The table shows the new "Priority" and "Attempts" columns.
   - Filtering by priority works.
   - Creating a `critical` job moves it to the top of the next-claim queue.
4. Manual `claim/next` via `curl`:
   - First call returns the highest-priority pending job.
   - Repeated calls until empty → 204.
5. Force a failure via transition with `status: "failed"`. Confirm:
   - `attemptCount` increments.
   - Job re-enters `pending` with `nextRetryAt` set ~30s out.
   - After 30s, `claim/next` returns it again.
   - On the 3rd failure, status stays `failed` permanently.

---

# Summary

- **Feature A (Priorities):** integer-ranked column, named API contract, composite index, dedicated `claim/next` endpoint, UI badge + filter. ~1–1.5 hours.
- **Feature B (Retry with Backoff):** `JobAttempt` log table, three new fields on `Job`, exponential-backoff-with-jitter helper, retry logic absorbed into the transition route, manual-retry endpoint, attempts panel in UI. ~2.5–3 hours.
- **Total budget:** ~4 hours implementation, leaving room for tests and `DECISIONS.md` write-up within the 4–6 hour brief.

The plan is structured so every interesting choice has a written-up tradeoff, ready to lift into `DECISIONS.md` when the work is complete.
