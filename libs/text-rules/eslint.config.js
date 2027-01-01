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
import vitest from '@vitest/eslint-plugin'
import stylistic from '@stylistic/eslint-plugin'
import { describeTitleConfig } from '../../tools/living-docs/src/eslint/describe-title.ts'
import { tableKeyConfig } from '../../tools/living-docs/src/eslint/table-key.ts'
import { scenarioStepsConfig } from '../../tools/living-docs/src/eslint/scenario-steps.ts'
import { testDescriptionConfig } from '../../tools/living-docs/src/eslint/test-description.ts'

const JA = String.raw`[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]`
const NO_JA = '題に日本語が無い（.claude/rules/test-titles.md）'
const KUTEN = '題が句点で終わる（.claude/rules/test-titles.md）'

export default defineConfig(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tsConfigs.strictTypeChecked,
  ...tsConfigs.stylisticTypeChecked,
  importX.flatConfigs.recommended,
  importX.flatConfigs.typescript,
  promise.configs['flat/recommended'],
  n.configs['flat/recommended'],
  unicorn.configs.recommended,
  regexpConfigs['flat/recommended'],
  security.configs.recommended,
  stylistic.configs.recommended,
  {
    files: ['**/*.ts'],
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
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/prefer-readonly-parameter-types': ['error', {
        ignoreInferredTypes: true,
        treatMethodsAsReadonly: true,
      }],
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', {
        'ts-expect-error': 'allow-with-description',
        'ts-ignore': true,
        'ts-nocheck': true,
        'ts-check': false,
        'minimumDescriptionLength': 10,
      }],
      'unicorn/no-null': 'error',
      'no-restricted-syntax': ['error',
        { selector: 'TSEnumDeclaration', message: 'enum 禁止: const オブジェクト + as const か discriminated union を使う' },
        { selector: 'TSModuleDeclaration', message: 'namespace 禁止: ESM モジュールを使う' },
        { selector: 'TSAsExpression', message: 'as キャスト禁止: satisfies か型ガードを使う' },
      ],
      'unused-imports/no-unused-imports': 'error',
      // bin は TypeScript で書き、dist/bin/*.js へ出して package.json の bin に載せる
      'n/hashbang': ['error', { convertPath: { 'bin/**/*.ts': [String.raw`^bin/(.+)\.ts$`, 'dist/bin/$1.js'] } }],
    },
  },
  {
    files: ['**/*.test.ts'],
    plugins: { vitest },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/valid-title': [
        'error',
        {
          mustMatch: { it: [JA, NO_JA], test: [JA, NO_JA] },
          mustNotMatch: { it: ['。$', KUTEN], test: ['。$', KUTEN] },
        },
      ],
    },
  },
  {
    // Cucumber.js のステップ定義は、this の World に状態を書く
    files: ['features/steps/**/*.ts'],
    rules: {
      '@typescript-eslint/prefer-readonly-parameter-types': 'off',
    },
  },
  // tests/interface/ のいちばん外の describe の題が、定義書の name にあるかを確かめる。
  // 規則は tools/living-docs/src/eslint/describe-title.ts にある。
  // text-rules は定義書を持たないので、tests/interface/ に describe を足すと、どの題も止まる。
  describeTitleConfig([]),
  // 表の題の $キー が、キーとして読める形かを確かめる。規則は tools/living-docs/src/eslint/table-key.ts にある。
  tableKeyConfig(['**/*.test.ts']),
  testDescriptionConfig(['**/*.test.ts']),
  scenarioStepsConfig(['**/*.test.ts']),
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tsConfigs.disableTypeChecked,
  },
)
