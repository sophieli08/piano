import { defineConfig } from "vite";

// Served under sophieli.dev/piano, so every asset URL is prefixed with /piano/.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

export default defineConfig({
  server: {
    headers,
    fs: { deny: [".env", ".env.*", "*.{crt,pem,pianokey}", "**/.git/**", "**/private/**"] },
  },
  preview: { headers },
  base: "/piano/",
});
