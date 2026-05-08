// Priority is stored as an integer rank in the DB so ORDER BY priority DESC is
// index-friendly, but the API contract uses named levels. This module is the
// single source of truth for both directions.

export const PRIORITY = {
  critical: 3,
  high: 2,
  normal: 1,
  low: 0,
} as const;

export type PriorityName = keyof typeof PRIORITY;

export const PRIORITY_NAMES: PriorityName[] = ["critical", "high", "normal", "low"];

const RANK_TO_NAME: Record<number, PriorityName> = {
  3: "critical",
  2: "high",
  1: "normal",
  0: "low",
};

export function priorityNameToRank(name: PriorityName): number {
  return PRIORITY[name];
}

export function priorityRankToName(rank: number): PriorityName {
  return RANK_TO_NAME[rank] ?? "normal";
}

export function isPriorityName(value: unknown): value is PriorityName {
  return typeof value === "string" && value in PRIORITY;
}
