# DocQueue — Bug Hunt Report

This document is the result of an audit of the DocQueue codebase against the README's claim that "the codebase has at least 5 bugs ranging from subtle to significant."

**Status: identification only — no fixes applied yet.** This is a confirmation report so the findings can be reviewed before any code changes are made.

For each bug below:
- **Where** — file and line(s)
- **What** — the defect itself
- **Why it's a problem** — observable user/system impact
- **Severity** — High / Medium / Low

---

## Summary

| #  | Bug                                                       | File                                              | Severity |
|----|-----------------------------------------------------------|---------------------------------------------------|----------|
| 1  | Pagination skips the first page of results                | `src/app/api/jobs/route.ts:16`                    | High     |
| 2  | `setInterval` leaks and captures stale `page`/`statusFilter` | `src/app/components/JobTable.tsx:58-62`        | High     |
| 3  | Claim is a read-then-write race condition                 | `src/app/api/jobs/[id]/claim/route.ts:19-41`      | High     |
| 4  | Transition allows any status → any status                 | `src/app/api/jobs/[id]/transition/route.ts`       | Medium   |
| 5  | Stats endpoint runs four sequential count queries         | `src/app/api/stats/route.ts:6-9`                  | Medium   |
| 6  | `CreateJobForm.onCreated` is never wired up               | `src/app/page.tsx:16` (caller side)               | Medium   |
| 7  | `StatsCards` fetches once and never refreshes             | `src/app/components/StatsCards.tsx:24-28`         | Low      |
| 8  | `POST /api/jobs` has no server-side input validation      | `src/app/api/jobs/route.ts:34-46`                 | Low      |
| 9  | Transition route doesn't pre-check job existence          | `src/app/api/jobs/[id]/transition/route.ts:31-34` | Low      |

That is **9 distinct issues**, well above the README's "at least 5" floor. The README only requires fixing 3, so the report below ranks them so we can pick the most impactful ones to actually address.

---

## Bug 1 — Pagination skips the first page (HIGH)

**Where:** `src/app/api/jobs/route.ts:16`

```ts
const page = parseInt(searchParams.get("page") || "1");
...
const jobs = await prisma.job.findMany({
  where,
  orderBy: { createdAt: "desc" },
  skip: page * pageSize,   // ← bug
  take: pageSize,
});
```

**What's wrong:** `page` defaults to `1` (1-indexed), and the UI in `JobTable.tsx` also passes `page = 1` for the first page. But `skip: page * pageSize` is 0-indexed math, so when `page = 1` the query skips the first 10 records. The user *never sees* the 10 most recent jobs on page 1.

**Why it's a problem:** Silent data loss in the UI. New jobs created from the form (which insert with `createdAt = now()`) don't appear on page 1 of the dashboard. The seeded fixtures (10 jobs) plus the off-by-one is exactly why the table can render empty when the seed produces only 10 records.

**Fix sketch:** `skip: (page - 1) * pageSize`. Add a guard so `page < 1` doesn't produce a negative skip.

---

## Bug 2 — `setInterval` leaks and uses stale state (HIGH)

**Where:** `src/app/components/JobTable.tsx:58-62`

```tsx
// is returned, so intervals stack up on each re-render and are never
useEffect(() => {
  setInterval(() => {
    fetchJobs(page, statusFilter);
  }, 5000);
}, []);
```

**What's wrong:** Two distinct defects in five lines:

1. **No cleanup function returned from the effect.** Each remount (React 18 strict mode in dev double-invokes effects, and HMR remounts on every save) creates a new interval that is never cleared. Intervals accumulate and the page eventually fires multiple `fetch` calls per second.
2. **Empty dependency array captures stale state.** The closure inside `setInterval` holds the *initial* `page` and `statusFilter` values forever. So even if the user navigates to page 3 or filters by `failed`, the polling fetch still requests page 1 with no filter. The visible table therefore alternates between what the user asked for (driven by the `[page, statusFilter]` effect on line 53) and what the interval fetches (driven by stale captures).

The dangling comment fragment on line 57 confirms this was a known-but-incomplete area of the code.

