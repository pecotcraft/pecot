// evidence_create の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const evidenceCreateCase: PublishedToolCase = {
  name: 'evidence_create',
  contract: {
    parameters: {
      input_path: 'string',
      out_path: 'string',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'out_path'],
    enums: {},
    defaults: {},
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: false,
  },
  input: {
    minimal: { input_path: '/work/spec.json' },
    delivered: { input_path: '/work/spec.json' },
    full: { input_path: '/work/spec.json', out_path: '/work/evidence.xlsx' },
    rejects: [
      ['必須の input_path が無い', {}],
      ['input_path が数値', { input_path: 1 }],
      ['out_path が真偽値', { input_path: '/work/spec.json', out_path: true }],
    ],
  },
  spyData: { event: 'spy', outPath: '/spy.xlsx', items: 0, annotations: 0, logs: 0, skipped: [] },
  fastFailure: { input_path: path.join(MISSING_DIRECTORY, 'spec.json') },
  windows: { baseArguments: { input_path: path.join(MISSING_DIRECTORY, 'spec.json') } },
  checksText: true,
}
