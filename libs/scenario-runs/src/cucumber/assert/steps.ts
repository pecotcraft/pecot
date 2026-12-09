/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, When } from '@cucumber/cucumber'

import { REPO_ROOT } from '../run-directory.js'
import type { AssertWorld } from './world.js'

Given('流す先に手元のディレクトリを使う', function (this: AssertWorld) {
  mkdirSync(this.childCwd, { recursive: true })
})

When('利用者が次のコマンドを実行する', function (this: AssertWorld, block: string) {
  const lines = block.split('\n').map(text => text.trim()).filter(text => text !== '')
  mkdirSync(this.runDirectory, { recursive: true })
  for (const [index, line] of lines.entries()) {
    this.commands.push(line)
    const script = path.join(this.runDirectory, `command-${String(index + 1)}.sh`)
    writeFileSync(script, `${line}\n`)
    const run = spawnSync('bash', [script], { cwd: REPO_ROOT, encoding: 'utf8' })
    this.commandOutput += `${run.stdout}${run.stderr}`
    this.commandExitCode = run.status ?? 1
    // 失敗した行の終了コードを Then に残す
    if (this.commandExitCode !== 0) {
      break
    }
  }
  this.attach(this.commandOutput, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})