**Why it's a problem:** Memory leak, request amplification, and visibly wrong data — the user's filter selection appears to "reset itself" every five seconds.

**Fix sketch:** Return a cleanup function that calls `clearInterval`, and put `page` / `statusFilter` (or just `fetchJobs`, memoized) in the dependency array.

---

## Bug 3 — Claim is a read-then-write race condition (HIGH)

**Where:** `src/app/api/jobs/[id]/claim/route.ts:19-41`

```ts
const job = await prisma.job.findUnique({ where: { id: params.id } });
if (!job)              return 404;
if (job.status !== "pending") return 409;

const updatedJob = await prisma.job.update({
  where: { id: params.id },
  data: { status: "running", claimedBy: workerId, claimedAt: new Date() },
});
```

**What's wrong:** The check (`status === "pending"`) and the write (`update`) happen in two separate, unwrapped statements. Two workers can both call `findUnique`, both observe `pending`, and both run `update`. The second write silently overwrites the first worker's `claimedBy` and `claimedAt`, so two workers believe they own the same job — exactly the failure mode a queue is supposed to prevent.

SQLite's serialized writer reduces the window but does not eliminate the bug; the application logic is wrong regardless of the engine.

**Why it's a problem:** Duplicate processing of a job. In a real pipeline this means the same document is OCR'd twice, the same webhook fires twice, the same external charge is incurred twice. The whole point of a queue is single-claim semantics.

**Fix sketch:** Use a conditional `updateMany` so the database enforces the precondition atomically:

```ts
const result = await prisma.job.updateMany({
  where: { id: params.id, status: "pending" },
  data: { status: "running", claimedBy: workerId, claimedAt: new Date() },
});
if (result.count === 0) {
  // either job doesn't exist or wasn't pending — distinguish with a follow-up findUnique for the 404 vs 409 distinction
}
```

---

## Bug 4 — Transition allows any status → any status (MEDIUM)

**Where:** `src/app/api/jobs/[id]/transition/route.ts`

**What's wrong:** The route validates that the *new* status is one of the four allowed values, but it does not check the *current* status. There is no rejection of invalid transitions like:

- `completed → pending` (resurrects a finished job)
- `failed → running` (skips a fresh claim, leaves stale `claimedBy`)
- `pending → completed` (skips work entirely)

It also never **clears** previously-set fields when transitioning out of their state. A `failed` job moved back to `pending` keeps its old `errorMessage`. A `completed` job re-run keeps its old `completedAt` until completion is set again.

**Why it's a problem:** The "state machine" only exists in documentation, not in the code. Stale fields confuse the dashboard and the worker contract: a `pending` job displaying an `errorMessage` from a previous run is misleading.

**Fix sketch:** Define the legal transitions explicitly (`pending → running`, `running → completed`, `running → failed`, possibly `failed → pending` for retry) and reject anything else with 409. Clear `errorMessage` when leaving `failed`; clear `completedAt` when leaving `completed`.

---

## Bug 5 — Stats endpoint runs four sequential count queries (MEDIUM)

**Where:** `src/app/api/stats/route.ts:6-9`

```ts
const pending   = await prisma.job.count({ where: { status: "pending" } });
const running   = await prisma.job.count({ where: { status: "running" } });
const completed = await prisma.job.count({ where: { status: "completed" } });
const failed    = await prisma.job.count({ where: { status: "failed" } });
```

**What's wrong:** Four `await`s in series → four full DB round-trips, even though they're independent. The five `recentFailures` query that follows is also serial against this chain.

**Why it's a problem:** Pure latency cost. At SQLite scale on localhost it's milliseconds, but on a real DB across a network this is ~4× the necessary latency for the same data. With AI workloads being added (Feature C webhooks, etc.), the dashboard becomes a bottleneck.

**Fix sketch:** Either parallelize with `Promise.all([...])`, or replace with a single `groupBy` query:

```ts
const grouped = await prisma.job.groupBy({ by: ["status"], _count: true });
```

---

## Bug 6 — `CreateJobForm.onCreated` is never wired up (MEDIUM)

**Where:** `src/app/components/CreateJobForm.tsx:5,39` (the prop) and `src/app/page.tsx:16` (the missing wiring)

