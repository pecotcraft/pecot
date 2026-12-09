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
import { tableKeyConfig } from './src/eslint/table-key.ts'
import { scenarioStepsConfig } from './src/eslint/scenario-steps.ts'
import { testDescriptionConfig } from './src/eslint/test-description.ts'

const JA = String.raw`[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]`
const NO_JA = '題に日本語が無い（.claude/rules/test-conventions.md）'
const KUTEN = '題が句点で終わる（.claude/rules/test-conventions.md）'

export default defineConfig(
  { ignores: ['coverage/**', 'node_modules/**', 'tests/fixtures/**', 'docs/**'] },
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
        { selector: 'TSAsExpression:not([typeAnnotation.typeName.name="const"])', message: 'as キャスト禁止: satisfies か型ガードを使う（as const は許す）' },
      ],
      'unused-imports/no-unused-imports': 'error',
    },
  },
  {
    // 層の向き: domain は infra・cli・validate-repository を知らず、infra は cli・validate-repository を知らない。
    files: ['src/**/*.ts'],
    rules: {
      'import-x/no-restricted-paths': ['error', {
        basePath: import.meta.dirname,
        zones: [
          { target: './src/domain', from: ['./src/infra', './src/validate-repository.ts', './src/commands-md.ts', './src/cli.ts'], message: 'domain は infra・cli を import しない' },
          { target: './src/infra', from: ['./src/validate-repository.ts', './src/commands-md.ts', './src/cli.ts'], message: 'infra は cli を import しない' },
        ],
      }],
    },
  },
  {
    // eslint.config.js が .ts のまま直に import する。Node の型の除去は .js を .ts に読み替えないので、相対の値の import を持てない。
    files: ['src/eslint/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ group: ['./*', '../*'], message: 'eslint の規則のファイルは相対の import を持たない（Node の型の除去が .js を .ts に読み替えない）' }],
      }],
    },
  },
  {
    rules: {
      // 定義書のデータは Record と Map を鍵で引く。引くのは自分のオブジェクトだけ。
      'security/detect-object-injection': 'off',
      // 読むパスは --root と、targets.json の検証済みの名前から作る。
      'security/detect-non-literal-fs-filename': 'off',
    },
  },
  {
    // zod が推論する型と ESTree の node の型は変更可能な型で、これらの関数がそれを引数に取る。テストは vitest の型と fixture の型を取る。
    // rule-tester.ts は、呼び出し側の RuleTester のクラスを受け取って書き換える。
    files: [
      'src/domain/commands-md.ts',
      'src/domain/diff.ts',
      'src/domain/environment-names.ts',
      'src/domain/field-map.ts',
      'src/domain/issues.ts',
      'src/domain/validate.ts',
      'src/eslint/describe-title.ts',
      'src/eslint/scenario-steps.ts',
      'src/eslint/table-key.ts',
      'src/eslint/test-description.ts',
      'src/vitest/rule-tester.ts',
      'tests/**/*.ts',
    ],
    rules: { '@typescript-eslint/prefer-readonly-parameter-types': 'off' },
  },
  {
    // zod の schema は宣言が入れ子になるのが普通の形。
    files: ['src/domain/schema.ts'],
    rules: { 'unicorn/max-nested-calls': ['error', { max: 5 }] },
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
  // 表を回すテストの題の $キー を確かめる。規則は src/eslint/table-key.ts にある。
  tableKeyConfig(['**/*.test.ts']),
  testDescriptionConfig(['**/*.test.ts']),
  scenarioStepsConfig(['**/*.test.ts']),
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tsConfigs.disableTypeChecked,
  },
)
