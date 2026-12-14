import { defineConfig } from "vite";

// Served under sophieli.dev/piano, so every asset URL is prefixed with /piano/.
export default defineConfig({
  base: "/piano/",
});
