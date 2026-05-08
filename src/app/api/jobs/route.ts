import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  isPriorityName,
  priorityNameToRank,
  type PriorityName,
} from "@/lib/priority";
import { serializeJob } from "@/lib/types";

// GET /api/jobs — list jobs with pagination, optional status + priority filters
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  // Bug fix: page is 1-indexed in the UI, so skip must be (page - 1) * pageSize.
  // Previously `page * pageSize` silently hid the first page of jobs.
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const pageSize = parseInt(searchParams.get("pageSize") || "10");
  const status = searchParams.get("status");
  const priorityParam = searchParams.get("priority");

  const where: { status?: string; priority?: number } = {};
  if (status) where.status = status;
  if (priorityParam) {
    if (!isPriorityName(priorityParam)) {
      return NextResponse.json(
        { error: `Invalid priority. Must be one of: critical, high, normal, low` },
        { status: 400 }
      );
    }
    where.priority = priorityNameToRank(priorityParam);
  }

  const jobs = await prisma.job.findMany({
    where,
    orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });

  const total = await prisma.job.count({ where });

  return NextResponse.json({
    jobs: jobs.map(serializeJob),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  });
}

// POST /api/jobs — create a new job
export async function POST(request: NextRequest) {
  const body = await request.json();

  if (typeof body.title !== "string" || body.title.trim().length === 0) {
    return NextResponse.json(
      { error: "title is required" },
      { status: 400 }
    );
  }

  let priorityRank = priorityNameToRank("normal");
  if (body.priority !== undefined) {
    if (!isPriorityName(body.priority)) {
      return NextResponse.json(
        { error: `Invalid priority. Must be one of: critical, high, normal, low` },
        { status: 400 }
      );
    }
    priorityRank = priorityNameToRank(body.priority as PriorityName);
  }

  const job = await prisma.job.create({
    data: {
      title: body.title.trim(),
      description: body.description ?? null,
      documentUrl: body.documentUrl ?? null,
      priority: priorityRank,
    },
  });

  return NextResponse.json(serializeJob(job), { status: 201 });
}
