import {
  PRIORITY,
  PRIORITY_NAMES,
  priorityNameToRank,
  priorityRankToName,
  isPriorityName,
} from "@/lib/priority";

describe("priority", () => {
  it("PRIORITY_NAMES contains all four levels in descending importance", () => {
    expect(PRIORITY_NAMES).toEqual(["critical", "high", "normal", "low"]);
  });

  it("ranks are strictly ordered: critical > high > normal > low", () => {
    expect(PRIORITY.critical).toBeGreaterThan(PRIORITY.high);
    expect(PRIORITY.high).toBeGreaterThan(PRIORITY.normal);
    expect(PRIORITY.normal).toBeGreaterThan(PRIORITY.low);
  });

  it("name → rank → name round-trips", () => {
    for (const name of PRIORITY_NAMES) {
      expect(priorityRankToName(priorityNameToRank(name))).toBe(name);
    }
  });

  it("priorityRankToName falls back to 'normal' for unknown ranks", () => {
    expect(priorityRankToName(99)).toBe("normal");
    expect(priorityRankToName(-1)).toBe("normal");
  });

  it("isPriorityName narrows correctly", () => {
    expect(isPriorityName("critical")).toBe(true);
    expect(isPriorityName("urgent")).toBe(false);
    expect(isPriorityName(2)).toBe(false);
    expect(isPriorityName(undefined)).toBe(false);
  });
});
