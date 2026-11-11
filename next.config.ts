import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "ws", "@neondatabase/serverless"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  // Beveiligingsheaders voor de hele app. Bewust geen script-CSP (te riskant zonder brede test);
  // /api/files zet zelf een strikte sandbox-CSP voor bijlagen.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
