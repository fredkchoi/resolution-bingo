import { describe, expect, it } from "vitest";
import { fallbackLabel } from "./labels";

describe("fallbackLabel", () => {
  it("picks a short label and a matching icon", () => {
    expect(fallbackLabel("Run a marathon. Do it in under four hours.")).toEqual({ shortLabel: "Run marathon", iconKey: "stopwatch" });
    expect(fallbackLabel("Read five books, maybe ten.")).toMatchObject({ iconKey: "books" });
    expect(fallbackLabel("Get one job offer.")).toMatchObject({ shortLabel: "Job offer", iconKey: "briefcase" });
    expect(fallbackLabel("???")).toEqual({ shortLabel: "Goal", iconKey: "check" });
  });
});