```tsx
// page.tsx
<CreateJobForm />   // ← no onCreated passed
```

**What's wrong:** `CreateJobForm` accepts an optional `onCreated` callback and calls it after a successful create — but `page.tsx` never passes one. The result: after creating a job, the table shows nothing new until the next polling tick (and per Bug 2, that polling tick is fetching the wrong filter anyway).

**Why it's a problem:** The user clicks "Create Job", sees the form clear, and then… nothing visibly happens. They reasonably assume the create failed. Combined with Bug 1, even when the polling tick lands the new job is on page-2-that-claims-to-be-page-1.

**Fix sketch:** Lift the `JobTable` refresh handler to `page.tsx` (or use a context / a shared state hook) so `<CreateJobForm onCreated={refresh} />` triggers an immediate `JobTable` refetch.

---

## Bug 7 — `StatsCards` fetches once, never refreshes (LOW)

**Where:** `src/app/components/StatsCards.tsx:24-28`

```tsx
useEffect(() => {
  fetch("/api/stats")
    .then((res) => res.json())
    .then(setStats);
}, []);
```

**What's wrong:** Fired once on mount, never again. Meanwhile `JobTable` polls every 5s. The two views diverge: a job created and visible in the table won't move the "Pending" tile until the page is reloaded.

**Why it's a problem:** Inconsistent dashboard. The "Recent Failures" panel never picks up a new failure during a session.

**Fix sketch:** Either add a polling effect (mirroring the table's, but written correctly per Bug 2), or react to a shared "jobs changed" event so both components refetch in lockstep.

---

## Bug 8 — `POST /api/jobs` has no server-side validation (LOW)

**Where:** `src/app/api/jobs/route.ts:34-46`

```ts
export async function POST(request: NextRequest) {
  const body = await request.json();
  const job = await prisma.job.create({
    data: {
      title: body.title,
      description: body.description,
      documentUrl: body.documentUrl,
    },
  });
  return NextResponse.json(job, { status: 201 });
}
```

**What's wrong:** `title` is required by the Prisma schema (non-nullable `String`), but the route doesn't check for it. An API client that omits `title` (or sends it as `null`) gets a generic 500 from a Prisma exception instead of a clean 400 with a descriptive error.

The form has client-side validation, but anyone bypassing the form (curl, Postman, tests) hits the unhandled path.

**Why it's a problem:** API contract violation. Returning 500 on user error is misleading to clients and noisy in error logs.

**Fix sketch:** Validate the body explicitly before the create — minimum check that `title` is a non-empty trimmed string. (A schema validator like Zod would generalize this across all routes.)

---

## Bug 9 — Transition route doesn't pre-check job existence (LOW)

**Where:** `src/app/api/jobs/[id]/transition/route.ts:31-34`

**What's wrong:** Unlike the claim route, transition goes straight to `prisma.job.update` without a `findUnique` first. If `params.id` doesn't match any job, Prisma throws `P2025` (record not found) and Next.js returns a 500.

**Why it's a problem:** Same shape as Bug 8 — wrong status code for a client error. A non-existent id is a 404, not a 500.

**Fix sketch:** Either pre-check with `findUnique`, or catch `P2025` from Prisma and translate it to a 404. (The conditional `updateMany` pattern from Bug 3 is also a clean way: a `count === 0` result means "no such job in a state we'd accept.")

---

## Recommended Fix Order

If we're picking three for the README's "fix at least 3" requirement, the highest-impact set is:

1. **Bug 2** (polling leak/stale state) — most user-visible, breaks filters, and the existing comment fragment confirms intent.
2. **Bug 3** (claim race) — only correctness bug that can corrupt data; the queue's defining invariant.
3. **Bug 1** (pagination off-by-one) — cheap to fix and silently hides every newly-created job from the dashboard's first page.

Bugs 4 and 6 are strong runner-ups if there's time, since they're both visible to the user and small in scope.

---

## Confirmation

Awaiting confirmation before applying fixes. Once these findings are signed off, the next step is to fix the chosen subset, with each fix carrying an in-code comment in the format the README specifies (what the bug was, why it was a problem, how the fix addresses it).
