import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output is used only for the Docker / Cloud Run image (see Dockerfile).
  output: process.env.NEXT_STANDALONE === "true" ? "standalone" : undefined,
  poweredByHeader: false,
};

export default nextConfig;
