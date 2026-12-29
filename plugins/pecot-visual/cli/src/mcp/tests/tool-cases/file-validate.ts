// file_validate の、全ツール共通のテスト（contract・input-acceptance）の入力と期待結果。

import type { HookToolCase } from './tool-case.js'

export const fileValidateCase: HookToolCase = {
  name: 'file_validate',
  isForHook: true,
  input: {
    minimal: { file_path: '/work/deck/pages/intro.md' },
    delivered: { file_path: '/work/deck/pages/intro.md' },
    full: { file_path: '/work/deck/pages/intro.md', cwd: '/work/deck' },
    rejects: [
      ['必須の file_path が無い', {}],
      ['file_path が数値', { file_path: 1 }],
      ['cwd が真偽値', { file_path: '/work/deck/pages/intro.md', cwd: true }],
    ],
  },
}
