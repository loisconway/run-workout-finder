import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

/**
 * Flat config (ESLint 9). `next/core-web-vitals` is pulled in through
 * FlatCompat until `eslint-config-next` ships a native flat entry point.
 *
 * The two `no-restricted-imports` blocks enforce the layering in
 * ARCHITECTURE.md: `analysis/` and `recommend/` are pure (no I/O, framework,
 * UI, or data-access imports); `core/` is the innermost layer and depends on
 * nothing above it.
 */
const config = [
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "next-env.d.ts",
      "scripts/**",
    ],
  },
  ...compat.extends("next/core-web-vitals"),
  {
    files: ["src/analysis/**/*.ts", "src/recommend/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "next",
                "next/*",
                "react",
                "react-dom",
                "@/app/*",
                "@/ui/*",
                "@/geo/*",
                "@/services/*",
                "@/map/*",
              ],
              message:
                "analysis/ and recommend/ must be pure: no I/O, framework, UI, or data-access imports. Depend only on @/core and each other.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["next", "next/*", "react", "react-dom", "@/*"],
              message:
                "core/ is the innermost layer and must have no dependencies on other layers (relative imports within core/ are fine).",
            },
          ],
        },
      ],
    },
  },
];

export default config;
