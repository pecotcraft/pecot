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
    // libs/text-rules の関数とコマンドを直接呼び出す step 定義。World ごとの状態を書き換える
    files: ['steps/assert/text-rules/**/*.ts'],
    rules: { '@typescript-eslint/prefer-readonly-parameter-types': 'off' },
  },
]
