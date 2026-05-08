import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET /api/stats — dashboard statistics
export async function GET() {
  const now = new Date();

  // Bug fix: previously these ran sequentially as four awaits, costing four
  // round-trips for independent counts. Promise.all parallelizes them; the
  // Prisma client multiplexes onto the same connection so this is a real win.
  const [pending, running, completed, failed, scheduledRetry, recentFailures] =
    await Promise.all([
      prisma.job.count({ where: { status: "pending" } }),
      prisma.job.count({ where: { status: "running" } }),
      prisma.job.count({ where: { status: "completed" } }),
      prisma.job.count({ where: { status: "failed" } }),
      // Pending jobs whose backoff window hasn't elapsed yet — they're in the
      // queue but not eligible to be claimed until nextRetryAt passes.
      prisma.job.count({
        where: { status: "pending", nextRetryAt: { gt: now } },
      }),
      prisma.job.findMany({
        where: { status: "failed" },
        orderBy: { updatedAt: "desc" },
        take: 5,
        select: {
          id: true,
          title: true,
          errorMessage: true,
          updatedAt: true,
        },
      }),
    ]);

  const total = pending + running + completed + failed;

  return NextResponse.json({
    counts: { pending, running, completed, failed, total, scheduledRetry },
    recentFailures,
  });
}
