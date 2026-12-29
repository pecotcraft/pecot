/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時のディレクトリだけを読み書きする */
// git のテストダブル。リポジトリは FAKE_GIT_REPOSITORY の 1 つだけで、追跡しているファイルは無い
import { appendFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const [option, directory, ...command] = process.argv.slice(2)
const repository = process.env['FAKE_GIT_REPOSITORY']
const line = command.join(' ')

function answer() {
  if (option === '-C' && line === 'rev-parse --show-toplevel') {
    const isInside = !path.relative(repository, realpathSync(directory)).startsWith('..')
    return isInside ? { status: 0, stdout: `${repository}\n` } : { status: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' }
  }
  if (option === '-C' && line === 'ls-files --error-unmatch -- .pecotv/.gitignore') return { status: 1, stderr: 'error: pathspec did not match any file(s) known to git\n' }
  appendFileSync(process.env['FAKE_PROBLEMS'], `応答の無い git の呼び出し: ${process.argv.slice(2).join(' ')}\n`)
  return { status: 99 }
}

const { status, stdout = '', stderr = '' } = answer()
process.stdout.write(stdout)
process.stderr.write(stderr)
process.exitCode = status
