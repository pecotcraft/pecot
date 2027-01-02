import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import { configs as tsConfigs } from 'typescript-eslint'
import { importX } from 'eslint-plugin-import-x'
import unusedImports from 'eslint-plugin-unused-imports'
import promise from 'eslint-plugin-promise'
import n from 'eslint-plugin-n'
import unicorn from 'eslint-plugin-unicorn'
import { configs as regexpConfigs } from 'eslint-plugin-regexp'
import security from 'eslint-plugin-security'
import stylistic from '@stylistic/eslint-plugin'
import vitest from '@vitest/eslint-plugin'
import globals from 'globals'

import { describeTitleConfig } from '../living-docs/src/eslint/describe-title.ts'
import { scenarioStepsConfig } from '../living-docs/src/eslint/scenario-steps.ts'
import { tableKeyConfig } from '../living-docs/src/eslint/table-key.ts'
import { testDescriptionConfig } from '../living-docs/src/eslint/test-description.ts'

const releaseFiles = ['src/release/**/*.cjs', 'bin/*.cjs']
const testFiles = ['tests/*.test.mjs', 'tests/*.test.ts']
const JA = String.raw`[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]`
const NO_JA = '題に日本語が無い（.claude/rules/test-titles.md）'
const KUTEN = '題が句点で終わる（.claude/rules/test-titles.md）'

export default defineConfig(
  { ignores: ['node_modules/**', 'test-results/**'] },
  js.configs.recommended,
  { files: releaseFiles, languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  {
    files: testFiles,
    languageOptions: { globals: globals.node },
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/valid-title': ['error', {
        mustMatch: { it: [JA, NO_JA], test: [JA, NO_JA] },
        mustNotMatch: { it: ['。$', KUTEN], test: ['。$', KUTEN] },
      }],
    },
  },
  // ci は定義書を持たないので、tests/interface/ に describe を足すと、どの題も止まる
  describeTitleConfig([]),
  tableKeyConfig(testFiles),
  testDescriptionConfig(testFiles),
  scenarioStepsConfig(testFiles),
  {
    files: ['features/**', 'bin/*.ts', 'tests/*.test.ts'],
    extends: [
      tsConfigs.strictTypeChecked,
      tsConfigs.stylisticTypeChecked,
      importX.flatConfigs.recommended,
      importX.flatConfigs.typescript,
      promise.configs['flat/recommended'],
      n.configs['flat/recommended'],
      unicorn.configs.recommended,
      regexpConfigs['flat/recommended'],
      security.configs.recommended,
      stylistic.configs.recommended,
    ],
  },
  {
    files: ['features/**/*.ts', 'bin/*.ts', 'tests/*.test.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { 'unused-imports': unusedImports },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      'unicorn/no-null': 'error',
      'no-restricted-syntax': ['error',
        { selector: 'TSEnumDeclaration', message: 'enum 禁止: const オブジェクト + as const か discriminated union を使う' },
        { selector: 'TSAsExpression', message: 'as キャスト禁止: satisfies か型ガードを使う' },
        { selector: 'TSModuleDeclaration', message: 'namespace 禁止: ESM モジュールを使う' },
      ],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      'unused-imports/no-unused-imports': 'error',
    },
  },
  {
    // PATH に置いて実行するテストダブルは、shebang を持つ
    files: ['features/steps/doubles/*.mjs'],
    rules: { 'n/hashbang': 'off' },
  },
  {
    files: ['features/**/*.js', 'features/**/*.mjs'],
    ...tsConfigs.disableTypeChecked,
  },
)
