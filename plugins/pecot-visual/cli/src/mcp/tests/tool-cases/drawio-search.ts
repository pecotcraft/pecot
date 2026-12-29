// drawio_search の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import type { PublishedToolCase } from './tool-case.js'

export const drawioSearchCase: PublishedToolCase = {
  name: 'drawio_search',
  contract: {
    parameters: { query: 'string', library: 'string', limit: 'integer' },
    required: ['query'],
    pathParameters: [],
    enums: { library: ['aws', 'azure', 'icon'] },
    defaults: { limit: 10 },
    readOnly: true,
    destructive: false,
    idempotent: undefined,
    openWorld: false,
  },
  input: {
    minimal: { query: 'bedrock' },
    delivered: { query: 'bedrock', limit: 10 },
    full: { query: 'bedrock', library: 'aws', limit: 50 },
    rejects: [
      ['必須の query が無い', {}],
      ['query が空の文字列', { query: '' }],
      ['library が選択肢に無い', { query: 'bedrock', library: 'gcp' }],
      ['limit が 0', { query: 'bedrock', limit: 0 }],
      ['limit が上限の 50 を超える', { query: 'bedrock', limit: 51 }],
      ['limit が小数', { query: 'bedrock', limit: 1.5 }],
    ],
  },
  spyData: { shapes: [], total: 0 },
}
