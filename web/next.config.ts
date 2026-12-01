import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Forecast JSON is read from disk at request time by these routes; make sure
  // the files ship inside the serverless bundles on Vercel.
  outputFileTracingIncludes: {
    "/api/chat": ["./public/data/**/*.json", "./data/**/*.json"],
    "/event/*": ["./public/data/**/*.json"],
  },
};

export default nextConfig;
