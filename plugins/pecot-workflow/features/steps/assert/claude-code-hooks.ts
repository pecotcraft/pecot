// Claude Code のフックを起動する step と、フックの設定・出力の step
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { assertExists, placeOf, runHook, sessionRepository, stateOf, twoRepositories, writeHooksConfig } from './hook-world.js'

const OUTPUT = z.looseObject({ hookSpecificOutput: z.looseObject({ permissionDecision: z.string().optional(), additionalContext: z.string().optional() }) })
const SYNCED = 'synced the branch with the remote'
const SCRATCHPAD = '/tmp/claude-0/app/s1/scratchpad'

// Claude の操作ごとの、Bash ツールのコマンド
const COMMANDS: Readonly<Record<string, string>> = {
  '`gh pr create` の別名の `gh pr new` で PR を作成する': 'gh pr new --fill',
  'リポジトリ `owner/repo` を指定して、`gh` で Issue を作成する': 'gh -R owner/repo issue create --title x',
  '`gh pr create` のヘルプを表示する': 'gh pr create --help',
  '`docs` のファイルから、文字列 `gh stack` を検索する': 'grep -rnE "gh pr|gh stack|gh issue" docs',
  '`gh` で PR を作成する': 'gh pr create --fill',
}

function hookOutput(world: World): z.infer<typeof OUTPUT>['hookSpecificOutput'] {
  const { stdout } = stateOf(world)
  return stdout.trim() === '' ? {} : OUTPUT.parse(JSON.parse(stdout)).hookSpecificOutput
}

function assertDecision(world: World, isExpected: (decision: string | undefined) => boolean): void {
  const decision = hookOutput(world).permissionDecision
  if (!isExpected(decision)) throw new Error(`permissionDecision: ${String(decision)}`)
}

function runBashHook(world: World, command: string, input: Readonly<Record<string, unknown>> = {}): void {
  runHook(world, 'pre-tool-use-bash.sh', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, ...input })
}

function startSession(world: World, source: string): void {
  runHook(world, 'session-start.sh', { hook_event_name: 'SessionStart', source })
}

Given('pecot-workflow のプラグインが有効になっている', function (this: World) {
  sessionRepository(this)
})

Given('Git リポジトリでないディレクトリ `\\/home\\/user` の直下に、リポジトリ `app` と `docs` がある', function (this: World) {
  twoRepositories(stateOf(this))
})

Given('Claude Code のセッションの一時フォルダが、`\\/tmp` の下にある', function (this: World) {
  sessionRepository(this)
})

Given(/^リポジトリの `hooks-config\.json` で、`([a-z-]+)` が(有効|無効)になっている$/u, function (this: World, key: string, value: string) {
  writeHooksConfig(sessionRepository(this), JSON.stringify({ [key]: value === '有効' }))
})

Given(/^`(app|docs)` の `hooks-config\.json` で、`([a-z-]+)` が(有効|無効)になっている$/u, function (this: World, name: string, key: string, value: string) {
  writeHooksConfig(placeOf(stateOf(this), name), JSON.stringify({ [key]: value === '有効' }))
})

Given('リポジトリの `hooks-config.json` に、`git-sync` の設定だけがある', function (this: World) {
  writeHooksConfig(sessionRepository(this), '{"git-sync": true}')
})

Given('リポジトリの `hooks-config.json` で、`gh-pr-create-check` を無効にする設定の末尾に、余分なカンマがある', function (this: World) {
  writeHooksConfig(sessionRepository(this), '{"gh-pr-create-check": false,}')
})

Given(/^(リポジトリ|`docs` )に、`hooks-config\.json` が無い$/u, function (this: World, place: string) {
  const repository = place === 'リポジトリ' ? sessionRepository(this) : placeOf(stateOf(this), 'docs')
  assertExists(path.join(repository, '.pecot', 'config', 'hooks-config.json'), false)
})

Given('利用者が、Claude Code のセッションを開始した', function (this: World) {
  startSession(this, 'startup')
})

When(/^利用者が、(?:`\/home\/user` で )?Claude Code のセッションを開始する$/u, function (this: World) {
  startSession(this, 'startup')
})

When('Claude Code が、会話をコンパクションする', function (this: World) {
  startSession(this, 'compact')
})

for (const [operation, command] of Object.entries(COMMANDS)) {
  When(`Claude が、${operation}`.replaceAll('/', String.raw`\/`), function (this: World) {
    runBashHook(this, command)
  })
}

When('Claude が、計画のレビュー用に、cucumber\\/gherkin を `app` の `.pecot\\/work\\/123\\/reviewer\\/` に clone する', function (this: World) {
  const destination = path.join(placeOf(stateOf(this), 'app'), '.pecot', 'work', '123', 'reviewer', 'gherkin')
  runBashHook(this, `git clone --depth 1 https://github.com/cucumber/gherkin.git ${destination}`)
})

When('Claude が、ファイル `a.txt` を、セッションの一時フォルダにコピーする', function (this: World) {
  runBashHook(this, `cp a.txt ${SCRATCHPAD}/a.txt`, { scratchpad_dir: SCRATCHPAD })
})

When('Claude が、`\\/home\\/user` で w-ready スキルを実行する', function (this: World) {
  runHook(this, 'pre-tool-use-skill.sh', { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'pecot-w:w-ready' } })
})

When(/^利用者が、(?:`\/home\/user` で )?w-ready スキルを実行する$/u, function (this: World) {
  runHook(this, 'user-prompt-submit.sh', { hook_event_name: 'UserPromptSubmit', prompt: '/pecot-w:w-ready' })
})

Then('コマンドが拒否される', function (this: World) {
  assertDecision(this, decision => decision === 'deny')
})

Then('コマンドが拒否されない', function (this: World) {
  assertDecision(this, decision => decision !== 'deny')
})

Then('利用者への確認無しで、コマンドが許可される', function (this: World) {
  assertDecision(this, decision => decision === 'allow')
})

Then('`.pecot\\/work\\/` への保存が、案内されない', function (this: World) {
  const context = hookOutput(this).additionalContext ?? ''
  if (context.includes('.pecot/work/')) throw new Error(`additionalContext: ${context}`)
})

Then('`hooks-config.json` を読み取れなかったことの警告が、標準エラーに出力される', function (this: World) {
  const { stderr } = stateOf(this)
  if (!stderr.includes('failed to parse hooks-config.json')) throw new Error(`標準エラー: ${stderr}`)
})

// 0 以外の終了コードは、Claude Code がフックのエラーとして扱う
Then('セッションが開始される', function (this: World) {
  const { status } = stateOf(this)
  if (status !== 0) throw new Error(`終了コード: ${String(status)}`)
})

Then(/^`([\w/-]+)` を remote と同期したことが、Claude に伝わる$/u, function (this: World, branch: string) {
  const { additionalContext = '' } = hookOutput(this)
  if (!additionalContext.includes(`${SYNCED} (branch: ${branch})`)) throw new Error(`additionalContext: ${additionalContext}`)
})

Then('remote と同期したことが、Claude に伝わらない', function (this: World) {
  const { stdout } = stateOf(this)
  if (stdout.includes(SYNCED)) throw new Error(`出力: ${stdout}`)
})
