import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/types";

// POST /api/jobs/:id/retry — manual retry. Resets nextRetryAt to null
// (immediately eligible) and sets status back to "pending". Optionally bumps
// maxAttempts so a previously-exhausted job can run again.
//
// Useful for ops: a failed job whose root cause has been fixed externally
// can be re-queued without creating a new job.
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json().catch(() => ({}));
  const bumpMaxAttempts = typeof body.maxAttempts === "number" ? body.maxAttempts : undefined;

  const existing = await prisma.job.findUnique({ where: { id: params.id } });
  if (!existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (existing.status === "running") {
    return NextResponse.json(
      { error: "Cannot retry a job that is currently running" },
      { status: 409 }
    );
  }

  const updated = await prisma.job.update({
    where: { id: params.id },
    data: {
      status: "pending",
      nextRetryAt: null,
      claimedBy: null,
      claimedAt: null,
      maxAttempts:
        bumpMaxAttempts !== undefined && bumpMaxAttempts > existing.maxAttempts
          ? bumpMaxAttempts
          : existing.maxAttempts,
    },
  });

  return NextResponse.json(serializeJob(updated));
}
