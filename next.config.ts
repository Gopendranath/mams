import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The native addon must stay external, never bundled.
  serverExternalPackages: ["better-sqlite3"],
  // The seeded SQLite file is opened at runtime by path, so the tracer cannot
  // see it: include it in every server bundle explicitly.
  outputFileTracingIncludes: {
    "/*": ["./data/dev.db"],
  },
  poweredByHeader: false,
  reactStrictMode: true,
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
