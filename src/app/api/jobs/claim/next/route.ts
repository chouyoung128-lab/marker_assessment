import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/types";

// POST /api/jobs/claim/next — atomically claim the next available job, ordered
// by priority desc, createdAt asc. This is where priority semantics live; the
// existing /api/jobs/:id/claim is preserved for callers that want a specific job.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const workerId = body.workerId;

  if (!workerId) {
    return NextResponse.json(
      { error: "workerId is required" },
      { status: 400 }
    );
  }

  // Two-step: pick the highest-priority pending candidate (excluding jobs whose
  // backoff hasn't elapsed yet), then conditionally update by id+status so the
  // write is atomic. If another worker beat us to the candidate, the update
  // affects 0 rows and the caller can retry.
  const now = new Date();
  const candidate = await prisma.job.findFirst({
    where: {
      status: "pending",
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });

  if (!candidate) {
    return new NextResponse(null, { status: 204 });
  }

  const claim = await prisma.job.updateMany({
    where: {
      id: candidate.id,
      status: "pending",
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    data: {
      status: "running",
      claimedBy: workerId,
      claimedAt: new Date(),
    },
  });

  if (claim.count === 0) {
    // Lost the race. Tell the caller to try again rather than looping
    // server-side, which would muddy timeouts and hide contention.
    return NextResponse.json(
      { error: "Lost race to claim; retry" },
      { status: 409 }
    );
  }

  const claimed = await prisma.job.findUnique({ where: { id: candidate.id } });
  return NextResponse.json(claimed ? serializeJob(claimed) : null);
}
