// slide_dev の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const slideDevCase: PublishedToolCase = {
  name: 'slide_dev',
  contract: {
    // `--remote` で全インタフェースに LISTEN する dev サーバを起こすため、openWorldHint は
    // 明示しない (「ネットワークに到達しないことが確定する」ツールではない)。
    parameters: {
      dir: 'string',
      port: 'integer',
      stop: 'boolean',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: { stop: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    openWorld: true,
  },
  input: {
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck', stop: false },
    full: { dir: '/work/deck', port: 3031, stop: true },
    rejects: [
      ['必須の dir が無い', {}],
      ['port が 0', { dir: '/work/deck', port: 0 }],
      ['port が 65536', { dir: '/work/deck', port: 65_536 }],
      ['port が小数', { dir: '/work/deck', port: 3030.5 }],
      ['port が文字列', { dir: '/work/deck', port: '3030' }],
      ['stop が文字列', { dir: '/work/deck', stop: 'true' }],
    ],
  },
  spyData: { event: 'spy', dir: '/spy' },
  // 実在しない Slidev のプロジェクトは spawn する前に弾かれる (dev サーバの ready 待ちには入らない)。
  fastFailure: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  windows: {
    baseArguments: { dir: path.join(MISSING_DIRECTORY, 'talk') },
    immediateFailure: 'slides-md-not-found',
  },
}
