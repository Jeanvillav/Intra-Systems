import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // One-off maintenance scripts in the repo root (not part of the app).
    "*.js",
    "!eslint.config.mjs",
    "cancel_all.ts",
    "migrate.ts",
    "send_test_emails.ts",
  ]),
  {
    rules: {
      // Existing code uses `any` in several places; keep it visible without failing lint.
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    files: ["__tests__/**"],
    rules: {
      // Jest mocks are read back with require().
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);

export default eslintConfig;
