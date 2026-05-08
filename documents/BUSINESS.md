# DocQueue — Business Overview

This document describes DocQueue from a product and business perspective: what problem it solves, who it serves, why it exists, and how its success should be measured. It is a companion to `ARCHITECTURE.md`, which covers the technical implementation.

---

## 1. Product Purpose

### The Problem

Modern operations teams sit on a steady stream of document-processing work — invoices to OCR, contracts to scan for clauses, PDFs to summarize, surveys to analyze, tickets to classify, PII to redact. Today this work is typically handled by:

- **Ad-hoc scripts** triggered manually, with no shared visibility into what's running or what failed.
- **Email and chat threads** that act as the de facto queue — fragile, untracked, and impossible to audit.
- **Heavyweight enterprise platforms** (workflow engines, BPM suites) that are over-engineered, expensive, and slow to onboard for a single team's workload.

The result is the same in every variant: work gets lost, retries are inconsistent, nobody can answer "is it done yet?", and failures are discovered hours after they happened.

### What DocQueue Does

DocQueue is a **lightweight internal queue and dashboard for document-processing jobs**. A team submits a job describing a document, the job moves through a clear lifecycle (`pending → running → completed | failed`), and a dashboard gives everyone real-time visibility into the queue.

It is intentionally narrow:
- One job model, one queue, one dashboard.
- HTTP API for workers to claim and report — no SDK lock-in.
- Self-hosted, single-process, runs on SQLite for simplicity.

It is **not** a general workflow engine, not a BPM tool, not a competitor to Airflow, Temporal, or Camunda. The product wins by being small enough to deploy in an afternoon and obvious enough that a new engineer can read the whole codebase before lunch.

---

## 2. Target Audience

### Primary Users

| Persona             | Role                                                                 | What they need from DocQueue                                            |
|---------------------|----------------------------------------------------------------------|-------------------------------------------------------------------------|
| **Ops Analyst**     | Submits documents, monitors progress, escalates failures.            | A clear dashboard, a simple "create job" form, visible failure reasons. |
| **Worker Service**  | Automated process (OCR pipeline, LLM extractor, translation engine). | A stable HTTP API to claim work and report results.                     |
| **Team Lead**       | Owns the throughput and reliability of the document pipeline.        | Stats at a glance, recent failure list, ability to spot bottlenecks.    |
| **On-call Engineer**| Responds when the pipeline stalls.                                   | A single page that shows what's stuck, what failed, and why.            |

### Secondary Users

- **Compliance / Audit:** needs an after-the-fact record of what was processed, by whom, and when.
- **Product / Finance:** wants aggregate volume and failure-rate reporting to decide on capacity.

### Who DocQueue Is *Not* For

- Public-internet end users. There is no authentication layer; the tool assumes a trusted internal network.
- Workflows with complex branching, human approval steps, or long-running multi-stage orchestration. Use a real workflow engine.
- High-throughput pipelines (>100 jobs/sec sustained). SQLite and a single-process Next.js app are deliberately right-sized for tens to low-thousands of jobs per day.

---

## 3. Business Goals

### Strategic Goals

1. **Replace ad-hoc tracking with a single source of truth.** Every document-processing job in the company should live in DocQueue — not in email, not in a shared spreadsheet, not in a developer's terminal.
2. **Reduce time-to-detect for pipeline failures.** A failed job should be visible on the dashboard within seconds, not discovered hours later by a downstream consumer.
3. **Lower the bar for new pipelines.** A team that wants to start tracking a new document workflow should be able to onboard in under an hour: one POST to create, one POST to claim, one POST to transition.

### Operational Goals

- **Visibility:** anyone with dashboard access can see queue depth, in-flight work, and recent failures without running a query.
- **Auditability:** every job carries who claimed it, when it started, when it finished, and (on failure) why.
- **Predictability:** the lifecycle is the same for every job type, so on-call playbooks generalize.

### Non-Goals

- Multi-tenant SaaS. DocQueue is single-tenant, single-team, single-deployment.
- Becoming a workflow engine. If a use case needs branching or DAGs, it has outgrown DocQueue.
- UI polish for external customers. The dashboard is an internal tool first; consumer-grade polish is explicitly deferred (see Feature D in `README.md`).

---

## 4. Use Cases

The seeded data in `prisma/seed.ts` reflects the intended scope. Representative jobs:

- **Financial reporting:** "Process Q3 Financial Report" — extract tables and figures from a PDF.
- **Survey analysis:** "Analyze Customer Survey Results" — parse responses, generate summary stats.
- **OCR:** "OCR Scanned Invoices Batch #47" — bulk image-to-text on scanned invoices.
- **Translation:** "Translate Product Manual to Spanish" — long-running translation job.
- **Compliance extraction:** "Extract Compliance Clauses" — pull regulated language from vendor contracts.
- **Summarization:** "Summarize Board Meeting Minutes" — generate executive summary.
- **Classification:** "Classify Support Tickets" — auto-label tickets by category and priority.
- **PII redaction:** "Redact PII from Legal Documents" — find and mask personal information.
- **Schema documentation:** "Generate Data Dictionary" — turn a schema dump into human-readable docs.
- **Claims processing:** "Process Insurance Claims Batch" — extract structured data from claim forms.

