import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/jobs/:id/attempts — full retry history for a job.
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const job = await prisma.job.findUnique({
    where: { id: params.id },
    select: { id: true },
  });
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const attempts = await prisma.jobAttempt.findMany({
    where: { jobId: params.id },
    orderBy: { attemptNumber: "desc" },
  });

  return NextResponse.json({ attempts });
}
