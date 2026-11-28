import type { NextConfig } from "next";

const config: NextConfig = {
  // Data files are read from disk at runtime by lib/data.ts; make sure they ship with server functions.
  outputFileTracingIncludes: { "/**": ["./data/*.json"] },
  async redirects() {
    return [
      { source: "/bookmarks", destination: "/saved", permanent: true },
    ];
  },
};

export default config;
