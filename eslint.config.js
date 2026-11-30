import eslint from "@eslint/js";
import globals from "globals";
import svelte from "eslint-plugin-svelte";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "coverage/**", "playwright-report/**"] },
  {
    files: ["**/*.{js,mjs,cjs,ts}"],
    extends: [eslint.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.bunBuiltin, ...globals.browser, ...globals.node }
    }
  },
  ...svelte.configs["flat/recommended"],
  {
    files: ["**/*.svelte"],
    languageOptions: {
      globals: { ...globals.bunBuiltin, ...globals.browser },
      parserOptions: { parser: tseslint.parser }
    }
  }
);
