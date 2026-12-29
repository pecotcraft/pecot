// slide_lint の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const slideLintCase: PublishedToolCase = {
  name: 'slide_lint',
  contract: {
    parameters: {
      dir: 'string',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: {},
    readOnly: true,
    destructive: false,
    idempotent: undefined,
    openWorld: false,
  },
  input: {
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck' },
    full: { dir: '/work/deck' },
    rejects: [
      ['必須の dir が無い', {}],
      ['dir が数値', { dir: 1 }],
    ],
  },
  spyData: {
    event: 'spy',
    dir: '/spy',
    outcome: 'clean',
    lintedFileCount: 0,
    errorCount: 0,
    warningCount: 0,
    violations: [],
    skippedSymlinkDirectories: [],
  },
  fastFailure: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  windows: {
    baseArguments: { dir: path.join(MISSING_DIRECTORY, 'talk') },
    immediateFailure: 'not-slidev-project',
  },
}
