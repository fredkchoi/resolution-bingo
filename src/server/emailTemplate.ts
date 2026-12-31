const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A typed name made safe to greet someone with, or null to leave it out. Anyone with an invite
 * link can type a name for someone else's address, so nothing link-like or multi-line gets through.
 */
export function nameForEmail(name: string): string | null {
  const clean = name.replace(/[\p{C}\s]+/gu, " ").trim();
  if (!clean || clean.length > 40) return null;
  // Check a flattened copy: look-alike dots become ".", accents and invisible marks are dropped.
  const flat = clean.normalize("NFKC").replace(/\p{M}/gu, "").replace(/[\u3002\uFF61]/g, ".");
  const linkLike = /[/:@\\]|www\.|\.(?:\p{L}{2,}|\p{N})/iu.test(flat);
  const phoneLike = (flat.match(/\p{N}/gu) ?? []).length >= 5;
  if (linkLike || phoneLike) return null;
  return clean;
}

export type EmailContent = {
  /** Short line shown in the inbox preview next to the subject. */
  preview: string;
  heading: string;
  /** Plain paragraphs; each is escaped. */
  paragraphs: string[];
  /** Keep the label to a couple of words, so it stays on one line on a phone. */
  button: { label: string; url: string };
  /** Small print under the button. */
  footnote?: string;
};

const SERIF = "'Zilla Slab', Georgia, 'Times New Roman', serif";
const SANS = "'Libre Franklin', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

/** Five squares, the middle one gold: the card's centre row as a little masthead. */
function squares(): string {
  const colors = ["#3F51C4", "#EFEFE6", "#FFD45C", "#EFEFE6", "#3F51C4"];
  return colors
    .map(
      (c) =>
        `<td width="22" height="22" style="background:${c};border-radius:5px;font-size:0;line-height:0;">&nbsp;</td><td width="5" style="font-size:0;line-height:0;">&nbsp;</td>`,
    )
    .join("");
}

/**
 * One layout for every email the app sends: table-based with inline styles, which is what
 * mail apps reliably render. Returns the HTML and a plain-text version of the same message.
 * The full address is only in the plain-text version: it's long, and showing it on screen
 * means a screenshot of the email gives away the sign-in link.
 */
export function renderEmail(c: EmailContent): { html: string; text: string } {
  const paragraphs = c.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:24px;color:#3A3D4A;">${esc(p)}</p>`,
    )
    .join("");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${esc(c.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#F4F4EF;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(c.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4EF;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #D3D6DA;border-radius:16px;">
<tr><td style="padding:24px 24px 0;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>${squares()}</tr></table>
<p style="margin:14px 0 0;font-family:${SERIF};font-size:20px;line-height:24px;font-weight:700;color:#171923;">Resolution Bingo</p>
</td></tr>
<tr><td style="padding:24px 24px 8px;">
<h1 style="margin:0 0 16px;font-family:${SERIF};font-size:26px;line-height:31px;font-weight:700;color:#171923;">${esc(c.heading)}</h1>
${paragraphs}
</td></tr>
<tr><td style="padding:4px 24px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="center" style="background:#171923;border-radius:999px;mso-padding-alt:16px 20px;">
<a href="${esc(c.button.url)}" style="display:block;padding:16px 20px;text-align:center;font-family:${SANS};font-size:17px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;">${esc(c.button.label)}</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:16px 24px 24px;">
${c.footnote ? `<p style="margin:0 0 12px;font-family:${SANS};font-size:14px;line-height:20px;color:#55565A;">${esc(c.footnote)}</p>` : ""}
<p style="margin:0;font-family:${SANS};font-size:13px;line-height:19px;color:#55565A;">Button not working? <a href="${esc(c.button.url)}" style="color:#3443A8;">Use this link instead</a>.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [c.heading, "", ...c.paragraphs, "", `${c.button.label}: ${c.button.url}`, ...(c.footnote ? ["", c.footnote] : [])].join("\n");
  return { html, text };
}
