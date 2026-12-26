import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import vitest from "@vitest/eslint-plugin";
import { defineConfig } from "eslint/config";
import { importX } from "eslint-plugin-import-x";
import n from "eslint-plugin-n";
import promise from "eslint-plugin-promise";
import { configs as regexpConfigs } from "eslint-plugin-regexp";
import security from "eslint-plugin-security";
import unicorn from "eslint-plugin-unicorn";
import unusedImports from "eslint-plugin-unused-imports";
import globals from "globals";
import { configs as tsConfigs } from "typescript-eslint";

import { describeTitleConfig } from "../../libs/interface-spec/src/eslint/describe-title.ts";
import { tableKeyConfig } from "../../libs/interface-spec/src/eslint/table-key.ts";
import { scenarioStepsConfig } from "../../libs/interface-spec/src/eslint/scenario-steps.ts";
import { testDescriptionConfig } from "../../libs/interface-spec/src/eslint/test-description.ts";

const testFiles = ["tests/**/*.test.mjs"];
const stepFiles = ["features/**/*.ts"];
const JA = String.raw`[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]`;
const NO_JA = "題に日本語が無い（.claude/rules/test-titles.md）";
const KUTEN = "題が句点で終わる（.claude/rules/test-titles.md）";

export default defineConfig(
  { ignores: ["node_modules/**", "test-results/**"] },
  js.configs.recommended,
  { languageOptions: { sourceType: "commonjs", globals: globals.node } },
  { files: ["**/*.mjs"], languageOptions: { sourceType: "module" } },
  {
    files: testFiles,
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      "vitest/valid-title": [
        "error",
        {
          mustMatch: { it: [JA, NO_JA], test: [JA, NO_JA] },
          mustNotMatch: { it: ["。$", KUTEN], test: ["。$", KUTEN] },
        },
      ],
    },
  },
  // nx-release は定義書を持たないので、tests/interface/ に describe を足すと、どの題も止まる。
  describeTitleConfig([]),
  tableKeyConfig(testFiles),
  testDescriptionConfig(testFiles),
  scenarioStepsConfig(testFiles),
  // step 定義は、libs/ci の step 定義と同じ規則で確かめる
  {
    files: stepFiles,
    extends: [
      tsConfigs.strictTypeChecked,
      tsConfigs.stylisticTypeChecked,
      importX.flatConfigs.recommended,
      importX.flatConfigs.typescript,
      promise.configs["flat/recommended"],
      n.configs["flat/recommended"],
      unicorn.configs.recommended,
      regexpConfigs["flat/recommended"],
      security.configs.recommended,
      stylistic.configs.recommended,
    ],
    languageOptions: {
      sourceType: "module",
      parserOptions: {
        project: "./tsconfig.features.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { "unused-imports": unusedImports },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unnecessary-condition": "error",
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "unicorn/no-null": "error",
      "no-restricted-syntax": [
        "error",
        { selector: "TSEnumDeclaration", message: "enum 禁止: const オブジェクト + as const か discriminated union を使う" },
        { selector: "TSAsExpression", message: "as キャスト禁止: satisfies か型ガードを使う" },
        { selector: "TSModuleDeclaration", message: "namespace 禁止: ESM モジュールを使う" },
      ],
      "@typescript-eslint/consistent-type-exports": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "unused-imports/no-unused-imports": "error",
    },
  },
);
