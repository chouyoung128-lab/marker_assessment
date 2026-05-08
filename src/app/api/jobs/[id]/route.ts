import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/jobs/:id
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const job = await prisma.job.findUnique({
    where: { id: params.id },
  });

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  return NextResponse.json(job);
}

// PATCH /api/jobs/:id — update job fields
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json();

  const job = await prisma.job.update({
    where: { id: params.id },
    data: {
      title: body.title,
      description: body.description,
      documentUrl: body.documentUrl,
    },
  });

  return NextResponse.json(job);
}
