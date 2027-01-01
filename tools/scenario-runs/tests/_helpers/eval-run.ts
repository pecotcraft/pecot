/* eslint-disable security/detect-non-literal-fs-filename -- 書くのは一時ディレクトリの下だけ */
import { chmodSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { onTestFinished, vi } from 'vitest'

import { FAKE_PNPM, fixtureText, REPOSITORY_FILES, TRACE } from './eval-files.js'
import { temporaryRepository } from './repository.js'
import type { TemporaryRepository } from './repository.js'

export { FEATURES, FIXTURE_CASE, outputWithTraces, PLUGIN, setScore, W_READY, W_READY_RECORDS, W_READY_SCENARIO_ID } from './eval-files.js'

/**
eval のケースと、pnpm のテストダブルを置いたリポ。テストの後に消す
*/
export function evalRepository(): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
    vi.unstubAllEnvs()
  })
  for (const [file, content] of Object.entries(REPOSITORY_FILES)) repository.write(file, content)
  repository.write('.gitignore', '.pecot/\n.bin/\n')
  repository.write('.bin/pnpm', FAKE_PNPM)
  chmodSync(path.join(repository.root, '.bin/pnpm'), 0o755)
  repository.commit('initial')
  vi.stubEnv('PATH', `${path.join(repository.root, '.bin')}${path.delimiter}${process.env['PATH'] ?? ''}`)
  return repository
}

/**
fixture の trace を、リポの .pecot/trace.jsonl に置く。プラグインの写しのパスは fixture のまま
*/
export function writeTrace(repository: TemporaryRepository): string {
  repository.write(TRACE, fixtureText('w-ready-trace.jsonl'))
  return path.join(repository.root, TRACE)
}

export function headBlob(repository: TemporaryRepository, file: string): string {
  return repository.git('rev-parse', `HEAD:${file}`).trim()
}
