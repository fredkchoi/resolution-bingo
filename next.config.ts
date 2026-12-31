import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The group page's old address, for bookmarks and tabs opened before it moved.
  redirects: async () => [{ source: "/g/:groupId/family", destination: "/g/:groupId/group", permanent: false }],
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
