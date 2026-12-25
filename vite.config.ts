import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    ignorePatterns: ["**/routeTree.gen.ts"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "react", "vitest", "import"],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    categories: {
      correctness: "error",
      suspicious: "error",
    },
    rules: {
      "react/react-in-jsx-scope": "off",
      "typescript/await-thenable": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/prefer-nullish-coalescing": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/restrict-template-expressions": "error",
      "typescript/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "separate-type-imports",
        },
      ],
      "import/no-cycle": "error",
      "clanki/package-boundaries": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      "vite-plus/vitest-matcher-types": "error",
    },
    env: {
      builtin: true,
    },
    ignorePatterns: ["**/dist/**", "**/node_modules/**", "**/routeTree.gen.ts"],
    overrides: [
      {
        files: ["**/*.{test,spec}.{ts,tsx}"],
        env: {
          vitest: true,
        },
      },
      {
        // Written by the shadcn CLI, which overwrites changes made here.
        files: ["apps/web/src/components/ui/**", "apps/web/src/hooks/use-mobile.ts"],
        rules: {
          "eslint/no-shadow": "off",
          "react/set-state-in-effect": "off",
          "typescript/no-unsafe-type-assertion": "off",
        },
      },
    ],
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
      {
        name: "clanki",
        specifier: "./scripts/package-boundaries.ts",
      },
    ],
  },
  test: {
    projects: [
      "apps/*",
      "packages/*",
      { test: { name: "scripts", include: ["scripts/*.test.ts"] } },
    ],
  },
});
