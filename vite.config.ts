/// <reference types="vitest/config" />
import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

function preloadPrimaryLatinFont(): Plugin {
  return {
    name: "preload-primary-latin-font",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return [];
        const fontAsset = Object.keys(bundle).find((name) =>
          /plus-jakarta-sans-latin-[^/]+\.woff2$/i.test(name)
        );
        if (!fontAsset) return [];
        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: `/${fontAsset.replace(/^\/+/, "")}`,
              crossorigin: "",
            },
            injectTo: "head",
          },
        ];
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const isTest = mode === "test" || Boolean(process.env.VITEST);

  return {
    plugins: [
      ...(!isTest ? [cloudflare()] : []),
      tailwindcss(),
      solid(),
      preloadPrimaryLatinFont(),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    test: {
      environment: "node",
      include: ["tests/**/*.test.{ts,tsx}"],
    },
  };
});
