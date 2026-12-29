// slide_sync の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, SPY_SKIPPED_LINT, type PublishedToolCase } from './tool-case.js'

export const slideSyncCase: PublishedToolCase = {
  name: 'slide_sync',
  contract: {
    parameters: {
      dir: 'string',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: {},
    readOnly: false,
    destructive: true,
    idempotent: true,
    // テーマを git で取得しうる。
    openWorld: true,
  },
  input: {
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck' },
    full: { dir: '/work/deck' },
    rejects: [
      ['必須の dir が無い', {}],
      ['dir が配列', { dir: ['/work/deck'] }],
    ],
  },
  spyData: {
    event: 'spy',
    dir: '/spy',
    nodeModulesTarget: '/spy',
    theme: { name: 'spy', spec: 'spy', directory: '/spy' },
    categories: [],
    layouts: [],
    lint: SPY_SKIPPED_LINT,
  },
  fastFailure: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  windows: {
    baseArguments: { dir: path.join(MISSING_DIRECTORY, 'talk') },
    immediateFailure: 'not-slidev-project',
  },
}
