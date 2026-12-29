// slide_convert の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import path from 'node:path'

import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-case.js'

const TRANSITION_TYPES = ['fade', 'morph']
const MORPH_OPTIONS = ['byObject', 'byWord', 'byChar']

export const slideConvertCase: PublishedToolCase = {
  name: 'slide_convert',
  contract: {
    parameters: {
      project_dir: 'string',
      out_path: 'string',
      transition_type: 'string',
      transition_duration_ms: 'integer',
      morph_option: 'string',
      cache: 'boolean',
    },
    required: ['project_dir'],
    pathParameters: ['project_dir', 'out_path'],
    enums: { transition_type: TRANSITION_TYPES, morph_option: MORPH_OPTIONS },
    defaults: { cache: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  input: {
    minimal: { project_dir: '/work/deck' },
    delivered: { project_dir: '/work/deck', cache: true },
    full: {
      project_dir: '/work/deck',
      out_path: '/work/out.pptx',
      transition_type: 'morph',
      transition_duration_ms: 800,
      morph_option: 'byWord',
      cache: false,
    },
    rejects: [
      ['必須の project_dir が無い', {}],
      ['project_dir が数値', { project_dir: 1 }],
      ['transition_type が enum 外', { project_dir: '/work/deck', transition_type: 'slide' }],
      ['morph_option が enum 外', { project_dir: '/work/deck', morph_option: 'byLine' }],
      ['transition_duration_ms が 0', { project_dir: '/work/deck', transition_duration_ms: 0 }],
      ['transition_duration_ms が小数', { project_dir: '/work/deck', transition_duration_ms: 1.5 }],
      ['transition_duration_ms が文字列', { project_dir: '/work/deck', transition_duration_ms: '500' }],
      ['cache が文字列', { project_dir: '/work/deck', cache: 'false' }],
    ],
  },
  spyData: { event: 'spy', input: '/spy', output: '/spy.pptx', durationMs: 0, errors: [], animationTimingRemovedSlides: 0 },
  fastFailure: {
    project_dir: path.join(MISSING_DIRECTORY, 'deck'),
    out_path: path.join(MISSING_DIRECTORY, 'deck.pptx'),
  },
  windows: { baseArguments: { project_dir: path.join(MISSING_DIRECTORY, 'deck') } },
}
