import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/types";

// POST /api/jobs/:id/claim — a worker claims a specific job for processing
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json();
  const workerId = body.workerId;

  if (!workerId) {
    return NextResponse.json(
      { error: "workerId is required" },
      { status: 400 }
    );
  }

  // Bug fix: the previous findUnique-then-update sequence let two concurrent
  // workers both observe `pending` and both write `running`, so the same job
  // could be claimed twice. A conditional updateMany makes the precondition
  // atomic at the DB level — only one caller's update will match.
  const claim = await prisma.job.updateMany({
    where: { id: params.id, status: "pending" },
    data: {
      status: "running",
      claimedBy: workerId,
      claimedAt: new Date(),
    },
  });

  if (claim.count === 0) {
    // Distinguish 404 (no such job) from 409 (job exists but already claimed).
    const existing = await prisma.job.findUnique({ where: { id: params.id } });
    if (!existing) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Job is not available for claiming" },
      { status: 409 }
    );
  }

  const updatedJob = await prisma.job.findUnique({ where: { id: params.id } });
  return NextResponse.json(updatedJob ? serializeJob(updatedJob) : null);
}
