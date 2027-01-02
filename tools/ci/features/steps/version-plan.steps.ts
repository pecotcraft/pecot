/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { findPull } from './dependabot-pull.ts'
import type { CiWorld } from './world.ts'
import { commitFile, git, REPOSITORY, runScript, writeFile } from './world.ts'

function repository(world: CiWorld): string {
  return path.join(world.directory, 'repository')
}

Given('PR が、pecot-tools の配布物のソースコードを変更している', function (this: CiWorld) {
  // release group `pecot-tools` を持つ nx のリポジトリ。nx と hook は、このリポの実物を使用する
  const directory = repository(this)
  git(this.directory, ['init', '-q', '-b', 'main', directory])
  const group = { projects: ['pecot-tools'], projectsRelationship: 'fixed' }
  writeFile(path.join(directory, 'nx.json'), JSON.stringify({ release: { groups: { 'pecot-tools': group }, versionPlans: true } }))
  writeFile(path.join(directory, 'package.json'), '{"name": "version-plan-fixture", "private": true}\n')
  writeFile(path.join(directory, 'plugins/pecot-tools/project.json'), '{"name": "pecot-tools"}\n')
  writeFile(path.join(directory, '.gitignore'), 'node_modules\n.nx/\n.pecot/\n.githooks\n')
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(directory, 'node_modules'))
  symlinkSync(path.join(REPOSITORY, '.githooks'), path.join(directory, '.githooks'))
  git(directory, ['add', '-A'])
  git(directory, ['commit', '-q', '-m', 'main'])
  git(directory, ['update-ref', 'refs/remotes/origin/main', 'main'])
  git(directory, ['switch', '-q', '-c', 'topic'])
  commitFile(directory, 'plugins/pecot-tools/cli/src/tool.ts', 'export {}\n', 'feat: tool')
})

Given('PR に、version plan が無い', function (this: CiWorld) {
  // Dependabot の PR のファイルは、When がリポジトリに書き込む
  const files = findPull(this)?.latest.keys().toArray() ?? git(repository(this), ['ls-files']).split('\n')
  assert.deepEqual(files.filter(file => file.startsWith('.nx/version-plans/')), [])
})

When('GitHub が、PR の version plan の確認を開始する', function (this: CiWorld) {
  // ci.yml の version-plan の job が渡す環境変数
  runScript(this, 'bash tools/ci/bin/check-version-plan.sh', repository(this), {
    PRE_COMMIT_TO_REF: 'HEAD',
    PECOT_VERSION_PLAN_BASE: 'origin/main',
    PECOT_VERSION_PLAN_STRICT: '1',
    NX_DAEMON: 'false',
  })
})

Then('version plan の必須のチェックが失敗する', function (this: CiWorld) {
  const isShown = this.last.stdout.includes('release group [pecot-tools] のファイルを変更していますが')
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 1, shown: true }, this.last.stdout + this.last.stderr)
})
