import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

import { Before } from '@cucumber/cucumber'

import { retryGitRemote } from '../../infra/git-remote.js'
import { sandboxTarget } from '../../infra/sandbox-target.js'
import type { AssertWorld } from './world.js'

// 外へ書き込む Scenario は、検証用のリポとボードをテスト環境にする。タグで選び、Given には書かない
Before({ tags: '@github', name: '検証用のリポとボードを用意する' }, function (this: AssertWorld) {
  const target = sandboxTarget()
  this.sandbox = target
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ
  mkdirSync(this.runDirectory, { recursive: true })
  retryGitRemote(() => execFileSync('git', ['clone', '--quiet', `https://github.com/${target.repo}.git`, this.childCwd], { stdio: 'pipe' }))
  // CI の dev container には git の名前と認証が無いので、clone にだけ置く。認証は gh が push のときの GH_TOKEN を渡す
  const settings: readonly (readonly [string, string])[] = [['user.name', 'pecot-ci'], ['user.email', 'pecot-ci@users.noreply.github.com'], ['credential.https://github.com.helper', '!gh auth git-credential']]
  for (const [key, value] of settings) execFileSync('git', ['-C', this.childCwd, 'config', key, value], { stdio: 'pipe' })
  this.attach(JSON.stringify(target, undefined, 2), { mediaType: 'application/json', fileName: '検証用のリポとボード' })
})
