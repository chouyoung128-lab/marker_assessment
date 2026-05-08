import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/stats — dashboard statistics
export async function GET() {
  const pending = await prisma.job.count({ where: { status: "pending" } });
  const running = await prisma.job.count({ where: { status: "running" } });
  const completed = await prisma.job.count({ where: { status: "completed" } });
  const failed = await prisma.job.count({ where: { status: "failed" } });

  const total = pending + running + completed + failed;

  // Also fetch recent failures for the dashboard
  const recentFailures = await prisma.job.findMany({
    where: { status: "failed" },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: {
      id: true,
      title: true,
      errorMessage: true,
      updatedAt: true,
    },
  });

  return NextResponse.json({
    counts: { pending, running, completed, failed, total },
    recentFailures,
  });
}