Common shape across all of these: a document arrives, a worker performs a deterministic-or-AI-assisted transformation, the result is stored elsewhere, and DocQueue tracks the lifecycle.

---

## 5. Value Proposition

### For the Ops Analyst
> "I can see what's running, what's done, and what failed — in one place — without asking an engineer."

### For the Worker Service
> "I have a stable HTTP contract: claim a job, do the work, report the outcome. No queue library to integrate, no broker to operate."

### For the Team Lead
> "I can answer 'how is the pipeline today?' in five seconds with a glance at the dashboard."

### For the On-call Engineer
> "When something is wrong, the failure is on the front page with the error message. I don't have to grep logs to start triage."

### For the Business
> "We replaced a fragile mix of cron jobs and chat threads with a single auditable system, in days, not quarters."

---

## 6. Success Metrics

### Adoption Metrics

- **Number of distinct workers** writing to the API (claim/transition events from unique `workerId` values).
- **Number of distinct job types / titles** being submitted (proxy for breadth of teams using it).
- **Daily job volume** — total jobs created per day.

### Reliability Metrics

- **Failure rate** — `failed / (completed + failed)` over a rolling 7-day window. Target: trending down or stable.
- **Time-to-claim** — interval between `createdAt` and `claimedAt`. A growing time-to-claim signals worker capacity is undersized.
- **Time-to-complete** — interval between `claimedAt` and `completedAt`. Per-job-type baseline; alert on regressions.
- **Stuck-job count** — jobs in `running` state for longer than the expected p99 for their type. These usually indicate a crashed worker.

### Operational Metrics

- **Dashboard MAU** — distinct humans hitting `/` per month. A flat or rising number means the tool is part of the team's daily routine.
- **Time-to-onboard** — wall-clock time from "we want to track this pipeline" to "first job in DocQueue." Target: under one hour.

### Anti-metrics (things we explicitly do *not* optimize for)

- Total feature count.
- UI sophistication beyond what an internal user needs.
- Throughput records — DocQueue is sized for clarity, not scale.

---

## 7. Stakeholders

| Stakeholder         | Interest                                                          | Engagement                                |
|---------------------|-------------------------------------------------------------------|-------------------------------------------|
| Operations team     | Day-to-day primary user.                                          | Weekly review of failure trends.          |
| Engineering         | Owns the codebase, integrates new worker types.                   | Owns roadmap, on-call rotation.           |
| Compliance / Legal  | Cares that PII-redaction and contract jobs are auditable.         | Quarterly audit of job history.           |
| Finance / Capacity  | Tracks volume to decide on worker fleet size and AI-API budgets.  | Monthly volume report.                    |
| Security            | Cares that internal access controls are sufficient.               | Reviews any change that exposes the API.  |

---

## 8. Constraints and Assumptions

### Assumptions

- The deployment runs inside a trusted network (VPN, private cluster, or office network). There is no end-user authentication.
- Workers are cooperative and will report transitions reliably. DocQueue does not currently re-queue jobs that workers abandon mid-`running`.
- Daily volume is in the hundreds-to-low-thousands. SQLite is appropriate at this scale.
- One team owns the deployment. Multi-team isolation, if needed, is handled by running multiple instances.

### Constraints

- **Single-process, single-database.** No horizontal scaling story for the API tier.
- **No built-in worker runtime.** DocQueue tracks jobs; it does not execute them. Worker processes are deployed and operated separately.
- **No SLA guarantees today.** This is an internal tool; reliability is best-effort and improving.
- **English-only UI copy.** Localization is not on the roadmap.

---

## 9. Roadmap Themes

(Drawn from the open feature work in `README.md` — these are themes, not commitments.)

- **Prioritization** — let critical jobs jump the queue ahead of routine batch work.
- **Resilience** — automatic retry with exponential backoff, dead-letter handling for permanently failed deliveries.
- **Integration** — outbound webhooks so downstream systems learn about completion/failure without polling.
- **Polish** — modernize the UI for stakeholders who are not engineers.

Each theme is scored against the core question: *does it make DocQueue a better single-source-of-truth for document jobs, or does it pull DocQueue toward becoming a workflow engine?* Anything in the second category is rejected.

---

## 10. Summary

DocQueue exists to give one team one clear answer to one question: **"what's the state of our document-processing pipeline right now?"** It earns its keep by being narrow, obvious, and fast to adopt. The product's discipline is in saying no to scope that would turn it into a generic workflow tool — every successful future change should make the queue clearer, not bigger.
