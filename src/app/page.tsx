"use client";

import { useState } from "react";
import { StatsCards } from "./components/StatsCards";
import { JobTable } from "./components/JobTable";
import { CreateJobForm } from "./components/CreateJobForm";

export default function Home() {
  // Bug fix: previously CreateJobForm.onCreated was never wired, so a freshly
  // created job didn't appear until the next polling tick. Bumping this key
  // forces JobTable + StatsCards to refetch immediately on creation.
  const [refreshKey, setRefreshKey] = useState(0);
  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  return (
    <main className="max-w-6xl mx-auto py-8 px-4">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">DocQueue</h1>
        <p className="text-sm text-gray-500 mt-1">
          Document Processing Dashboard
        </p>
      </div>

      <StatsCards refreshKey={refreshKey} />
      <CreateJobForm onCreated={triggerRefresh} />
      <JobTable refreshKey={refreshKey} />
    </main>
  );
}
