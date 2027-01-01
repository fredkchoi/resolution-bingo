import { afterEach, describe, expect, it, vi } from "vitest";
import { ICON_KEYS } from "@/lib/icons";
import { fallbackLabel, labelWithClaude } from "./labels";

describe("fallbackLabel", () => {
  it("starts like the resolution and never skips a word", () => {
    expect(fallbackLabel("Run a marathon")).toEqual({ shortLabel: "Run a marathon", iconKey: "stopwatch" });
    expect(fallbackLabel("Buy wife a big present for her birthday")).toEqual({ shortLabel: "Buy wife a big\u2026", iconKey: "gift" });
    expect(fallbackLabel("Get one job offer.")).toEqual({ shortLabel: "Get one job offer", iconKey: "briefcase" });
    expect(fallbackLabel("Save $5,000 for a trip, then relax")).toMatchObject({ shortLabel: "Save $5,000\u2026" });
    expect(fallbackLabel("run 2.5 miles")).toMatchObject({ shortLabel: "Run 2.5 miles" });
    for (const text of ["Supercalifragilisticexpialidocious singing", "a b c d e f g h i j k l m n o p"]) {
      expect(fallbackLabel(text).shortLabel.length).toBeLessThanOrEqual(20);
    }
    expect(fallbackLabel("???")).toEqual({ shortLabel: "Goal", iconKey: "target" });
  });

  it("picks a matching icon, and never a tick or the free square's star", () => {
    const icon = (text: string) => fallbackLabel(text).iconKey;
    expect(icon("Read five books, maybe ten.")).toBe("books");
    expect(icon("Teach Leo to ride his bike")).toBe("bike");
    expect(icon("Play golf")).toBe("golf");
    expect(icon("Beat my 5K time")).toBe("stopwatch");
    expect(icon("Brush up on Spanish")).toBe("speech");
    expect(icon("Visit Africa")).toBe("globe");
    expect(icon("Improve cash flow")).toBe("coins");
    expect(icon("Full body check")).toBe("health");
    expect(icon("Play badminton for an hour")).toBe("racket");
    expect(icon("Quit drinking")).toBe("glass");
    expect(icon("Drink more water")).toBe("drop");
    expect(icon("Give a presentation at work")).toBe("mic");
    expect(icon("Share photos with family")).toBe("camera");
    expect(ICON_KEYS).not.toContain("check");
    expect(ICON_KEYS).not.toContain("star");
  });
});

describe("labelWithClaude", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  /** Answers like the API would; returns what was sent. */
  function claudeSays(text: string | null, stop_reason = "end_turn") {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    const sent: { max_tokens: number; output_config: { format: { type: string } } }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      const content = [{ type: "thinking", thinking: "", signature: "s" }, ...(text === null ? [] : [{ type: "text", text }])];
      return Response.json({ id: "msg_1", type: "message", role: "assistant", model: "m", content, stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
    });
    return sent;
  }

  it("matches answers to resolutions by number", async () => {
    const sent = claudeSays(JSON.stringify({ labels: [{ n: 2, shortLabel: "Gift for wife", iconKey: "gift" }, { n: 1, shortLabel: "Run a 5K", iconKey: "stopwatch" }] }));
    expect(await labelWithClaude(["Run 5K", "Buy wife a present"])).toEqual([
      { shortLabel: "Run a 5K", iconKey: "stopwatch" },
      { shortLabel: "Gift for wife", iconKey: "gift" },
    ]);
    expect(sent[0].output_config.format.type).toBe("json_schema");
  });

  it("gives up in time, even if the API asks for a long wait", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    vi.stubGlobal("fetch", async () => Response.json({ type: "error", error: { type: "rate_limit_error", message: "busy" } }, { status: 429, headers: { "retry-after": "600" } }));
    const real = AbortSignal.timeout;
    const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real.call(AbortSignal, 200));
    await expect(labelWithClaude(["Run 5K"])).rejects.toThrow();
    expect(limit).toHaveBeenCalledWith(25_000);
    limit.mockRestore();
  }, 5_000);

  it("throws when thinking used up the room, or a label is missing", async () => {
    claudeSays(null, "max_tokens");
    await expect(labelWithClaude(["Run 5K"])).rejects.toThrow("no usable labels: max_tokens");
    claudeSays(JSON.stringify({ labels: [] }));
    await expect(labelWithClaude(["Run 5K"])).rejects.toThrow("no label for resolution 1");
  });
});
