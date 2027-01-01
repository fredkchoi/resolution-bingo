import { CENTER } from "@/lib/lines";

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

/** Something a person typed, on one line, no longer than `max`, and shown as plain words even if it looks like a link. */
export function oneLine(text: string, max: number): string {
  // Line breaks and marks that reverse the reading direction go. The invisible joiners inside emoji stay.
  const clean = text.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  return clean.length > max ? `${[...clean].slice(0, max - 1).join("").trimEnd()}\u2026` : clean;
}
/** Mail apps turn "example.com" into a link by themselves. A zero-width space stops them without showing. */
const unlink = (s: string) => s.replace(/:\/\//g, ":\u200B//").replace(/([\p{L}\p{N}][.\u3002\uFF0E\uFF61])(?=\p{L}{2})/gu, "$1\u200B").replace(/@/g, "@\u200B");

/** A small picture of someone's board, drawn with a table because that's what mail apps show. */
export type BoardPicture = {
  color: string;
  ticked: Set<number>;
  /** The ticked squares this email is about. */
  fresh: Set<number>;
  caption: string;
};

export type EmailContent = {
  /** Short line shown in the inbox preview next to the subject. */
  preview: string;
  heading: string;
  /** Plain paragraphs; each is escaped. */
  paragraphs: string[];
  /** Resolutions, each on its own line in large type. */
  list?: string[];
  board?: BoardPicture;
  /** Keep the label to a couple of words, so it stays on one line on a phone. */
  button: { label: string; url: string };
  /** Small print under the button. */
  footnote?: string;
  /** A second, quieter link at the very end. */
  footerLink?: { label: string; url: string };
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

/** `color` mixed with white, as a plain hex color: mail apps don't know color-mix. */
function tint(color: string, part: number): string {
  return `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(color.slice(i, i + 2), 16)) * part).toString(16).padStart(2, "0")).join("")}`;
}

function boardTable(b: BoardPicture): string {
  const cell = (p: number) => {
    const [bg, ink, mark] =
      p === CENTER ? ["#FFD45C", "#171923", "&#9733;"] : b.fresh.has(p) ? [b.color, "#FFFFFF", "&#10003;"] : b.ticked.has(p) ? [tint(b.color, 0.38), b.color, "&nbsp;"] : ["#EFEFE6", "#EFEFE6", "&nbsp;"];
    return `<td width="34" height="34" align="center" valign="middle" style="width:34px;height:34px;background:${bg};border-radius:6px;font-family:${SANS};font-size:17px;line-height:34px;font-weight:700;color:${ink};">${mark}</td>`;
  };
  const rows = [0, 1, 2, 3, 4].map((r) => `<tr>${[0, 1, 2, 3, 4].map((c) => cell(r * 5 + c)).join("")}</tr>`).join("");
  return `<table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="5" style="border-collapse:separate;border-spacing:5px;margin:0 0 6px -5px;">${rows}</table>
<p style="margin:0 0 20px;font-family:${SANS};font-size:15px;line-height:22px;font-weight:700;color:#171923;">${esc(unlink(b.caption))}</p>`;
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
  const list = (c.list ?? [])
    .map((item) => `<p style="margin:0 0 12px;padding:0 0 0 14px;border-left:4px solid ${c.board?.color ?? "#FFD45C"};font-family:${SERIF};font-size:21px;line-height:27px;font-weight:600;color:#171923;">${esc(unlink(item))}</p>`)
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
${paragraphs}${list}${c.board ? boardTable(c.board) : ""}
</td></tr>
<tr><td style="padding:4px 24px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="center" style="background:#171923;border-radius:999px;mso-padding-alt:16px 20px;">
<a href="${esc(c.button.url)}" style="display:block;padding:16px 20px;text-align:center;font-family:${SANS};font-size:17px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;">${esc(c.button.label)}</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:16px 24px 24px;">
${c.footnote ? `<p style="margin:0 0 12px;font-family:${SANS};font-size:14px;line-height:20px;color:#55565A;">${esc(unlink(c.footnote))}</p>` : ""}
<p style="margin:0;font-family:${SANS};font-size:13px;line-height:19px;color:#55565A;">Button not working? <a href="${esc(c.button.url)}" style="color:#3443A8;">Use this link instead</a>.${c.footerLink ? ` Had enough? <a href="${esc(c.footerLink.url)}" style="color:#3443A8;">${esc(c.footerLink.label)}</a>.` : ""}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    c.heading,
    "",
    ...c.paragraphs,
    ...(c.list ?? []).map((item) => `- ${unlink(item)}`),
    ...(c.board ? ["", unlink(c.board.caption)] : []),
    "",
    `${c.button.label}: ${c.button.url}`,
    ...(c.footnote ? ["", unlink(c.footnote)] : []),
    ...(c.footerLink ? ["", `${c.footerLink.label}: ${c.footerLink.url}`] : []),
  ].join("\n");
  return { html, text };
}
