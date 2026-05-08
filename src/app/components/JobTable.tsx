"use client";

import { useState, useEffect } from "react";

type Job = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  documentUrl: string | null;
  createdAt: string;
  claimedBy: string | null;
  claimedAt: string | null;
  completedAt: string | null;
  errorMessage: string | null;
};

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

export function JobTable() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const fetchJobs = async (pageNum: number, status: string) => {
    const params = new URLSearchParams({
      page: pageNum.toString(),
      pageSize: "10",
    });
    if (status) params.set("status", status);

    const res = await fetch(`/api/jobs?${params}`);
    const data = await res.json();
    setJobs(data.jobs);
    setPagination(data.pagination);
    setLoading(false);
  };

  useEffect(() => {
    fetchJobs(page, statusFilter);
  }, [page, statusFilter]);

  // Bug fix: previously this effect had no cleanup (intervals leaked on every
  // remount) and an empty deps array (the closure captured the initial page /
  // statusFilter, so polling always fetched page 1 with no filter regardless
  // of what the user selected). Returning clearInterval and depending on the
  // current page/filter fixes both.
  useEffect(() => {
    const id = setInterval(() => {
      fetchJobs(page, statusFilter);
    }, 5000);
    return () => clearInterval(id);
  }, [page, statusFilter]);

  if (loading) {
    return <div className="text-center py-8 text-gray-500">Loading jobs...</div>;
  }

  return (
    <div>
      {/* Filter */}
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
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Title</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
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
                <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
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
