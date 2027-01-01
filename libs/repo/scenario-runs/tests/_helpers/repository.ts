/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export interface TemporaryRepository {
  readonly root: string
  readonly write: (file: string, content: string) => void
  readonly git: (...arguments_: readonly string[]) => string
  readonly commit: (message: string) => string
  readonly remove: () => void
}

// 一時の git のリポ。commit は署名せず、利用者の設定を使わない
export function temporaryRepository(): TemporaryRepository {
  const root = mkdtempSync(path.join(tmpdir(), 'scenario-runs-'))
  const git = (...arguments_: readonly string[]): string => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...arguments_], { cwd: root, encoding: 'utf8' })
  git('init', '--quiet', '--initial-branch=main')
  return {
    root,
    write: (file, content) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), content)
    },
    git,
    commit: (message) => {
      git('add', '--all')
      git('commit', '--quiet', '--message', message)
      return git('rev-parse', 'HEAD').trim()
    },
    remove: () => {
      rmSync(root, { recursive: true, force: true })
    },
  }
}
