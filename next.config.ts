import type { NextConfig } from "next";

const allowedDevOrigins = [
  "*.run.app",
  "ais-dev-4ngumrneqhcbltjgtc4tug-133349002690.europe-west2.run.app",
  "ais-pre-4ngumrneqhcbltjgtc4tug-133349002690.europe-west2.run.app",
  "localhost",
  "127.0.0.1",
];

if (process.env.APP_URL) {
  try {
    allowedDevOrigins.push(new URL(process.env.APP_URL).hostname);
  } catch {
    /* ignore malformed APP_URL */
  }
}

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "*": ["./storage/**/*", "storage/**/*"],
    "/*": ["./storage/**/*", "storage/**/*"],
  },
  allowedDevOrigins,
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, private" },
          { key: "Pragma", value: "no-cache" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        source: "/connect/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, private" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
