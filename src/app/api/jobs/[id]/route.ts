import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isPriorityName, priorityNameToRank } from "@/lib/priority";
import { serializeJob } from "@/lib/types";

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

  return NextResponse.json(serializeJob(job));
}

// PATCH /api/jobs/:id — update job fields
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await request.json();

  const data: {
    title?: string;
    description?: string | null;
    documentUrl?: string | null;
    priority?: number;
  } = {};

  if (body.title !== undefined) data.title = body.title;
  if (body.description !== undefined) data.description = body.description;
  if (body.documentUrl !== undefined) data.documentUrl = body.documentUrl;
  if (body.priority !== undefined) {
    if (!isPriorityName(body.priority)) {
      return NextResponse.json(
        { error: `Invalid priority. Must be one of: critical, high, normal, low` },
        { status: 400 }
      );
    }
    data.priority = priorityNameToRank(body.priority);
  }

  const existing = await prisma.job.findUnique({ where: { id: params.id } });
  if (!existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const job = await prisma.job.update({
    where: { id: params.id },
    data,
  });

  return NextResponse.json(serializeJob(job));
}
