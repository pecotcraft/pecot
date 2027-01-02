import path from 'node:path'

import cli from '../cli/eslint.config.js'

const CLI = path.resolve(import.meta.dirname, '../cli')

// step 定義は cli の規則と tsconfig で確かめる。cli の外にあるので、設定のファイルだけをここに配置する
export default [
  ...cli,
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: false, project: [path.join(CLI, 'tsconfig.json')], tsconfigRootDir: CLI } },
  },
  {
    // GitHub の REST API を呼ぶツールを、テストダブルで確かめる step 定義
    files: ['steps/assert/app-create.ts', 'steps/assert/attachment-target.ts', 'steps/assert/ops-runs.ts', 'steps/assert/pr-tools.ts', 'steps/assert/pull-request-double.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // libs/workflow-core の関数を直接呼び出す step 定義。World ごとの状態を書き換え、Scenario ごとの一時ディレクトリだけを読み書きする。
    // GitHub のクライアントは、製品の要求と応答の処理を確認するために import する。
    files: ['steps/assert/workflow-core/**/*.ts'],
    rules: {
      '@typescript-eslint/prefer-readonly-parameter-types': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      'no-restricted-imports': 'off',
    },
  },
]
