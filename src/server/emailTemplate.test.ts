import { describe, expect, it } from "vitest";
import { nameForEmail, renderEmail } from "./emailTemplate";

describe("renderEmail", () => {
  const out = renderEmail({
    preview: "p",
    heading: `Hi <b>Bob</b> & co`,
    paragraphs: ["One <script>alert(1)</script>"],
    button: { label: "Sign in", url: "https://x.test/api/auth/verify?token=abc&x=1" },
    footnote: "note",
  });
  it("escapes everything a person typed", () => {
    expect(out.html).not.toContain("<b>Bob</b>");
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("Hi &lt;b&gt;Bob&lt;/b&gt; &amp; co");
  });
  it("puts the link on the button and in the plain-text version", () => {
    const url = "https://x.test/api/auth/verify?token=abc&amp;x=1";
    const links = [...out.html.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => ({ href: m[1], label: m[2] }));
    expect(links).toEqual([{ href: url, label: "Sign in" }, { href: url, label: "Use this link instead" }]);
    // The address itself is never on screen, so a screenshot of the email can't give it away.
    expect(out.html.replace(/<[^>]*>/g, "")).not.toContain("token=");
    expect(out.text).toContain("Sign in: https://x.test/api/auth/verify?token=abc&x=1");
  });
});

describe("nameForEmail", () => {
  it("keeps ordinary names", () => {
    for (const n of ["Fred", "Anne-Marie O'Neil", "J. R. Smith", "J.R. Smith", "Jose\u0301", "Fred 2nd", "\u5f20\u4f1f"]) expect(nameForEmail(n)).toBe(n);
  });
  it("drops anything link-like and flattens line breaks", () => {
    for (const n of ["https://evil.example/win", "win at evil.com", "www.evil", "a@b.co", "evil\uFE0F.com", "evile\u0301.com", "evil\u3002com", "evil\uFF0Ecom", "1.2.3.4", "Call 1-800-555-0199", "x".repeat(60)]) expect(nameForEmail(n)).toBeNull();
    expect(nameForEmail("Fred\nChoi")).toBe("Fred Choi");
  });
});
