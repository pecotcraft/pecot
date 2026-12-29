// drawio_export の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const drawioExportCase: PublishedToolCase = {
  name: 'drawio_export',
  contract: {
    parameters: {
      input_path: 'string',
      icons_dir: 'string',
      out_path: 'string',
      pdf: 'boolean',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'icons_dir', 'out_path'],
    enums: {},
    defaults: { pdf: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  input: {
    minimal: { input_path: '/work/a.drawio' },
    delivered: { input_path: '/work/a.drawio', pdf: true },
    full: { input_path: '/work/a.drawio', icons_dir: '/work/icons', out_path: '/work/a.svg', pdf: false },
    rejects: [
      ['必須の input_path が無い', {}],
      ['input_path が数値', { input_path: 1 }],
      ['pdf が数値', { input_path: '/work/a.drawio', pdf: 0 }],
    ],
  },
  spyData: { event: 'spy', file: '/spy.svg', icons: 0 },
  fastFailure: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio'), icons_dir: MISSING_DIRECTORY },
  windows: { baseArguments: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio') } },
}
