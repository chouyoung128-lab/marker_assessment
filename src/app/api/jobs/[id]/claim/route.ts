import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST /api/jobs/:id/claim — a worker claims a job for processing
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

  const job = await prisma.job.findUnique({
    where: { id: params.id },
  });

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.status !== "pending") {
    return NextResponse.json(
      { error: "Job is not available for claiming" },
      { status: 409 }
    );
  }

  const updatedJob = await prisma.job.update({
    where: { id: params.id },
    data: {
      status: "running",
      claimedBy: workerId,
      claimedAt: new Date(),
    },
  });

  return NextResponse.json(updatedJob);
}
