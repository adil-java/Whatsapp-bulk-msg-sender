// Plain JavaScript, so the desktop app does not need Next's compiler at runtime.
/** @type {import("next").NextConfig} */
const nextConfig = {
  serverExternalPackages: ["whatsapp-web.js", "puppeteer"],
  // Lets the app work in development when opened through the ngrok tunnel.
  allowedDevOrigins: ["lint-plaster-repost.ngrok-free.dev"],
  experimental: {
    // The proxy (sign-in check) keeps only this much of a request. Attachments
    // travel base64-encoded, a third larger than the file: 16 MB needs about 22 MB.
    proxyClientMaxBodySize: "25mb",
  },
};

export default nextConfig;
