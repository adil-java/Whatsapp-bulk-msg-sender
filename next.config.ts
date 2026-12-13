import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["whatsapp-web.js", "puppeteer"],
  // Lets the app work in development when opened through the ngrok tunnel.
  allowedDevOrigins: ["lint-plaster-repost.ngrok-free.dev"],
};

export default nextConfig;

