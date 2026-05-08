import type { Job } from "@prisma/client";
import { priorityRankToName, type PriorityName } from "./priority";

export const JOB_STATUSES = ["pending", "running", "completed", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export function isJobStatus(value: unknown): value is JobStatus {
  return typeof value === "string" && (JOB_STATUSES as readonly string[]).includes(value);
}

// Shape returned by every API route that emits a Job. Translates the int-stored
// `priority` back to its named form and otherwise mirrors the Prisma row.
export type SerializedJob = Omit<Job, "priority"> & {
  priority: PriorityName;
};

export function serializeJob(job: Job): SerializedJob {
  return {
    ...job,
    priority: priorityRankToName(job.priority),
  };
}
