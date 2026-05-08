import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/jobs — list jobs with pagination
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const page = parseInt(searchParams.get("page") || "1");
  const pageSize = parseInt(searchParams.get("pageSize") || "10");
  const status = searchParams.get("status");

  const where = status ? { status } : {};

  const jobs = await prisma.job.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: page * pageSize,
    take: pageSize,
  });

  const total = await prisma.job.count({ where });

  return NextResponse.json({
    jobs,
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

  const job = await prisma.job.create({
    data: {
      title: body.title,
      description: body.description,
      documentUrl: body.documentUrl,
    },
  });

  return NextResponse.json(job, { status: 201 });
}
