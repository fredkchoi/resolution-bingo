import { describe, expect, it } from "vitest";
import { renderEmail } from "./emailTemplate";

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
    expect(out.html).toContain('href="https://x.test/api/auth/verify?token=abc&amp;x=1"');
    expect(out.text).toContain("Sign in: https://x.test/api/auth/verify?token=abc&x=1");
  });
});
