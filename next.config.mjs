// Plain JavaScript, so the desktop app does not need Next's compiler at runtime.
/** @type {import("next").NextConfig} */
const nextConfig = {
  serverExternalPackages: ["whatsapp-web.js", "puppeteer"],
  // Lets the app work in development when opened through the ngrok tunnel.
  allowedDevOrigins: ["lint-plaster-repost.ngrok-free.dev"],
};

export default nextConfig;
