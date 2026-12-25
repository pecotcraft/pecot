/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Before, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

// claude plugin validate を 5 つの対象に実行するので、既定の 5 秒では足りない
setDefaultTimeout(120 * 1000)

export const REPOSITORY = path.resolve(import.meta.dirname, '../../..')

export class HookWorld extends World {
  directory = ''
  // hook を実行する、最小構成のリポジトリ
  repository = ''
  // hook に渡す PATH。空なら、呼び出し元の PATH に、引数を記録する claude を重ねる
  path = ''
  status = -1
  output = ''
}

setWorldConstructor(HookWorld)

Before(function (this: HookWorld) {
  const created = mkdtempSync(path.join(tmpdir(), 'githooks-features-'))
  this.directory = realpathSync(created)
})

After(function (this: HookWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})
