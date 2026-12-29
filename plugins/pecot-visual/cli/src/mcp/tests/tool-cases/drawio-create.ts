// drawio_create の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const drawioCreateCase: PublishedToolCase = {
  name: 'drawio_create',
  contract: {
    parameters: {
      input_path: 'string',
      mode: 'string',
      out_path: 'string',
      png: 'boolean',
      theme: 'string',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'out_path'],
    enums: { mode: ['view', 'edit'] },
    defaults: { mode: 'view', png: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  input: {
    minimal: { input_path: '/work/a.drawio' },
    delivered: { input_path: '/work/a.drawio', mode: 'view', png: true },
    full: { input_path: '/work/a.drawio', mode: 'edit', out_path: '/work/a.html', theme: 'file:/work/theme', png: false },
    rejects: [
      ['必須の input_path が無い', {}],
      ['mode が enum 外', { input_path: '/work/a.drawio', mode: 'preview' }],
      ['png が文字列', { input_path: '/work/a.drawio', png: 'true' }],
      ['theme が数値', { input_path: '/work/a.drawio', theme: 1 }],
      ['out_path が数値', { input_path: '/work/a.drawio', out_path: 1 }],
    ],
  },
  spyData: { event: 'spy', theme: { source: 'default', fonts: { body: [] } } },
  fastFailure: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio') },
  windows: { baseArguments: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio') } },
  checksText: true,
}
