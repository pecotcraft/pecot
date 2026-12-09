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
import { describeTitleConfig } from '../interface-spec/src/eslint/describe-title.ts'
import { scenarioStepsConfig } from '../interface-spec/src/eslint/scenario-steps.ts'
import { tableKeyConfig } from '../interface-spec/src/eslint/table-key.ts'
import { testDescriptionConfig } from '../interface-spec/src/eslint/test-description.ts'

const JA = String.raw`[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]`
const NO_JA = '題に日本語が無い（.claude/rules/test-conventions.md）'
const KUTEN = '題が句点で終わる（.claude/rules/test-conventions.md）'
const TEST_FILES = ['**/*.test.ts']

const baseRestrictedSyntax = [
  { selector: 'TSEnumDeclaration', message: 'enum 禁止: const オブジェクト + as const か discriminated union を使う' },
  { selector: 'TSModuleDeclaration', message: 'namespace 禁止: ESM モジュールを使う' },
  { selector: 'TSAsExpression', message: 'as キャスト禁止: satisfies か型ガードを使う。unknown から絞り込む場合は、説明を付けて eslint-disable-next-line を使う。' },
]

// 自分の package 名を読むと、bin の tsx の登録と別のモジュールになる
const selfImportPattern = {
  group: ['@pecot/scenario-runs-src', '@pecot/scenario-runs-src/*'],
  message: '自分の package 名を import しない: 相対パスを使う',
}

export default defineConfig(
  { ignores: ['coverage/**', 'node_modules/**', 'test-results/**', 'tests/fixtures/**'] },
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
      'no-restricted-syntax': ['error', ...baseRestrictedSyntax],
      'unused-imports/no-unused-imports': 'error',
      'no-restricted-imports': ['error', { patterns: [selfImportPattern] }],
      // 依存の向き: domain ← infra ← commands・cli
      'import-x/no-restricted-paths': ['error', {
        zones: [
          { target: './src/domain', from: './src/infra', message: 'domain から infra への import 禁止 (依存方向違反)' },
          { target: './src/domain', from: './src/commands.ts', message: 'domain から commands への import 禁止 (依存方向違反)' },
          { target: './src/domain', from: './src/cli.ts', message: 'domain から cli への import 禁止 (依存方向違反)' },
          { target: './src/infra', from: './src/commands.ts', message: 'infra から commands への import 禁止 (依存方向違反)' },
          { target: './src/infra', from: './src/cli.ts', message: 'infra から cli への import 禁止 (依存方向違反)' },
        ],
      }],
    },
  },
  {
    // domain は値を受けて値を返す関数だけにする。ファイル・git・nx・子の claude は infra に置く。
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [selfImportPattern, {
          group: ['node:fs', 'node:fs/*', 'fs', 'fs/*', 'node:child_process', 'child_process'],
          message: 'domain から node:fs・node:child_process の import 禁止 (I/O は infra に置く)',
        }, {
          group: ['node:os', 'os', 'node:net', 'net', 'node:http', 'http', 'node:https', 'https', 'node:process', 'process'],
          message: 'domain から node:os・node:net・node:http・node:https・node:process の import 禁止 (環境と通信は infra に置く)',
        }],
      }],
      'no-restricted-globals': ['error',
        { name: 'fetch', message: 'domain ではグローバルの fetch を使わない (通信を担うのは infra)' },
        { name: 'process', message: 'domain ではグローバルの process を使わない (env と終了を担うのは infra)' },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-console': 'error',
    },
  },
  {
    // Cucumber.js のステップ定義と hook は、this の World に状態を書く
    files: ['src/cucumber/**/*.ts', 'tests/features/steps/**/*.ts'],
    rules: {
      '@typescript-eslint/prefer-readonly-parameter-types': 'off',
    },
  },
  {
    files: TEST_FILES,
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
  // 定義書を持たないので、tests/interface/ に describe を足すと、どの題も止まる。
  describeTitleConfig([]),
  tableKeyConfig(TEST_FILES),
  testDescriptionConfig(TEST_FILES),
  // 最初からシナリオの書式で書く（.claude/rules/test-conventions.md の「シナリオの書式」）
  scenarioStepsConfig(TEST_FILES),
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tsConfigs.disableTypeChecked,
  },
)
