import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The group page's old address, for bookmarks and tabs opened before it moved.
  redirects: async () => [{ source: "/g/:groupId/family", destination: "/g/:groupId/group", permanent: false }],
  // The front page is two pages: the landing page for visitors, the app for anyone with a sign-in cookie
  // (SESSION_COOKIE in server/runtime). Choosing here means either can be sent ready-made, straight away.
  rewrites: async () => ({
    beforeFiles: [{ source: "/", missing: [{ type: "cookie", key: "rb_session" }], destination: "/welcome" }],
    afterFiles: [],
    fallback: [],
  }),
  // Every screen is per-user and loads its data in the browser, so the prerender/caching modes stay off.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
