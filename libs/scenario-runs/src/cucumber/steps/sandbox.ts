import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

import { Given } from '@cucumber/cucumber'

import { sandboxTarget } from '../../infra/sandbox-target.js'
import type { ScenarioWorld } from '../world.js'

function useSandbox(world: ScenarioWorld): void {
  const target = sandboxTarget()
  world.sandbox = target
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ
  mkdirSync(world.runDirectory, { recursive: true })
  execFileSync('git', ['clone', '--quiet', `https://github.com/${target.repo}.git`, world.childCwd], { stdio: 'pipe' })
}

Given('流す先に検証用のリポとボードを使う', function (this: ScenarioWorld) {
  useSandbox(this)
  this.attach(JSON.stringify(this.sandbox, undefined, 2), { mediaType: 'application/json', fileName: '検証用の流す先' })
})

Given('流す先に使い捨てのボードを使う', function (this: ScenarioWorld) {
  useSandbox(this)
  this.attach(`ボードの題に ${this.sandbox?.titlePrefix ?? ''} を入れる。片付けは sweep が題の接頭辞で行う`, { mediaType: 'text/plain', fileName: '使い捨てのボード' })
})
