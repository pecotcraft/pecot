// slide_page の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const slidePageCase: PublishedToolCase = {
  name: 'slide_page',
  contract: {
    parameters: {
      layout: 'string',
      dir: 'string',
      file: 'string',
      force: 'boolean',
    },
    required: ['layout', 'dir', 'file'],
    pathParameters: ['dir'],
    enums: {},
    defaults: { force: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    openWorld: false,
  },
  input: {
    minimal: { layout: 'cover', dir: '/work/deck', file: 'intro' },
    delivered: { layout: 'cover', dir: '/work/deck', file: 'intro', force: false },
    full: { layout: 'cover', dir: '/work/deck', file: 'intro.md', force: true },
    rejects: [
      ['必須の layout が無い', { dir: '/work/deck', file: 'intro' }],
      ['必須の dir が無い', { layout: 'cover', file: 'intro' }],
      ['必須の file が無い', { layout: 'cover', dir: '/work/deck' }],
      ['layout が数値', { layout: 1, dir: '/work/deck', file: 'intro' }],
      ['force が文字列', { layout: 'cover', dir: '/work/deck', file: 'intro', force: 'true' }],
    ],
  },
  spyData: {
    event: 'spy',
    layout: 'spy',
    category: 'spy',
    deprecated: false,
    path: '/spy.md',
    skeleton: '',
    reference: '',
    includes: {},
  },
  // 実在しない Slidev のプロジェクトはテーマを引く前に弾かれる (参照 yaml も開かない)。
  fastFailure: { layout: 'two-column', dir: path.join(MISSING_DIRECTORY, 'talk'), file: 'probe' },
  windows: {
    baseArguments: { layout: 'two-column', dir: path.join(MISSING_DIRECTORY, 'talk'), file: 'probe' },
    immediateFailure: 'not-slidev-project',
  },
}
