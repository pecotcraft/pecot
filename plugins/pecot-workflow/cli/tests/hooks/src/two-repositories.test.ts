/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// Git リポジトリでないディレクトリの直下に 2 つのリポジトリがあるときの、フックの対象。git はテストダブルに替える。実物の git は features/ のシナリオが見る
import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { installFakeGit, repositoryReads } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'
import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { mockBin } from '../_helpers/mock-bin.js'
import { pluginRoot } from '../_helpers/paths.js'
import { runHookEntry } from '../_helpers/run.js'

testFeature('PW-HOOK-COMMON')

const NAMES = ['app', 'docs']

interface Workspace {
  readonly hookCase: HookCase
  /**
  Git リポジトリでない、セッションのディレクトリ
  */
  readonly parent: string
}

function twoRepositories(hasPecot: boolean): Workspace {
  const hookCase = createHookCase()
  const parent = path.join(hookCase.temporaryPath, 'user')
  const git = installFakeGit(mockBin(hookCase).binDirectory)
  for (const name of NAMES) {
    const repository = path.join(parent, name)
    mkdirSync(path.join(repository, '.git'), { recursive: true })
    if (hasPecot) mkdirSync(path.join(repository, '.pecot'))
    git.respond(repository, repositoryReads(repository, { remotes: { origin: `git@github.com:acme/${name}.git` } }))
  }
  hookCase.setEnv('CLAUDE_PROJECT_DIR', parent)
  hookCase.setEnv('CLAUDE_PLUGIN_ROOT', pluginRoot)
  return { hookCase, parent }
}

// .pecot/.gitignore のあるディレクトリ。親は .、直下のリポジトリは名前で返す
function initialized({ parent }: Workspace): readonly string[] {
  return ['.', ...NAMES].filter(name => existsSync(path.join(parent, name, '.pecot', '.gitignore')))
}

describe('直下に 2 つのリポジトリがあるディレクトリ', () => {
  it('セッションを開始すると、両方のリポジトリに .pecot/.gitignore を作成する', async () => {
    await explains('SessionStart のフックの対象のテストです。Git リポジトリでないディレクトリの直下に 2 つのリポジトリがある場合に、両方の `.pecot` に `.gitignore` を作成し、親のディレクトリには作成しないことを確認します。')
    const workspace = givenStepSync('直下の 2 つのリポジトリに .pecot がある', () => twoRepositories(true))
    const result = whenStepSync('セッションを開始する', () => runHookEntry(workspace.hookCase, 'session-start.sh', { hook_event_name: 'SessionStart', source: 'startup', cwd: workspace.parent }, { cwd: workspace.parent }))
    thenStepSync('両方のリポジトリだけに作成する', () => {
      expect(result.exitCode).toBe(0)
      expect(initialized(workspace)).toEqual(NAMES)
    })
  })

  it('片方のリポジトリの reviewer/ を保存先にして clone を実行すると、確認無しで許可する', async () => {
    await explains('PreToolUse のフックの対象のテストです。直下の 2 つのリポジトリの片方の `.pecot/work/123/reviewer/` に、絶対パスで `git clone` する場合に、利用者の確認無しで許可することを確認します。')
    const workspace = givenStepSync('直下に 2 つのリポジトリがある', () => twoRepositories(false))
    const command = `git clone --depth 1 https://github.com/cucumber/gherkin.git ${path.join(workspace.parent, 'app')}/.pecot/work/123/reviewer/gherkin`
    const result = whenStepSync('clone のコマンドを実行する', () => runHookEntry(workspace.hookCase, 'pre-tool-use-bash.sh', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: workspace.parent }, { cwd: workspace.parent }))
    thenStepSync('許可の判定を返す', () => {
      expect(result.exitCode).toBe(0)
      expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'allow' } })
    })
  })

  it.for([
    { name: 'Claude が w-ready のスキルを実行する', entry: 'pre-tool-use-skill.sh', input: { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'pecot-w:w-ready' } } },
    { name: '利用者が w-ready のコマンドを入力する', entry: 'user-prompt-submit.sh', input: { hook_event_name: 'UserPromptSubmit', prompt: '/pecot-w:w-ready' } },
  ])('$name と、両方のリポジトリに .pecot を作成し、親のディレクトリには作成しない', async ({ name, entry, input }) => {
    await explains(`スキルの実行の前に動くフックの対象のテストです。条件が「${name}」の場合に、\`.pecot\` の無い 2 つのリポジトリの両方に \`.pecot/.gitignore\` を作成することを確認します。`)
    const workspace = givenStepSync('直下の 2 つのリポジトリに .pecot が無い', () => twoRepositories(false))
    const result = whenStepSync('フックを起動する', () => runHookEntry(workspace.hookCase, entry, { ...input, cwd: workspace.parent }, { cwd: workspace.parent }))
    thenStepSync('両方のリポジトリだけに作成する', () => {
      expect(result.exitCode).toBe(0)
      expect(initialized(workspace)).toEqual(NAMES)
    })
  })
})
