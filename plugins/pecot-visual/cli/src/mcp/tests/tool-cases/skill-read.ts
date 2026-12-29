// skill_read の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import type { PublishedToolCase } from './tool-case.js'

export const skillReadCase: PublishedToolCase = {
  name: 'skill_read',
  contract: {
    parameters: { uri: 'string' },
    required: ['uri'],
    pathParameters: [],
    enums: {},
    defaults: {},
    readOnly: true,
    destructive: false,
    idempotent: undefined,
    openWorld: false,
  },
  input: {
    minimal: { uri: 'skill://v-evidence/SKILL.md' },
    delivered: { uri: 'skill://v-evidence/SKILL.md' },
    full: { uri: 'skill://v-evidence/SKILL.md' },
    rejects: [
      ['必須の uri が無い', {}],
      ['uri が数値', { uri: 1 }],
    ],
  },
  spyData: { contents: [] },
  fastFailure: { uri: 'skill://no-such-skill/SKILL.md' },
}
