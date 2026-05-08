import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// POST /api/jobs/:id/transition — transition a job to a new status
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json();
  const { status, errorMessage } = body;

  const validStatuses = ["pending", "running", "completed", "failed"];

  if (!validStatuses.includes(status)) {
    return NextResponse.json(
      { error: `Invalid status. Must be one of: ${validStatuses.join(", ")}` },
      { status: 400 }
    );
  }

  const data: Record<string, unknown> = { status };

  if (status === "completed") {
    data.completedAt = new Date();
  }

  if (status === "failed" && errorMessage) {
    data.errorMessage = errorMessage;
  }

  const job = await prisma.job.update({
    where: { id: params.id },
    data,
  });

  return NextResponse.json(job);
}
