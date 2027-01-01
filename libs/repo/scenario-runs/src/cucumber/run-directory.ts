import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')

/**
1 つの Scenario の実行のディレクトリ。子のセッションの作業ディレクトリと写しは、pecot のリポの外に置く
*/
export function newRunDirectory(): string {
  const stamp = new Date().toISOString().replaceAll(/[-:]/g, '').replace(/\..*$/, '')
  return path.join(homedir(), '.cache', 'pecot', 'scenario-runs', `${stamp}-${randomBytes(4).toString('hex')}`)
}

/**
pickle の uri（cwd からの相対パス）を、リポのルートからのパスにする。リポの外の .feature は undefined
*/
export function repositoryFeature(uri: string): string | undefined {
  const relative = path.relative(REPO_ROOT, path.resolve(uri)).split(path.sep).join('/')
  return relative.startsWith('../') || path.isAbsolute(relative) ? undefined : relative
}
