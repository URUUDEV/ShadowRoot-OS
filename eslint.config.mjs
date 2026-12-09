import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/*.d.ts",
      "apps/web/next-env.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
    },
  },
  {
    files: [
      "apps/web/src/app/**/*.ts",
      "apps/web/src/app/**/*.tsx",
      "apps/web/src/components/**/*.ts",
      "apps/web/src/components/**/*.tsx",
    ],
    ignores: [
      "apps/web/src/app/api/**/*.ts",
      "apps/web/src/app/api/**/*.tsx",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@shadowroot/db",
              message:
                "Browser/UI modules must never import @shadowroot/db directly. Use apps/web/src/lib/server-services.ts in server-only handlers.",
            },
            {
              name: "@shadowroot/queue",
              message:
                "Browser/UI modules must never import @shadowroot/queue directly. Use server-only services.",
            },
            {
              name: "@shadowroot/storage",
              message:
                "Browser/UI modules must never import @shadowroot/storage directly. Use server-only services.",
            },
            {
              name: "@shadowroot/ai-gateway",
              message:
                "Browser/UI modules must never import @shadowroot/ai-gateway directly. Use server-only services or workers.",
            },
          ],
        },
      ],
    },
  }
);
