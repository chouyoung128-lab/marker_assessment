import { StatsCards } from "./components/StatsCards";
import { JobTable } from "./components/JobTable";
import { CreateJobForm } from "./components/CreateJobForm";

export default function Home() {
  return (
    <main className="max-w-6xl mx-auto py-8 px-4">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">DocQueue</h1>
        <p className="text-sm text-gray-500 mt-1">
          Document Processing Dashboard
        </p>
      </div>

      <StatsCards />
      <CreateJobForm />
      <JobTable />
    </main>
  );
}
