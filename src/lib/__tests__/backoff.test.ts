import {
  backoffDelayMs,
  nextRetryAt,
  BASE_DELAY_MS,
  MAX_DELAY_MS,
  JITTER_RATIO,
} from "@/lib/backoff";

// Use random=()=>0.5 to neutralize jitter (factor = 0.5*2 - 1 = 0).
const noJitter = () => 0.5;
// Use random=()=>0 → factor = -1 → maximum negative jitter.
const minJitter = () => 0;
// Use random=()=>1 - epsilon → factor → +1 → near-maximum positive jitter.
// Math.random() spec is [0,1) so 0.999... is the cap.
const maxJitter = () => 0.9999999;

describe("backoffDelayMs", () => {
  it("returns 0 for attemptNumber < 1", () => {
    expect(backoffDelayMs(0, noJitter)).toBe(0);
    expect(backoffDelayMs(-3, noJitter)).toBe(0);
  });

  it("with no jitter, attempt 1 = BASE_DELAY_MS", () => {
    expect(backoffDelayMs(1, noJitter)).toBe(BASE_DELAY_MS);
  });

  it("doubles each attempt up to the cap", () => {
    expect(backoffDelayMs(1, noJitter)).toBe(BASE_DELAY_MS);
    expect(backoffDelayMs(2, noJitter)).toBe(BASE_DELAY_MS * 2);
    expect(backoffDelayMs(3, noJitter)).toBe(BASE_DELAY_MS * 4);
    expect(backoffDelayMs(4, noJitter)).toBe(BASE_DELAY_MS * 8);
  });

  it("caps at MAX_DELAY_MS for very large attempt numbers", () => {
    expect(backoffDelayMs(20, noJitter)).toBe(MAX_DELAY_MS);
    expect(backoffDelayMs(100, noJitter)).toBe(MAX_DELAY_MS);
  });

  it("jitter stays within ±JITTER_RATIO of the exponential value", () => {
    // Attempt 2 → exp = 60_000ms. Bounds: [48_000, 72_000)
    const exp = BASE_DELAY_MS * 2;
    const low = backoffDelayMs(2, minJitter);
    const high = backoffDelayMs(2, maxJitter);
    expect(low).toBeGreaterThanOrEqual(Math.floor(exp * (1 - JITTER_RATIO)));
    expect(low).toBeLessThan(exp);
    expect(high).toBeGreaterThan(exp);
    expect(high).toBeLessThanOrEqual(Math.floor(exp * (1 + JITTER_RATIO)));
  });

  it("jitter at the cap still respects MAX_DELAY_MS upper-ish bound", () => {
    // At cap, jitter can push above MAX_DELAY_MS (the cap is on the exp term).
    // We just want to confirm the math doesn't go negative or NaN.
    const v = backoffDelayMs(50, maxJitter);
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe("nextRetryAt", () => {
  it("schedules the future based on now + delay", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const result = nextRetryAt(1, now, noJitter);
    expect(result.getTime()).toBe(now.getTime() + BASE_DELAY_MS);
  });
});
