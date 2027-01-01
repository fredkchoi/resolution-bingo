import { expect, it } from "vitest";
import { tileLabel } from "./tileLabel";

it("splits a label into two even lines", () => {
  const lines = (s: string) => tileLabel(s).lines;
  expect(lines("Weight 72 kg")).toEqual(["Weight", "72 kg"]);
  expect(lines("Body check-up")).toEqual(["Body", "check-up"]);
  expect(lines("Walk Snoopy every day")).toEqual(["Walk Snoopy", "every day"]);
  expect(lines("Run a 5K")).toEqual(["Run a 5K"]);
  expect(lines("Photography")).toEqual(["Photography"]);
  expect(lines("")).toEqual([""]);
  // At least as wide as they really are in Libre Franklin Bold.
  expect(tileLabel("10,000").width).toBeGreaterThanOrEqual(3.6);
  expect(tileLabel("NYC").width).toBeGreaterThanOrEqual(2.2);
  // Wide letters count for more, so the text gets smaller for them.
  expect(tileLabel("mmmm").width).toBeGreaterThan(tileLabel("iiii").width);
});
