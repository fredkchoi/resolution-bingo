/**
 * Runs while the page is still arriving, before the app's own code has downloaded:
 * 1. picks the loading shape that fits what's coming (`data-shape`; see Skeleton and globals.css);
 * 2. asks for the data the app is about to need, so that wait overlaps with the download.
 * Kept as a string because it goes straight into the HTML. `rb-boards` is written by rememberBoard.
 */
export const FIRST_LOAD = `(function () {
  var shape = "blocks";
  try {
    var boards = {};
    try { boards = JSON.parse(localStorage.getItem("rb-boards")) || {}; } catch (e) {}
    if (typeof boards !== "object" || Array.isArray(boards)) boards = {};
    var path = location.pathname, ids = Object.keys(boards);
    var g = path.match(/^\\/g\\/([^/]+)(\\/?)/);
    var mine = path === "/" ? (ids.length === 1 ? ids[0] : null) : g && !g[2] ? g[1] : null;
    if (mine) shape = boards[mine] === "locked" ? "grid" : boards[mine] === "draft" ? "lines" : "blocks";
    else if (path === "/" && ids.length > 1) shape = "home";
    if (!window.rbStarted && !/^\\/(?:join|new-group)/.test(path) && document.querySelector(".skeleton")) {
      var early = (window.rbEarly = { at: Date.now(), got: {} });
      var get = function (p) { (early.got[p] = fetch(p)).catch(function () {}); };
      get("/api/me");
      if (mine) get("/api/groups/" + mine + "/board");
      if (mine || g) get("/api/groups/" + (mine || g[1]));
      if (shape === "home") get("/api/home");
    }
  } catch (e) {}
  document.documentElement.setAttribute("data-shape", shape);
})();`;

declare global {
  interface Window {
    /** The app's own code is running, so there's nothing left to get ahead of. */
    rbStarted?: boolean;
    rbEarly?: { at: number; got: Record<string, Promise<Response> | undefined> };
  }
}
if (typeof window !== "undefined") window.rbStarted = true;

/** The answer already on its way for a path, if the page asked early. Each is used once, and only while it's fresh. */
export function takeEarly(path: string): Promise<Response> | undefined {
  const early = typeof window === "undefined" ? undefined : window.rbEarly;
  const answer = early?.got[path];
  if (!early || !answer) return undefined;
  delete early.got[path];
  return Date.now() - early.at < 10_000 ? answer : undefined;
}
/** A change was sent, so answers asked for before it may be out of date. */
export function dropEarly() {
  if (typeof window !== "undefined") window.rbEarly = undefined;
}
