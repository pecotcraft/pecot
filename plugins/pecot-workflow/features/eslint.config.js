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
]
