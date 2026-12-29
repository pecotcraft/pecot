// drawio 系のツールのテストが共有する fixture のパスと一時ディレクトリ。

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach } from 'vitest'

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
// cli/ → plugins/pecot-visual
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
export const ICON_ROOT = path.join(PLUGIN_ROOT, 'assets', 'drawio-icons')
const FIXTURES = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio')
// 警告 0 件で URL を返す最小 fixture。
export const MINIMAL = path.join(FIXTURES, 'minimal.drawio')
// icons root で解決できない icon:// を含む fixture (url では警告、export では失敗になる)。
export const ICON_INCLUDED = path.join(FIXTURES, 'icon-included.drawio')
// icons root で全件解決できる fixture。
export const ICON_RESOLVABLE = path.join(FIXTURES, 'icon-resolvable.drawio')

/**
呼ぶたびに新しい一時ディレクトリを作る関数を返す。作ったものはテストごとに消す。
*/
export function useDrawioDirectories(): () => string {
  const directories: string[] = []
  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true })
    }
  })
  return () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-test-drawio-'))
    directories.push(directory)
    return directory
  }
}
