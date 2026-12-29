// slide_create の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, SPY_SKIPPED_LINT, type PublishedToolCase } from './tool-case.js'

// タグが無いため、取得の前に usage error で止まる。
const NO_TAG_THEME = 'git+https://example.invalid/org/theme.git'
// 生成先が既にあれば、取得の前に止まる（ネットワークには出ない）。
const TAGGED_THEME = 'git+https://example.invalid/org/theme.git#v1.0.0'

export const slideCreateCase: PublishedToolCase = {
  name: 'slide_create',
  contract: {
    parameters: {
      project_dir: 'string',
      theme: 'string',
      force: 'boolean',
    },
    required: ['project_dir', 'theme'],
    pathParameters: ['project_dir'],
    enums: {},
    defaults: { force: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    // git でテーマを取得するため、ネットワークに到達しうる。
    openWorld: true,
  },
  input: {
    minimal: { project_dir: '/work/deck', theme: 'file:/work/theme' },
    delivered: { project_dir: '/work/deck', theme: 'file:/work/theme', force: false },
    full: { project_dir: '/work/deck', theme: 'git+https://example.com/org/theme.git#v1.0.0', force: true },
    rejects: [
      ['必須の project_dir が無い', { theme: 'file:/work/theme' }],
      ['必須の theme が無い', { project_dir: '/work/deck' }],
      ['project_dir が数値', { project_dir: 1, theme: 'file:/work/theme' }],
      ['theme が数値', { project_dir: '/work/deck', theme: 1 }],
      ['force が文字列', { project_dir: '/work/deck', theme: 'file:/work/theme', force: 'true' }],
    ],
  },
  spyData: { event: 'spy', projectDir: '/spy', theme: { name: 'spy', spec: 'spy' }, categories: [], layouts: [], lint: SPY_SKIPPED_LINT },
  // タグの無いテーマの指定は、取得と生成先のどちらよりも先に弾かれる。
  fastFailure: { project_dir: path.join(MISSING_DIRECTORY, 'deck'), theme: NO_TAG_THEME },
  windows: {
    baseArguments: { project_dir: path.join(MISSING_DIRECTORY, 'deck'), theme: TAGGED_THEME },
    immediateFailure: 'dest-exists',
  },
}
