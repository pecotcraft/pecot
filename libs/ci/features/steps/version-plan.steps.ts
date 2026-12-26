/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, git, literal, REPOSITORY, runScript, writeFile } from './world.ts'

function repository(world: CiWorld): string {
  return path.join(world.directory, 'repository')
}

Given(literal('PR が、`plugins/pecot-tools/cli/src/` のファイルを変更している'), function (this: CiWorld) {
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

Given('PR に、version plan のファイルが無い', function (this: CiWorld) {
  assert.equal(git(repository(this), ['ls-files', '.nx/version-plans']), '')
})

When(literal('`ci.yml` が、PR の version plan を確認する'), function (this: CiWorld, command: string) {
  // ci.yml の version-plan の job が渡す環境変数
  runScript(this, command, repository(this), {
    PRE_COMMIT_TO_REF: 'HEAD',
    PECOT_VERSION_PLAN_BASE: 'origin/main',
    PECOT_VERSION_PLAN_STRICT: '1',
    NX_DAEMON: 'false',
  })
})

Then(literal('必須のチェック `version-plan` が失敗する'), function (this: CiWorld) {
  const isShown = this.last.stdout.includes('release group [pecot-tools] のファイルを変更していますが')
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 1, shown: true }, this.last.stdout + this.last.stderr)
})
