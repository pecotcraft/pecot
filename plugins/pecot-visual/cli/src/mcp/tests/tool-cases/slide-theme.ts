// slide_theme の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

export const slideThemeCase: PublishedToolCase = {
  name: 'slide_theme',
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
    theme: { name: 'spy', spec: 'spy', declared: true, directory: '/spy', linked: true },
    declaration: {
      schema: 1,
      slide: { width: 0, height: 0 },
      fonts: { body: [], heading: [] },
      fontSizes: { heading: 0, headingSm: 0, body: 0, bodySm: 0, label: 0 },
      pptx: {},
      lint: { rules: {} },
      layouts: { references: 'spy' },
      drawio: { panels: {}, markerLayouts: [] },
    },
    categories: [],
    layouts: [],
  },
  windows: {
    baseArguments: { dir: path.join(MISSING_DIRECTORY, 'talk') },
    immediateFailure: 'not-slidev-project',
  },
}
