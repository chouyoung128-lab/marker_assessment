# Take-Home Assessment: DocQueue

## Overview

DocQueue is a small internal tool for managing document processing jobs. Users submit documents, they enter a processing queue, and their status is tracked through completion or failure.

**The codebase works** but it has problems. You can run it, create jobs, and view the dashboard but it has critical bugs and it's missing features we need.

Your job is to **find and fix bugs**, **implement new features**, and **explain your decisions**.

**Time expectation:** 4–6 hours. We'd rather see thoughtful, well-explained work on fewer items than a rushed attempt at everything.

**AI usage:** You may use AI tools (Copilot, ChatGPT, Claude, etc.). We expect you to. What we care about is whether you understand and can defend every line of code you submit. You'll walk us through your work in a 30-minute follow-up call.

---

## Getting Started

```bash
# Install dependencies
npm install

# Set up the database (uses SQLite for simplicity)
cp .env.example .env
npx prisma migrate dev --name init
npx prisma db seed

# Run the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). You should see a dashboard with some seeded jobs.

---

## Part 1: Bug Hunting

This codebase has **at least 5 bugs** ranging from subtle to significant. Some are logic errors, some are performance issues, some are correctness problems.

**Deliverable:** Fix at least 3 bugs. For each bug, add a brief comment in the code explaining:
- What the bug was
- Why it's a problem
- How your fix addresses it

---

## Part 2: Feature Implementation

Implement **2 of the following 4 features**. Pick whichever two you find most interesting.

### Feature A: Job Priorities

Jobs should support priority levels (`critical`, `high`, `normal`, `low`). Higher-priority jobs should be processed before lower-priority ones. The dashboard should display priority and allow filtering by it.

### Feature B: Retry with Backoff

Failed jobs should be retryable with configurable max attempts and exponential backoff. Each retry attempt should be logged with its timestamp and error message.

### Feature C: Webhook Notifications

When a job completes or fails, the system should send a webhook to a configurable URL. Webhooks should be retried on failure with a dead-letter queue for permanently failed deliveries.

### Feature D: Improved UI

This app may be exposed to end users so it needs to be polished before release. Implement shadcn to modernize the design and improve the user experience. 

---

## Part 3: Decisions Document

Create a `DECISIONS.md` file in the project root. For each significant decision you made, explain:

1. **What** you decided
2. **Why** you chose that approach
3. **What alternatives** you considered
4. **What tradeoffs** you accepted

This is the most important deliverable. We want to see how you think about engineering decisions, not just whether you can write working code.

---

## Part 4: Tests

Write tests for the most critical paths in your implementation. We don't expect 100% coverage but we want to see that you know *what* to test and *how* to test it effectively.

---

## Evaluation Criteria

In rough priority order:

1. **Decision-making:** Are your tradeoffs reasonable? Can you articulate why?
2. **Bug identification:** Did you find the real problems, not just surface issues?
3. **Code quality:** Is it readable, well-structured, and maintainable?
4. **Feature completeness:** Do your features work and handle edge cases?
5. **Testing:** Are the right things tested in a meaningful way?

We explicitly do **not** care about:
- Completing every single item
- Clever one-liners or micro-optimizations

---

## Submission

1. Push your work to a private GitHub repo and invite us
2. Ensure `DECISIONS.md` is in the repo root
3. Include setup instructions if you changed anything about the dev environment

We'll review your submission and schedule a 30-minute call where you'll walk us through your work. We'll ask questions like "why did you choose X over Y?" and "what would you do differently with more time?"

---

## Tech Stack

- **Framework:** Next.js 14
- **Language:** TypeScript
- **ORM:** Prisma
- **Database:** SQLite
- **Styling:** Tailwind CSS
