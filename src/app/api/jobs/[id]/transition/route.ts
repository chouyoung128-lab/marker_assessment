import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isJobStatus, serializeJob } from "@/lib/types";
import { nextRetryAt } from "@/lib/backoff";

// POST /api/jobs/:id/transition — transition a job to a new status.
//
// Feature B retry logic lives here: when a worker reports a failure, this
// route decides — atomically with the JobAttempt log write — whether the job
// is requeued for another attempt or marked terminally failed.
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json();
  const { status, errorMessage } = body;

  if (!isJobStatus(status)) {
    return NextResponse.json(
      { error: `Invalid status. Must be one of: pending, running, completed, failed` },
      { status: 400 }
    );
  }

  const existing = await prisma.job.findUnique({ where: { id: params.id } });
  if (!existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const now = new Date();

  // Handle terminal-or-retry on failure, plus attempt logging on completion,
  // in a single transaction so the JobAttempt row and the Job state flip
  // never get out of sync.
  if (status === "failed") {
    const attemptNumber = existing.attemptCount + 1;
    const willRetry = attemptNumber < existing.maxAttempts;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.jobAttempt.create({
        data: {
          jobId: existing.id,
          attemptNumber,
          startedAt: existing.claimedAt ?? now,
          endedAt: now,
          outcome: "failed",
          errorMessage: errorMessage ?? null,
        },
      });

      if (willRetry) {
        // Requeue: status returns to "pending" with a future nextRetryAt.
        // claimedBy/claimedAt cleared so the dashboard reflects "available
        // again, scheduled". errorMessage kept so the most recent reason is
        // visible without joining JobAttempt.
        return tx.job.update({
          where: { id: existing.id },
          data: {
            status: "pending",
            attemptCount: attemptNumber,
            nextRetryAt: nextRetryAt(attemptNumber + 1, now),
            claimedBy: null,
            claimedAt: null,
            errorMessage: errorMessage ?? null,
          },
        });
      }

      // Terminal failure: budget exhausted.
      return tx.job.update({
        where: { id: existing.id },
        data: {
          status: "failed",
          attemptCount: attemptNumber,
          nextRetryAt: null,
          errorMessage: errorMessage ?? null,
        },
      });
    });

    return NextResponse.json(serializeJob(updated));
  }

  if (status === "completed") {
    const attemptNumber = existing.attemptCount + 1;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.jobAttempt.create({
        data: {
          jobId: existing.id,
          attemptNumber,
          startedAt: existing.claimedAt ?? now,
          endedAt: now,
          outcome: "succeeded",
          errorMessage: null,
        },
      });

      return tx.job.update({
        where: { id: existing.id },
        data: {
          status: "completed",
          attemptCount: attemptNumber,
          completedAt: now,
          nextRetryAt: null,
        },
      });
    });

    return NextResponse.json(serializeJob(updated));
  }

  // Other transitions (pending / running) — straightforward field update.
  const job = await prisma.job.update({
    where: { id: params.id },
    data: { status },
  });
  return NextResponse.json(serializeJob(job));
}
