"use client";

import { useState, useEffect } from "react";
import { PRIORITY_NAMES, type PriorityName } from "@/lib/priority";

type Job = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: PriorityName;
  documentUrl: string | null;
  createdAt: string;
  claimedBy: string | null;
  claimedAt: string | null;
  completedAt: string | null;
  errorMessage: string | null;
  maxAttempts: number;
  attemptCount: number;
  nextRetryAt: string | null;
};

function formatRetryIn(nextRetryAt: string): string {
  const ms = new Date(nextRetryAt).getTime() - Date.now();
  if (ms <= 0) return "due now";
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min === 0) return `${sec}s`;
  return `${min}m ${sec.toString().padStart(2, "0")}s`;
}

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-800",
  running: "bg-blue-100 text-blue-800",
  completed: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
};

const PRIORITY_COLORS: Record<PriorityName, string> = {
  critical: "bg-red-100 text-red-800",
  high: "bg-orange-100 text-orange-800",
  normal: "bg-gray-100 text-gray-700",
  low: "bg-blue-50 text-blue-700",
};

export function JobTable({ refreshKey = 0 }: { refreshKey?: number }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const fetchJobs = async (pageNum: number, status: string, priority: string) => {
    const params = new URLSearchParams({
      page: pageNum.toString(),
      pageSize: "10",
    });
    if (status) params.set("status", status);
    if (priority) params.set("priority", priority);

    const res = await fetch(`/api/jobs?${params}`);
    const data = await res.json();
    setJobs(data.jobs);
    setPagination(data.pagination);
    setLoading(false);
  };

  useEffect(() => {
    fetchJobs(page, statusFilter, priorityFilter);
  }, [page, statusFilter, priorityFilter, refreshKey]);

  // Bug fix: previously this effect had no cleanup (intervals leaked on every
  // remount) and an empty deps array (the closure captured the initial page /
  // statusFilter, so polling always fetched page 1 with no filter regardless
  // of what the user selected). Returning clearInterval and depending on the
  // current page/filter fixes both.
  useEffect(() => {
    const id = setInterval(() => {
      fetchJobs(page, statusFilter, priorityFilter);
    }, 5000);
    return () => clearInterval(id);
  }, [page, statusFilter, priorityFilter]);

  if (loading) {
    return <div className="text-center py-8 text-gray-500">Loading jobs...</div>;
  }

  return (
    <div>
      {/* Filters */}
      <div className="mb-4 flex gap-2">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="border rounded px-3 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="running">Running</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
          className="border rounded px-3 py-1.5 text-sm"
        >
          <option value="">All Priorities</option>
          {PRIORITY_NAMES.map((p) => (
            <option key={p} value={p}>
              {p[0].toUpperCase() + p.slice(1)}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Title</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Priority</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Attempts</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Claimed By</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Created</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Error</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id} className="border-b last:border-b-0 hover:bg-gray-50">
                <td className="px-4 py-3">
                  <div className="font-medium">{job.title}</div>
                  {job.description && (
                    <div className="text-gray-500 text-xs mt-0.5 truncate max-w-xs">
                      {job.description}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      STATUS_COLORS[job.status] || "bg-gray-100"
                    }`}
                  >
                    {job.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                      PRIORITY_COLORS[job.priority] || "bg-gray-100"
                    }`}
                  >
                    {job.priority}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-600">
                  <span
                    className={
                      job.status === "failed" && job.attemptCount >= job.maxAttempts
                        ? "text-red-600 font-medium"
                        : ""
                    }
                  >
                    {job.attemptCount}/{job.maxAttempts}
                  </span>
                  {job.status === "pending" &&
                    job.nextRetryAt &&
                    new Date(job.nextRetryAt).getTime() > Date.now() && (
                      <div className="text-xs text-gray-500 mt-0.5">
                        Retry in {formatRetryIn(job.nextRetryAt)}
                      </div>
                    )}
                </td>
                <td className="px-4 py-3 text-gray-600">
                  {job.claimedBy || "—"}
                </td>
                <td className="px-4 py-3 text-gray-600">
                  {new Date(job.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-3">
                  {job.errorMessage && (
                    <span className="text-red-600 text-xs truncate block max-w-xs">
                      {job.errorMessage}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {jobs.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                  No jobs found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <span className="text-gray-500">
            {pagination.total} total jobs
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3 py-1 border rounded disabled:opacity-50"
            >
              Previous
            </button>
            <span className="px-3 py-1 text-gray-600">
              Page {page} of {pagination.totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={page >= pagination.totalPages}
              className="px-3 py-1 border rounded disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
