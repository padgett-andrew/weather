/// <reference types="vitest/config" />
import path from "node:path";
import { themeInitPlugin } from "@apadgett/design/vite";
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
          /plus-jakarta-sans-latin-(?!ext\b)[^/]+\.woff2$/i.test(name)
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
      themeInitPlugin({
        storageKey: "weather:theme-preference:v1",
        defaultTheme: "dark",
        fallbackTheme: "dark",
      }),
      preloadPrimaryLatinFont(),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    test: {
      projects: [
        {
          extends: true,
          test: {
            name: "node",
            environment: "node",
            include: ["tests/**/*.test.ts"],
          },
        },
        {
          extends: true,
          resolve: {
            conditions: ["development", "browser"],
          },
          test: {
            name: "dom",
            environment: "jsdom",
            include: ["tests/**/*.test.tsx"],
            server: {
              deps: {
                inline: [/@apadgett\/design/, /solid-js/, /@solidjs\/web/],
              },
            },
          },
        },
      ],
    },
  };
});
