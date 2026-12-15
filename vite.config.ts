/// <reference types="vitest/config" />
import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) => {
  const isTest = mode === "test" || Boolean(process.env.VITEST);

  return {
    plugins: [
      ...(!isTest ? [cloudflare()] : []),
      tailwindcss(),
      solid(),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts"],
    },
  };
});
