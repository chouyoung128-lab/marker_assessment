# DocQueue — Decisions

This document records every significant decision made during the take-home, in the format the README requested: **What**, **Why**, **Alternatives considered**, **Tradeoffs accepted**.

It is organized in the order the work was done:

1. [Process & Scoping Decisions](#1-process--scoping-decisions)
2. [Bug-Fix Decisions](#2-bug-fix-decisions)
3. [Feature A — Job Priorities](#3-feature-a--job-priorities)
4. [Feature B — Retry with Backoff](#4-feature-b--retry-with-backoff)
5. [Cross-Cutting Architectural Decisions](#5-cross-cutting-architectural-decisions)
6. [Testing Decisions](#6-testing-decisions)
7. [Known Limitations](#7-known-limitations)

A companion document (`documents/FEATURES.md`) carries the implementation plan that these decisions reference.

---

## 1. Process & Scoping Decisions

### 1.1 Which two features to implement: A (Priorities) + B (Retry with Backoff)

**What.** Implemented Feature A (Job Priorities) and Feature B (Retry with Backoff). Skipped Feature C (Webhooks) and Feature D (Improved UI / shadcn).

**Why.**
- The README's #1 evaluation criterion is **decision-making**, so I picked the two features with the most surface area for tradeoffs in this document.
- A and B are **independent**: no shared abstractions, no risk of over-designing a common layer.
- They **compose into a coherent story**: "we prioritize work, and when it fails we retry it intelligently." Together they exercise every layer (schema → claim algorithm → API → UI).
- A was partly scaffolded already (the orphaned `priority` column in the cached Prisma client — see decision 2.4), so finishing it cost less than starting from zero.

**Alternatives.**
- **B + C.** The deepest engineering combo, but ~70% of the retry/backoff machinery is the same in both. Picking both would mean writing two slightly different retry systems or building a generic one — extra work that doesn't pay off in the rubric.
- **A + C.** Defensible. C is interesting (outbound delivery, DLQ, idempotency keys), but B is the *defining* capability of a job queue: a queue without retry semantics is just a status board.
- **Including D.** Mostly mechanical. Low engineering depth, few decisions to write up here, and would consume time better spent on B.

**Tradeoffs.**
- No outbound integration story. A real DocQueue would eventually need C; that's flagged as a roadmap item in `documents/BUSINESS.md`.
- The UI stays utilitarian. Acceptable since the README explicitly says polish isn't scored.

### 1.2 Order of work: bugs → A → B

**What.** Fixed the three high-priority bugs first, then implemented Feature A end-to-end, then Feature B.

**Why.**
- Bugs first because the audit (see `documents/BUGS.md`) revealed a claim race that would have masked correctness problems in any feature work. Fixing it under the existing simpler schema kept the diff small.
- A before B because A's `claim/next` route is the natural place to add B's `nextRetryAt` gating. Doing them in the other order would have required a second pass on the claim handler.

**Alternatives.**
- **Bugs at the end.** Common but bad: feature code added on top of a buggy claim handler would have to be re-verified after the fix.
- **A and B together in one big migration.** Fewer migrations, but harder to review and rollback.

**Tradeoffs.** Two Prisma migrations instead of one — slightly more files, but each is small and focused.

---

## 2. Bug-Fix Decisions

The full audit is in `documents/BUGS.md`. Three of the nine identified bugs were fixed as the README's "fix at least 3" requirement; four more were fixed as a side effect of feature work; two remain (see [Known Limitations](#7-known-limitations)).

### 2.1 Pagination off-by-one (`src/app/api/jobs/route.ts`)

**What.** Changed `skip: page * pageSize` to `skip: (page - 1) * pageSize`, with `Math.max(1, …)` clamping `page` to be at least 1.

**Why.** The UI passes `page = 1` for the first page. With the original formula, page 1 silently skipped the first 10 records — every freshly-created job was hidden until page 2.

**Alternatives.**
- **Switch the UI to 0-indexed.** Changes the public-looking URL semantics (`?page=0`) and would surprise any external API client.
- **Document the API as 0-indexed and update the UI.** Same surprise problem, plus the README pagination response echoes `page` back, so existing tests/screenshots assume 1-indexed.

**Tradeoffs.** Adds one cheap clamp. None of substance.

### 2.2 `setInterval` leak + stale closure (`src/app/components/JobTable.tsx`)

**What.** The polling effect now returns `clearInterval` and depends on `[page, statusFilter, priorityFilter, refreshKey]` instead of `[]`.

**Why.** The original effect had two distinct defects in five lines: no cleanup (intervals piled up on every remount under React 18 strict mode and HMR), and an empty dependency array (the closure captured the *initial* page/filter values, so polling kept fetching page 1 with no filter even after the user changed both).

**Alternatives.**
- **Use a `ref` to hold the latest filter values inside a single mount-time effect.** Avoids re-creating the interval on every filter change. Faster but slightly more code, and the perf difference is meaningless at one fetch per five seconds.
- **Replace polling with Server-Sent Events or websockets.** Out of scope; would change the architecture.

**Tradeoffs.** The interval is recreated on every filter or page change. At polling intervals of seconds, this is invisible.

### 2.3 Claim race condition (`src/app/api/jobs/[id]/claim/route.ts`)

**What.** Replaced the `findUnique` → `if pending` → `update` sequence with a single conditional `updateMany` whose `where` includes `status: "pending"`. If `count === 0`, a follow-up `findUnique` distinguishes 404 (no such job) from 409 (already claimed).

**Why.** The original sequence wasn't atomic: two workers could both observe `pending` and both write `running`, with the second silently overwriting the first. Single-claim semantics is the queue's defining invariant — the bug effectively defeated the entire system.

**Alternatives.**
- **`SELECT ... FOR UPDATE` inside a transaction.** SQLite doesn't support row-level locking the same way; Postgres would. The conditional-update pattern works on every backend Prisma supports.
- **Application-level mutex / advisory lock.** Adds runtime state, doesn't survive process restarts. Worse than letting the DB enforce it.

**Tradeoffs.** Two queries instead of one in the success path (one `updateMany` + one `findUnique` to return the row), and three in the failure path (so we can distinguish 404 vs 409). Worth it — the alternative is a correctness hole.

### 2.4 Stale Prisma client with phantom `priority` column

**What.** When the project was first cloned and `npm run dev` failed with `P2022: column main.Job.priority does not exist`, the fix was `npx prisma generate` (after killing the lingering `node` process so the query-engine DLL was unlocked).

**Why.** Someone had previously generated the Prisma client against a schema version that included `priority`, then reverted the schema. The compiled client kept emitting `Job.priority` in its generated SQL even though neither the current schema nor the SQLite database had the column.

**Alternatives.** None — the client must be regenerated whenever the schema changes.

**Tradeoffs.** Notable that this artifact effectively foreshadowed Feature A — someone had started it. I treated that as a hint and finished the work cleanly rather than building something different.

### 2.5 Bonus fixes shipped during feature work

These were originally lower priority in the audit but were trivial to fix while touching the same files:

| Bug                                       | Fixed where                                                | How                                                |
|-------------------------------------------|------------------------------------------------------------|----------------------------------------------------|
| #5 Sequential count queries in `/api/stats` | `src/app/api/stats/route.ts`                              | `Promise.all([...])`                               |
| #6 `CreateJobForm.onCreated` never wired  | `src/app/page.tsx` + StatsCards/JobTable                   | Shared `refreshKey` state in the page component    |
| #7 `StatsCards` fetched once              | `src/app/components/StatsCards.tsx`                        | `useEffect` now depends on `refreshKey`            |
| #8 No server-side validation on `POST /api/jobs` | `src/app/api/jobs/route.ts`                          | Validate `title` is a non-empty string; 400 on bad input |
| #9 Transition didn't pre-check existence | `src/app/api/jobs/[id]/transition/route.ts`                | `findUnique` before update, returns 404 cleanly    |

---

## 3. Feature A — Job Priorities

### 3.1 Store priority as integer rank, expose as named level

**What.** `Job.priority` is `Int @default(1)`. The mapping (`3 = critical`, `2 = high`, `1 = normal`, `0 = low`) lives in `src/lib/priority.ts`, which exports `priorityNameToRank` / `priorityRankToName` / `isPriorityName` and a `PRIORITY_NAMES` array. Every API route translates at the boundary.

**Why.**
- The README contract is named levels — clients shouldn't see the integer.
- But ordering by name in SQL means a `CASE` expression or a separate sort key. Storing an integer makes `ORDER BY priority DESC, createdAt ASC` an index scan with zero application logic.
- Integer ranks are also easy to extend with intermediate values later (e.g., a `2.5` for "elevated") without breaking the API.

**Alternatives.**
- **Prisma enum.** Prisma supports `enum` on most providers, but **not on SQLite** — which is the project's database. Non-starter.
- **String column with a `CASE` ordering.** Works, but the ordering logic ends up duplicated everywhere or hidden in a raw SQL fragment.
- **Two columns: human name + numeric sort key.** Denormalized; both columns can disagree if a route forgets to update one.

**Tradeoffs.**
- One translation step in every route that returns a job (`serializeJob`) and every route that accepts one (validation + name-to-rank).
- The numeric value is visible in DB dumps and queries, which is an extra thing to know if you're hand-querying the database. Acceptable for an internal tool with one schema owner.

### 3.2 New `POST /api/jobs/claim/next` endpoint

**What.** Added a new route that atomically claims the highest-priority pending job. Left the existing by-id `POST /api/jobs/:id/claim` untouched.

**Why.** The two operations have different semantics:
- By-id claim: "I, the worker, want **this specific** job." Priority doesn't apply.
- Next-claim: "give me the next thing to work on." This is where priority matters.

Overloading the existing endpoint with "if no id, pick by priority" would have made the contract ambiguous and required ugly switch logic.

**Alternatives.**
- **Modify `/claim` to make the id optional.** Same handler, two modes. Code branches explode and the contract is harder to document.
- **Drop the by-id route entirely.** Simpler API surface, but breaks any caller that explicitly wants a particular job (e.g., a manual retry from an admin tool).

**Tradeoffs.** One more route file. Both routes use the same atomic `updateMany` pattern, so the duplication is minimal. The next-claim route also has to do a candidate `findFirst` first (it doesn't know the id ahead of time); on a race the conditional update returns `count === 0` and the caller retries.

### 3.3 Composite index for the claim query

**What.** Added `@@index([status, priority, createdAt])` (later extended to include `nextRetryAt` in Feature B).

**Why.** The hot query is `WHERE status = 'pending' AND ... ORDER BY priority DESC, createdAt ASC`. Without the composite index, that's a scan + sort. With it, it's an index scan.

**Alternatives.**
- **Single-column indexes on `priority` and `createdAt`.** SQLite can use only one index per query without a multi-column composite; you'd either scan or sort.
- **No index, rely on the existing `status` index.** Acceptable today (10 seeded rows) but this is the query that will dominate at scale. Adding the right index now is cheap.

**Tradeoffs.** Slightly slower writes (an extra index to maintain). Writes are dominated by status changes; the cost is real but small.

### 3.4 Default priority = `normal`, not `low`

**What.** Newly-created jobs default to `normal` (rank 1).

**Why.** `low` is a real demotion — it should be opt-in, not the default. A user who didn't think about priority shouldn't have their work go to the back of the queue.

**Alternatives.** Default `low`. Considered and rejected for the reason above.

**Tradeoffs.** None.

### 3.5 Starvation: tolerate it for v1

**What.** With a steady stream of `critical` and `high` jobs, `low` jobs can wait indefinitely. No anti-starvation logic.

**Why.** Mirrors how priorities work in most queue systems (Linux nice levels, RabbitMQ priority queues). For the assumed scale, the operator can spot starvation on the dashboard and rebalance manually.

**Alternatives considered.**
- **Age-boost.** Increment a job's priority every N minutes it's been waiting. Real but adds another column, a periodic update job, and a calibration question (how fast to age?). Over-engineered for v1.
- **Per-priority quotas.** "Workers must process X% of low-priority jobs per minute." Adds scheduling state. Same over-engineering.

**Tradeoffs.** A pathological workload could starve `low`. Documented as a known limitation; flagged for the follow-up call.

---

## 4. Feature B — Retry with Backoff

### 4.1 Pull-based retry: failed jobs go back to `pending` with a future `nextRetryAt`

**What.** When a worker reports failure and the budget hasn't been exhausted, the transition route flips `status` back to `pending`, sets `nextRetryAt = now + backoff(attempt)`, and clears `claimedBy`/`claimedAt`. The `claim/next` query gates on `nextRetryAt IS NULL OR nextRetryAt <= now()`. **No background process. No scheduler.**

**Why.** The existing architecture is already pull-based: workers call `claim/next` whenever they're free. Adding one more clause to that query slots in cleanly. Nothing is running in the background that could crash, leak, or double-fire on HMR.

**Alternatives considered.**
- **In-process scheduler (`setInterval`).** A background loop in the Next.js process scans for due retries and re-queues them. Fragile across HMR and restarts; adds shared in-memory state in a Next.js server that's supposed to be stateless. Also: we just spent decision 2.2 fixing a `setInterval` bug — adding another would be ironic.
- **External scheduler (cron, queue runner, BullMQ, Temporal).** The right answer at scale, but completely out of scope for a single-process SQLite app. Would dominate the project's complexity.

**Tradeoffs.**
- A retry can only fire when a worker polls. If no workers are polling, jobs sit in `pending` past their `nextRetryAt`. For tens-to-thousands of jobs/day with workers that poll on a heartbeat, this is invisible.
- The `pending` status is mildly overloaded: it now means *either* "available now" *or* "available after `nextRetryAt`." Acceptable; see decision 4.2.

### 4.2 Reuse `pending` instead of adding a `scheduled` state

**What.** A job awaiting retry has `status = "pending"` and `nextRetryAt > now()`. The four-state machine (`pending | running | completed | failed`) is preserved.

**Why.** Adding a `scheduled` state would force every component (UI badges, status filter dropdown, count queries, future stats, every test fixture) to know about a fifth state. The combinatorics for "valid transitions" multiply. The `nextRetryAt <= now()` clause is already the precondition the queue cares about — encoding that as a separate status duplicates information.

**Alternatives.**
- **Add `scheduled`.** More explicit. Every UI surface gets a "scheduled" badge. Clearer to a new reader, more code to keep in sync.
- **Add `failed_pending_retry`.** Even more explicit, even more code. Same drawback as above plus an unwieldy name.

**Tradeoffs.** `pending` is overloaded. A reader looking at a `pending` job has to check `nextRetryAt` to know whether it's actually claimable now. Mitigated by:
- The dashboard shows "Retry in 2m 14s" inline when a `pending` job has a future `nextRetryAt`, so this is visible.
- The `/api/stats` endpoint exposes a `scheduledRetry` count, which renders as "X scheduled for retry" under the Failed tile.

### 4.3 Separate `JobAttempt` table, not a JSON column

**What.** New model: `JobAttempt(id, jobId, attemptNumber, startedAt, endedAt, outcome, errorMessage)` with a relation back to `Job` and `onDelete: Cascade`. Indexed by `jobId`.

**Why.** Attempt history is queryable data, not opaque blob data. We will want to ask:
- "How many jobs failed on attempt 3 last week?"
- "What's the median time-to-success after a retry?"
- "Show me all failures for this job in chronological order."

Each of those is a one-liner against a normalized table and a slow string-parsing exercise against JSON.

**Alternatives.**
- **JSON column on `Job`.** Smaller schema, one row to fetch the whole history. Loses indexability and analytics. SQLite has `json_extract` but it's a step backward.
- **Separate `JobAttempt` model with a polymorphic relation.** Over-designed; we have one entity that has attempts.

**Tradeoffs.** Extra join when rendering the attempts panel. Cheap with the `jobId` index, and the panel is on-demand (only when a user clicks into a job's history).

### 4.4 Retry decision lives in the transition route, inside a `prisma.$transaction`

**What.** The same handler that marks a job `failed` decides whether it gets requeued or stays terminal, and the JobAttempt insert + Job update happen in one transaction.

**Why.**
- Failure-and-retry-decision is one business event. Splitting it across two routes (a "failure" route and a "scheduling" route) creates two places that have to agree on `attemptCount` and `nextRetryAt` semantics. Inevitable drift.
- The transaction means the audit log (`JobAttempt`) and the state flip can't get out of sync. A crash in the middle rolls back both.

**Alternatives.**
- **Worker decides.** The worker reports failure; if it wants to retry, it calls a separate retry endpoint. Pushes scheduling logic into every worker — duplicate code, easy to forget jitter or cap.
- **A hidden retry handler triggered by a DB trigger or webhook.** SQLite has limited trigger support; this would also be invisible in the codebase, which is bad for review and debugging.

**Tradeoffs.** The transition route's body grew from ~25 lines to ~90. Manageable; the fork between "failed" and "completed" is clear, and the `pending`/`running` paths are unchanged at the bottom of the function.

### 4.5 Backoff formula: 30s × 2^(n−1), capped at 1h, with ±20% jitter

**What.** In `src/lib/backoff.ts`, `backoffDelayMs(attemptNumber)` returns the delay before the *upcoming* attempt N. `BASE_DELAY_MS = 30_000`, `MAX_DELAY_MS = 3_600_000`, `JITTER_RATIO = 0.2`. Both `now` and `random` are injectable for testability.

**Why.**
- **Exponential** to back off quickly from sustained failures.
- **Capped** so a long-failed job doesn't drift to "retry in 17 hours."
- **Jitter** prevents thundering-herd: if 100 jobs all fail at the same instant (a downstream API outage), they shouldn't all retry in lockstep at exactly the same time.
- **Injectable randomness** so the unit tests are deterministic.

**Alternatives.**
- **Linear backoff.** Too forgiving on persistent failures.
- **Fibonacci.** Mild gain over exponential; not worth the cleverness.
- **Per-job configurable strategy.** Real but YAGNI for v1; flagged as a follow-up.

**Tradeoffs.** Constants are hardcoded. They could be env vars, but five different configurations would slow the project's onboarding without measurable benefit.

### 4.6 Default `maxAttempts = 3`, configurable per job

**What.** Schema default is 3, callers can pass `maxAttempts` on `POST /api/jobs` (and the manual-retry endpoint can bump it).

**Why.** 3 is the standard default in queue systems (Sidekiq, Bull, AWS SQS visibility-timeout retries). It's enough to absorb a transient blip without burning budget on jobs that will never succeed.

**Alternatives.** Bigger default (5–10) — too forgiving; small default (1–2) — too brittle.

**Tradeoffs.** None.

### 4.7 Clear `claimedBy` and `claimedAt` on requeue

**What.** When a failed job goes back to `pending`, both `claimedBy` and `claimedAt` are nulled.

**Why.** The next attempt is a fresh claim, possibly by a different worker. Leaving the old worker's id on the row is misleading on the dashboard ("worker-2 is doing this" when worker-2 isn't doing anything anymore).

**Alternatives.** Keep them as a "last claimed" pointer. Confusing — you'd need a different field for "currently claimed by," which means two columns where one will do.

**Tradeoffs.** The information is preserved in `JobAttempt.startedAt` (and could be extended with a `workerId` column on JobAttempt later — flagged as a follow-up).

### 4.8 Manual retry endpoint (`POST /api/jobs/:id/retry`)

**What.** A separate endpoint resets `nextRetryAt = null`, sets `status = "pending"`, clears `claimedBy`/`claimedAt`, and optionally bumps `maxAttempts`. Refuses to retry a job that's currently `running`.

**Why.** Operations need to revive a permanently-failed job after fixing the upstream cause without creating a brand new job (which would lose history). This is distinct from the automatic retry inside the transition handler.

**Alternatives.** Use the existing `transition` endpoint with a special `pending` payload. Considered; conflates ops actions with worker actions, and ops would have to know the implementation detail of clearing `nextRetryAt`.

**Tradeoffs.** One more route. Trivially small.

### 4.9 What counts as "retryable": all failures, no policy

**What.** Every transition to `failed` is treated as retryable as long as the budget allows. There is no `retryable: bool` flag on the failure body.

**Why.** Keeps v1 simple. The worker contract is: "report failure with an error message; the queue decides whether to retry."

**Alternatives.** Per-error-type policy (e.g. `RetryableError` vs `FatalError`). Real and useful, but requires either a typed-error registry or a worker-controlled retry flag. Flagged as a follow-up.

**Tradeoffs.** A worker that knows a failure is fatal (e.g., "input file corrupted, no point retrying") still burns 3 attempts. Acceptable for v1; the mitigation is to set `maxAttempts: 1` on jobs that should never retry.

---

## 5. Cross-Cutting Architectural Decisions

### 5.1 Centralize stringly-typed status in `src/lib/types.ts`

**What.** Created `JOB_STATUSES` (literal array), `JobStatus` (literal union), and `isJobStatus` (type guard). Every route validates with `isJobStatus`. The audit (`documents/BUGS.md`) had flagged the original code for duplicating the four status values across the schema comment, the transition route's `validStatuses`, and the UI's color map.

**Why.** A single source of truth; type-safe filtering and switch coverage. Required by Feature A's `serializeJob` anyway — Feature B inherits the cleanup for free.

**Alternatives.** Leave the strings as-is. Considered; would have meant repeating the validation array yet again in the new routes added during this work.

**Tradeoffs.** None worth listing.

### 5.2 `serializeJob` helper for API responses

**What.** Every API route that returns a `Job` runs it through `serializeJob` first, which translates the int-stored `priority` into a name (and is the natural place to add other field translations later).

**Why.** Avoids drift: every route shares the same wire shape. If a future field needs serialization (e.g., a Date format), it's a one-line change in one place.

**Alternatives.** Hand-roll the priority name in each route. Considered; rejected because the audit already showed what happens when small invariants get duplicated.

**Tradeoffs.** Tiny wrapping cost. None observable.

### 5.3 Client-side state refresh: shared `refreshKey` in `page.tsx`

**What.** Made `src/app/page.tsx` a client component that holds a `refreshKey` integer. `<CreateJobForm onCreated={() => setRefreshKey(k => k + 1)} />` bumps the key, and `JobTable` + `StatsCards` accept `refreshKey` as a prop and include it in their fetch effect dependencies.

**Why.** Fixes Bug 6 (`onCreated` was never wired) and Bug 7 (StatsCards never refreshed) with one small mechanism. Avoids introducing React Context, a state manager, or a fetcher library for what is genuinely a tiny app.

**Alternatives.**
- **React Context.** Same effect, more ceremony for a single-screen app.
- **SWR / TanStack Query.** The right answer at scale; overkill here. Adds a dependency for ~15 lines of equivalent functionality.
- **Server actions.** Would require restructuring the pages and pushing state into the server boundary. Out of scope for a bug fix.

**Tradeoffs.** `page.tsx` becomes a client component. The page wraps three client components anyway; this is purely a labeling change.

### 5.4 Two small migrations instead of one large one

**What.** `add_job_priority` and `add_retry_with_backoff` ship as separate Prisma migrations.

**Why.** Each migration corresponds to one feature. Easier to review, easier to bisect if something breaks, smaller blast radius on rollback.

**Alternatives.** One combined migration named `add_priority_and_retry`. Slightly less file noise; loses the 1-feature-1-migration property.

**Tradeoffs.** Two migration directories instead of one. Negligible.

### 5.5 Backward compatibility preserved end-to-end

**What.** No existing route signature changed in a breaking way:
- `POST /api/jobs/:id/claim` (by-id) still works exactly as before.
- `GET /api/jobs` payload gained fields (`priority`, `attemptCount`, `maxAttempts`, `nextRetryAt`); existing clients that don't read them are unaffected.
- All new fields have schema defaults, so old test fixtures and any pre-existing data don't need backfill.

**Why.** Even in a take-home, "the dashboard still works" is the cheapest correctness check, and breaking changes for no reason are a smell.

**Alternatives.** Refactor freely on the assumption that nothing depends on it. Rejected on principle.

**Tradeoffs.** None.

---

## 6. Testing Decisions

### 6.1 Unit tests for pure helpers; manual integration testing for routes

**What.** Wrote `src/lib/__tests__/backoff.test.ts` (boundaries, cap, jitter range, deterministic via injected random) and `src/lib/__tests__/priority.test.ts` (round-trip, ordering, type guard). 12 tests total, all green. Routes were verified manually via `curl` against the running dev server, walking the full lifecycle: claim/next → fail → check `nextRetryAt` is set → claim/next again (verifies it skips the backed-off job) → manual retry → completion.

**Why.**
- Backoff math has corner cases (cap, jitter window, attempt 0, very large attempt numbers) that are exactly the kind of thing unit tests catch and integration tests miss.
- The priority round-trip is a one-liner test that prevents silent damage to the rank↔name mapping.
- Route integration tests against a real Prisma client require a test-database harness (separate `DATABASE_URL`, fresh schema per test, transaction-rollback teardown). For a 4–6h budget, that infrastructure cost wasn't worth it relative to a manual `curl` walkthrough that's reproducible from the verification section of `documents/FEATURES.md`.

**Alternatives.**
- **Add HTTP-level integration tests (e.g., Supertest hitting the running Next.js server).** Real and valuable; would have consumed time the README explicitly says can be spent elsewhere.
- **Snapshot the API responses.** Brittle to non-determinism (`createdAt`, IDs) and not particularly useful as a regression signal.

**Tradeoffs.** Route handler regressions wouldn't be caught by `npm test` alone. Mitigation: the manual verification script in `FEATURES.md` is short and deterministic.

### 6.2 Inject `random` and `now` into `backoffDelayMs` and `nextRetryAt`

**What.** Both functions accept optional `random: () => number` and `now: Date` parameters with sensible defaults (`Math.random` and `new Date()`).

**Why.** Lets tests pin the random factor to verify deterministic boundaries (e.g., `random = () => 0.5` neutralizes jitter; `random = () => 0` produces the maximum negative jitter). No mocking framework needed.

**Alternatives.** Mock `Math.random` globally with `jest.spyOn`. Works, but pollutes the test environment and is more typing.

**Tradeoffs.** Two extra parameters in the signature. The defaults make this invisible at every real call site.

---

## 7. Known Limitations

These are choices that were *consciously* deferred. None of them are bugs; they are scope decisions.

| Limitation                                                                                | Why deferred                                                                                          |
|-------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------|
| Stuck-running detection (a worker that crashes mid-`running` leaves the job stuck).       | Needs a "claim lease" timeout and a sweeper. Real, but outside the README's two-feature scope.        |
| Per-error-type retry policy (some failures shouldn't retry).                              | Adds a worker-side flag and a typed-error registry. Flagged as v2 in `documents/FEATURES.md`.         |
| Anti-starvation logic (low-priority jobs can wait indefinitely).                          | Documented as standard queue behavior; manual rebalancing is the v1 escape hatch.                     |
| Audit log of `claimedBy` per attempt (`JobAttempt` doesn't currently store the worker id). | Would be a one-column add. Skipped to keep the v1 schema small.                                       |
| Authentication / authorization on the API.                                                | Same as the original codebase; the README scope is "internal tool." Flagged in `documents/BUSINESS.md`. |
| Webhook notifications + dead-letter queue (Feature C).                                    | Explicit scope choice — see decision 1.1.                                                             |
| UI polish via shadcn (Feature D).                                                         | Explicit scope choice — see decision 1.1.                                                             |
| `JobAttempt` retention policy (today, every attempt is kept forever).                     | At assumed scale, this is fine for years. A retention/archival job is a v2 concern.                    |
| Duplicate `failed` transitions for the same attempt would inflate `attemptCount`.         | Mitigated by the transaction (atomic increment) but not deduplicated. Idempotency keys flagged for v2. |

---

## 8. What I'd do differently with more time

In rough priority order:

1. **Add HTTP-level integration tests** for `claim/next`, the failed-then-requeued lifecycle, and the manual retry endpoint. The `curl` walkthrough is reproducible but not automated.
2. **Stuck-running sweeper.** A small periodic job (or, better, a claim-lease timeout) that returns abandoned-running jobs to `pending`.
3. **Worker id on `JobAttempt`.** One column, real audit value.
4. **Per-job retry strategy.** `retryStrategy: "exponential" | "linear" | "none"` on the Job, with `none` covering the "this should never retry" case cleanly.
5. **Indexes review against real query plans.** SQLite's `EXPLAIN QUERY PLAN` is fast; on a real workload I'd verify the composite index is actually being used by the claim query before assuming it.
6. **Replace the polling dashboard with SSE.** Cleaner UX, lower load.

These all build on the architecture this work establishes; none of them require revisiting the decisions above.
