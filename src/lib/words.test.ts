import { describe, expect, it } from "vitest";
import { sameKey, sameName } from "./words";

describe("sameName", () => {
  it("forgives capitals, spaces and the quotes a phone types, and nothing else", () => {
    expect(sameName(" fred’s  Family", "Fred's family")).toBe(true);
    expect(sameName("“The gang”", '"The gang"')).toBe(true);
    expect(sameName("Fred family", "Fred's family")).toBe(false);
    expect(sameName("", "Fred's family")).toBe(false);
  });
});
it("sameKey ignores capitals and spacing", () => expect(sameKey("  Run a  Marathon ")).toBe("run a marathon"));
