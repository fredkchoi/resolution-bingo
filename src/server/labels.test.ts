import { describe, expect, it } from "vitest";
import { fallbackLabel } from "./labels";

describe("fallbackLabel", () => {
  it("picks a short label and a matching icon", () => {
    expect(fallbackLabel("Run a marathon. Do it in under four hours.")).toEqual({ shortLabel: "Run marathon", iconKey: "stopwatch" });
    expect(fallbackLabel("Read five books, maybe ten.")).toMatchObject({ iconKey: "books" });
    expect(fallbackLabel("Get one job offer.")).toMatchObject({ shortLabel: "Job offer", iconKey: "briefcase" });
    expect(fallbackLabel("Save $5,000 for a trip, then relax")).toMatchObject({ shortLabel: "Save $5,000" });
    expect(fallbackLabel("Teach Leo to ride his bike")).toMatchObject({ iconKey: "bike" });
    expect(fallbackLabel("Play golf")).toMatchObject({ iconKey: "golf" });
    expect(fallbackLabel("Beat my 5K time")).toMatchObject({ iconKey: "stopwatch" });
    expect(fallbackLabel("Brush up on Spanish")).toMatchObject({ iconKey: "speech" });
    expect(fallbackLabel("???")).toEqual({ shortLabel: "Goal", iconKey: "check" });
  });
});
