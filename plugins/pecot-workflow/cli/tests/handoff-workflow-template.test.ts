/**
@module-tag component-integration
*/
// 配布する pecot-handoff.yml が、安全な形を保つことを確かめる。
// actionlint は pre-commit が掛ける。
// .pre-commit-config.yaml の actionlint-system が、pecot-actions のワークフローも対象にする。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { attachOutput } from '../../../../tools/living-docs/src/vitest/attach.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PA-WORKFLOW-PECOT_HANDOFF')

const pluginRoot = path.resolve(import.meta.dirname, '..', '..')
const template = readFileSync(path.join(pluginRoot, 'cli/workflows/pecot-handoff.yml'), 'utf8')
const active = template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')

interface Step {
  'name'?: string
  'id'?: string
  'if'?: string
  'continue-on-error'?: boolean
  'uses'?: string
  'run'?: string
  'with'?: Record<string, unknown>
  'env'?: Record<string, string>
}
interface Job {
  'if'?: string
  'timeout-minutes'?: string
  'concurrency'?: unknown
  'permissions'?: Record<string, string>
  'env'?: Record<string, string>
  'steps': Step[]
}
interface Workflow {
  on: Record<string, { types?: string[] } | null>
  permissions?: unknown
  jobs: Record<string, Job>
}

// parse は unknown を返す。pecot-handoff.yml は下のテストが形を確かめる。
// eslint-disable-next-line no-restricted-syntax
const workflow = parse(template) as Workflow
const job: Job = workflow.jobs['handoff'] ?? { steps: [] }
const steps = job.steps
const condition = job.if ?? ''
const pecot = 'mcp__plugin_pecot-w_pecot-workflow__'
const official = 'mcp__github-official__'

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function stepUsing(action: string): Step {
  const step = steps.find(candidate => candidate.uses?.startsWith(`${action}@`))
  expect(step, `${action} の step が無い`).toBeDefined()
  return step ?? {}
}

const handoff = stepUsing('anthropics/claude-code-action')
const inputs = handoff.with ?? {}
const claudeArguments = text(inputs['claude_args'])
const record = steps.find(step => step.name === 'Record the run') ?? {}

function toolList(flag: string): string[] {
  const start = claudeArguments.indexOf(`${flag} "`)
  expect(start, `${flag} が claude_args に無い`).toBeGreaterThanOrEqual(0)
  const valueStart = start + flag.length + 2
  return claudeArguments.slice(valueStart, claudeArguments.indexOf('"', valueStart)).split(',').map(tool => tool.trim())
}

describe('pecot-handoff.yml', () => {
  it('1 行目に、ワークフローの名前と版の目印がある', async () => {
    await explains('配布する `pecot-handoff.yml` のテストです。1 行目が `# pecot-workflow-template: handoff 9` という、ワークフローの名前と版を示すコメントであることを確認します。')
    const text = givenStepSync('pecot-handoff.yml の本文がある', () => template)
    const first = whenStepSync('pecot-handoff.yml の 1 行目を読む', () => text.split('\n', 1)[0])
    thenStepSync('1 行目が、ワークフローの名前と版を示すコメントになっている', () => {
      expect(first).toBe('# pecot-workflow-template: handoff 9')
    })
  })

  it('契機は pull_request の closed だけになる', async () => {
    await explains('`pecot-handoff.yml` の、起動の契機（`on`）のテストです。公開リポジトリで既定の設定では実行されない `pull_request_target` を使わず、`on` が `pull_request` の `closed` だけであることを確認します。')
    const parsed = givenStepSync('pecot-handoff.yml がある', () => workflow)
    const triggers = whenStepSync('契機を読む', () => parsed.on)
    thenStepSync('契機が pull_request の closed だけになっている', () => {
      expect(triggers).toEqual({ pull_request: { types: ['closed'] } })
    })
  })

  it('job の if は、マージされた・同じリポの head・bot でないか許可した bot の PR だけを通す', async () => {
    await explains('`pecot-handoff.yml` の、job の `if` のテストです。マージされた PR、同じリポジトリの head、Bot ではないか許可した Bot の作成者の条件を含むことを確認します。`env.` と `secrets.` を参照しないことも確認します。')
    const jobIf = givenStepSync('pecot-handoff.yml に handoff の job の if がある', () => condition)
    const parts = whenStepSync('if の条件を読む', () => jobIf)
    thenStepSync('if が、マージされた・同じリポの head・Bot でないか許可した作成者の PR だけを通し、env. と secrets. を参照しない', () => {
      expect(parts).toContain('github.event.pull_request.merged')
      expect(parts).toContain('github.event.pull_request.head.repo.full_name == github.repository')
      expect(parts).toContain('github.event.pull_request.user.type != \'Bot\'')
      expect(parts).toContain('contains(fromJSON(vars.PECOT_HANDOFF_ALLOWED_BOTS || \'[]\'), github.event.pull_request.user.login)')
      expect(parts).not.toContain('env.')
      expect(parts).not.toContain('secrets.')
    })
  })

  it('PR のコードを checkout せず、既定のブランチを資格情報を残さずに読む', async () => {
    await explains('`pecot-handoff.yml` の、checkout の step のテストです。checkout が 1 回だけで既定のブランチと `persist-credentials: false` を指定し、PR の `head.sha` と `head.ref` を使わないことを確認します。')
    const jobSteps = givenStepSync('handoff の job の step がある', () => steps)
    const checkouts = whenStepSync('checkout の step を集める', () => jobSteps.filter(step => step.uses?.startsWith('actions/checkout@')))
    thenStepSync('checkout が 1 回だけで既定のブランチを指定し、persist-credentials が false であり、head.sha と head.ref を使わない', () => {
      expect(checkouts).toHaveLength(1)
      expect(checkouts[0]?.with).toEqual({ 'ref': '${{ github.event.repository.default_branch }}', 'persist-credentials': false })
      expect(active).not.toContain('head.sha')
      expect(active).not.toContain('head.ref')
    })
  })

  it('workflow 全体の permissions を持たず、job の permissions は 4 つだけになる', async () => {
    await explains('`pecot-handoff.yml` の、権限のテストです。workflow 全体の `permissions` を持たず、job の `permissions` が 4 つの権限だけであることを確認します。')
    const parsed = givenStepSync('pecot-handoff.yml がある', () => workflow)
    const permissions = whenStepSync('job の permissions を読む', () => parsed.jobs['handoff']?.permissions)
    thenStepSync('workflow 全体の permissions が無く、job の permissions が 4 つだけになっている', () => {
      expect(parsed).not.toHaveProperty('permissions')
      expect(permissions).toEqual({ 'contents': 'read', 'issues': 'write', 'pull-requests': 'read', 'id-token': 'write' })
    })
  })

  it('自前の GitHub App のトークンを発行する step を持たず、PECOT_WORKFLOW_APP_* を読まない', async () => {
    await explains('`pecot-handoff.yml` の、投稿者を決めるトークンのテストです。`actions/create-github-app-token` の step が存在せず、`PECOT_WORKFLOW_APP_*` を読まないことを確認します。')
    const jobSteps = givenStepSync('handoff の job の step がある', () => job.steps)
    const found = whenStepSync('トークン発行の step と PECOT_WORKFLOW_APP_* の参照を探す', () => ({
      hasAppToken: jobSteps.some(step => step.uses?.startsWith('actions/create-github-app-token@') === true),
      hasTokenStep: jobSteps.some(step => step.id === 'token'),
      readsAgentApp: active.includes('PECOT_WORKFLOW_APP_'),
    }))
    thenStepSync('トークン発行の step が無く、PECOT_WORKFLOW_APP_* を読まない', () => {
      expect(found).toEqual({ hasAppToken: false, hasTokenStep: false, readsAgentApp: false })
    })
  })

  it('github_token と PECOT_GITHUB_COM_TOKEN に github.token を渡し、OIDC の交換を避ける', async () => {
    await explains('`pecot-handoff.yml` の、action に渡すトークンのテストです。`github_token` と `PECOT_GITHUB_COM_TOKEN` の両方へ `github.token` を渡すことを確認します。')
    const actionInputs = givenStepSync('pecot-handoff.yml に claude-code-action の step の with がある', () => inputs)
    const environment = whenStepSync('action の env を読む', () => handoff.env)
    thenStepSync('github_token と PECOT_GITHUB_COM_TOKEN の両方に github.token を渡す', () => {
      expect(actionInputs['github_token']).toBe('${{ github.token }}')
      expect(environment).toEqual({ PECOT_GITHUB_COM_TOKEN: '${{ github.token }}' })
    })
  })

  it('OAuth のトークンを渡し、secret があれば Workload Identity Federation の 4 つの入力を空で渡す', async () => {
    await explains('`pecot-handoff.yml` の、Claude の認証（OAuth と Workload Identity Federation）の入力のテストです。`claude_code_oauth_token` へ secret を渡し、4 つの入力は secret の設定時に空文字で渡すことを確認します。')
    const federation = givenStepSync('Workload Identity Federation の 4 つの入力がある', (): [string, string][] => [
      ['anthropic_federation_rule_id', 'FEDERATION_RULE_ID'],
      ['anthropic_organization_id', 'ORGANIZATION_ID'],
      ['anthropic_service_account_id', 'SERVICE_ACCOUNT_ID'],
      ['anthropic_workspace_id', 'WORKSPACE_ID'],
    ])
    const actionInputs = whenStepSync('action の入力を読む', () => inputs)
    thenStepSync('OAuth のトークンを渡し、4 つの入力を secret の設定時に空文字で渡す', () => {
      expect(actionInputs['claude_code_oauth_token']).toBe('${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}')
      for (const [input, variable] of federation) {
        expect(new Map(Object.entries(actionInputs)).get(input)).toBe(`\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN == '' && vars.PECOT_AGENT_ANTHROPIC_${variable} || '' }}`)
      }
    })
  })

  it('action に、書き込み権限を持たない人を通す入力・追跡のモード・API キーを渡さない', async () => {
    await explains('`pecot-handoff.yml` の、action の入力のテストです。`allowed_non_write_users`・`track_progress`・`anthropic_api_key` のいずれも指定されていないことを確認します。')
    const keys = givenStepSync('渡さないキーの一覧がある', () => ['allowed_non_write_users', 'track_progress', 'anthropic_api_key'])
    const actionInputs = whenStepSync('action の入力を読む', () => inputs)
    thenStepSync('どのキーも action の入力に無い', () => {
      for (const key of keys) {
        expect(actionInputs).not.toHaveProperty(key)
      }
    })
  })

  it('action に、許可した bot の一覧を PECOT_HANDOFF_ALLOWED_BOTS から渡す', async () => {
    await explains('`pecot-handoff.yml` の、action の `allowed_bots` の入力のテストです。job の `if` と同じ `PECOT_HANDOFF_ALLOWED_BOTS` を `,` つなぎで渡すことを確認します。')
    const actionInputs = givenStepSync('pecot-handoff.yml に claude-code-action の step の with がある', () => inputs)
    const allowed = whenStepSync('allowed_bots の入力を読む', () => actionInputs['allowed_bots'])
    thenStepSync('allowed_bots が PECOT_HANDOFF_ALLOWED_BOTS を , でつないだ値になっている', () => {
      expect(allowed).toBe('${{ join(fromJSON(vars.PECOT_HANDOFF_ALLOWED_BOTS || \'[]\'), \',\') }}')
    })
  })

  it('プラグインを配布のマーケットプレイスから取る', async () => {
    await explains('`pecot-handoff.yml` の、プラグインの取得元のテストです。`plugin_marketplaces` が `https://github.com/pecotcraft/pecot.git`、`plugins` が `pecot-w@pecot` であることを確認します。')
    const actionInputs = givenStepSync('pecot-handoff.yml に claude-code-action の step の with がある', () => inputs)
    const source = whenStepSync('プラグインの取得元の入力を読む', () => ({ marketplaces: actionInputs['plugin_marketplaces'], plugins: actionInputs['plugins'] }))
    thenStepSync('マーケットプレイスが配布元で、プラグインが pecot-w@pecot になっている', () => {
      expect(source.marketplaces).toBe('https://github.com/pecotcraft/pecot.git')
      expect(source.plugins).toBe('pecot-w@pecot')
    })
  })

  it('prompt は w-handoff に PR を渡し、変数 PECOT_HANDOFF_PROJECT が設定されている場合だけ project=<名前> を足す', async () => {
    await explains('`pecot-handoff.yml` の、`prompt` のテストです。`/pecot-w:w-handoff` に PR を渡し、変数 `PECOT_HANDOFF_PROJECT` が設定されている場合だけ `project=<名前>` を付けることを確認します。')
    const actionInputs = givenStepSync('pecot-handoff.yml に claude-code-action の step の with がある', () => inputs)
    const prompt = whenStepSync('prompt の入力を読む', () => actionInputs['prompt'])
    thenStepSync('prompt が w-handoff に PR を渡し、変数が設定されている場合だけ project=<名前> を足す', () => {
      expect(prompt).toBe('/pecot-w:w-handoff ${{ github.repository }}/${{ github.event.pull_request.number }}${{ vars.PECOT_HANDOFF_PROJECT != \'\' && format(\' project={0}\', vars.PECOT_HANDOFF_PROJECT) || \'\' }}')
    })
  })

  it('claude_args は権限のモード・モデル・effort・ターンの上限を、既定値の式で持つ', async () => {
    await explains('`pecot-handoff.yml` の、`claude_args` のテストです。権限のモード・モデル・effort・ターンの上限が、変数と既定値を使った式で指定されていることを確認します。')
    const arguments_ = givenStepSync('pecot-handoff.yml に claude_args の入力がある', () => claudeArguments)
    const specified = whenStepSync('claude_args の指定を読む', () => arguments_)
    thenStepSync('権限のモード・モデル・effort・ターンの上限が、変数と既定値の式で指定されている', () => {
      expect(specified).toContain('--permission-mode default')
      expect(specified).toContain('--model ${{ vars.PECOT_HANDOFF_MODEL || \'opus\' }}')
      expect(specified).toContain('--effort ${{ vars.PECOT_HANDOFF_EFFORT || \'medium\' }}')
      expect(specified).toContain('--max-turns ${{ vars.PECOT_HANDOFF_MAX_TURNS || \'30\' }}')
      expect(specified).not.toContain('#')
    })
  })

  it('timeout-minutes は、変数を fromJSON で数に直す', async () => {
    await explains('`pecot-handoff.yml` の、`timeout-minutes` のテストです。変数 `PECOT_HANDOFF_TIMEOUT_MINUTES` を `fromJSON` で数値に変換する式であることを確認します。')
    const handoffJob = givenStepSync('pecot-handoff.yml に handoff の job がある', () => job)
    const timeout = whenStepSync('timeout-minutes を読む', () => handoffJob['timeout-minutes'])
    thenStepSync('timeout-minutes が、変数を fromJSON で数に直す式となっている', () => {
      expect(timeout).toBe('${{ fromJSON(vars.PECOT_HANDOFF_TIMEOUT_MINUTES || \'20\') }}')
    })
  })

  it('許可するツールは、PR と Issue を読むものとコメントの投稿だけになる', async () => {
    await explains('`pecot-handoff.yml` の、`--allowedTools` のテストです。PR と Issue の参照、コメントの投稿、`gh pr diff`・`gh pr view` に限られていることを確認します。')
    const flag = givenStepSync('claude_args に許可するツールの指定 --allowedTools がある', () => '--allowedTools')
    const tools = whenStepSync('許可するツールの一覧を読む', () => toolList(flag))
    thenStepSync('許可するツールが、PR と Issue を読むものとコメントの投稿だけになっている', () => {
      expect(tools).toEqual([
        'Read',
        official + 'issue_read',
        official + 'pull_request_read',
        official + 'add_issue_comment',
        official + 'update_issue_comment',
        'Bash(gh pr diff:*)',
        'Bash(gh pr view:*)',
      ])
    })
  })

  it('公式の GitHub の MCP サーバを digest で固定した docker で起動し、ツールを絞って --mcp-config で渡す', async () => {
    await explains('公式の GitHub の MCP サーバの設定のテストです。`github-official` が docker で `ghcr.io/github/github-mcp-server` の v2.3.0 を digest つきで起動することを確認します。token・ホスト・ツールを env で渡し、`--mcp-config` に job の env の値を渡すことも確認します。')
    const image = givenStepSync('GitHub の MCP サーバの image が v2.3.0 の digest つきで決まっている', () => 'ghcr.io/github/github-mcp-server:v2.3.0@sha256:f8ee4dedc7d5c8cb32854ab91cc92a31c55a8a5510708cf8742e9f9427588ca6')
    const server = whenStepSync('job の env から MCP サーバの設定を読む', (): unknown => JSON.parse(job.env?.['PECOT_HANDOFF_GITHUB_MCP'] ?? ''))
    thenStepSync('docker が image を digest つきで起動し、token・ホスト・ツールを env で渡し、--mcp-config に job の env の値を渡す', () => {
      expect(server).toEqual({
        mcpServers: {
          'github-official': {
            type: 'stdio',
            command: 'docker',
            args: ['run', '-i', '--rm', '-e', 'GITHUB_PERSONAL_ACCESS_TOKEN', '-e', 'GITHUB_HOST', '-e', 'GITHUB_TOOLS', image],
            env: {
              GITHUB_PERSONAL_ACCESS_TOKEN: '${PECOT_GITHUB_COM_TOKEN}',
              GITHUB_HOST: '${{ github.server_url }}',
              GITHUB_TOOLS: 'issue_read,add_issue_comment,update_issue_comment,pull_request_read',
            },
          },
        },
      })
      expect(claudeArguments).toContain('--mcp-config \'${{ env.PECOT_HANDOFF_GITHUB_MCP }}\'')
    })
  })

  it('書き換え・外部からの取得・clone・/proc の読み取りを拒否する', async () => {
    await explains('`pecot-handoff.yml` の、`--disallowedTools` のテストです。`Edit`・`Write`・`WebFetch`・`git clone`・`/proc` の読み取りなどを拒否する一覧であることを確認します。')
    const flag = givenStepSync('claude_args に拒否するツールの指定 --disallowedTools がある', () => '--disallowedTools')
    const tools = whenStepSync('拒否するツールの一覧を読む', () => toolList(flag))
    thenStepSync('拒否するツールが、書き換え・外部からの取得・clone・/proc の読み取りになっている', () => {
      expect(tools).toEqual([
        'Edit',
        'Write',
        'NotebookEdit',
        'AskUserQuestion',
        'Agent',
        'WebFetch',
        'WebSearch',
        'Bash(git clone:*)',
        'Read(//proc/**)',
      ])
    })
  })

  it('settings は、使われた effort を RUNNER_TEMP のファイルに書く PreToolUse のフックだけを持つ', async () => {
    await explains('`pecot-handoff.yml` の、`settings` のテストです。使われた effort を `RUNNER_TEMP` のファイルへ書き出す `PreToolUse` のフックだけを持つことを確認します。')
    const raw = givenStepSync('pecot-handoff.yml に settings の入力がある', () => text(inputs['settings']))
    const settings = whenStepSync('settings を JSON として読む', (): unknown => JSON.parse(raw))
    thenStepSync('settings が、effort を RUNNER_TEMP のファイルに書く PreToolUse のフックだけを持つ', () => {
      expect(settings).toEqual({
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'printf %s "$CLAUDE_EFFORT" > "$RUNNER_TEMP/pecot-handoff-effort"' }] }],
        },
      })
    })
  })

  it('記録の step は、action の直後に置かれ、実行のファイルのある run で動き、失敗しても job を失敗にしない', async () => {
    await explains('`pecot-handoff.yml` の、実行の記録を出す step のテストです。action の直後の最後の step であり、実行ファイルが存在する場合に動き、失敗しても job を失敗にしないことを確認します。')
    const recordStep = givenStepSync('pecot-handoff.yml に実行を記録する step がある', () => record)
    const position = whenStepSync('step の並びの中の位置を読む', () => ({ last: steps.at(-1), next: steps[steps.indexOf(handoff) + 1] }))
    thenStepSync('記録の step が action の直後の最後で、実行のファイルのある run で動き、失敗しても job を失敗にしない', () => {
      expect(position.last).toBe(recordStep)
      expect(position.next).toBe(recordStep)
      expect(recordStep.if).toBe('${{ always() && steps.claude.outputs.execution_file != \'\' }}')
      expect(recordStep['continue-on-error']).toBe(true)
      expect(recordStep.env).toEqual({ EXECUTION_FILE: '${{ steps.claude.outputs.execution_file }}' })
      expect(recordStep.run).not.toContain('${{')
    })
  })

  it('記録の jq は、モデル・effort・ツールの呼び出し・拒否を表に出し、コメントの本文を出さない', async () => {
    await explains('実行の記録を作る `jq` の式のテストです。模擬した実行ログを渡した場合に、モデル・effort・ツールの呼び出し・拒否を表に出力し、コメントの本文や考えた文は出力しないことを確認します。')
    const execution = givenStepSync('モデル・effort・ツールの呼び出し・拒否を含む模擬した実行ログがある', () => [
      { type: 'system', subtype: 'init', model: 'claude-opus-5-5' },
      { type: 'assistant', message: { content: [
        { type: 'text', text: '考えた文' },
        { type: 'tool_use', name: `${official}issue_read`, input: { issue_number: 7 } },
        { type: 'tool_use', name: `${pecot}issue_comment`, input: { issue_ref: 'o/r/1', template: 'merge-diff', message: '本文の中身' } },
      ] } },
      { type: 'result', subtype: 'success', num_turns: 3, permission_denials: [
        { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'gh issue close 1' } },
      ] },
    ])
    const summary = whenStepSync('実行ログを記録の jq に渡す', () => {
      const filter = /jq -r --arg effort "\$effort" '([^']*)'/.exec(record.run ?? '')?.[1] ?? ''
      const output = execFileSync('jq', ['-r', '--arg', 'effort', 'medium', filter], { input: JSON.stringify(execution), encoding: 'utf8' })
      attachOutput('jq（Handoff run の要約）', 0, output, '')
      return output
    })
    thenStepSync('要約の表が、モデル・effort・ツールの呼び出し・拒否を出し、コメントの本文や考えた文を出さない', () => {
      expect(summary).toContain('## Handoff run')
      expect(summary).toContain('| `claude-opus-5-5` | `medium` | `3` | `success` |')
      expect(summary).toContain(`| 1 | \`${official}issue_read\` | \`issue_number\` |`)
      expect(summary).toContain(`| 2 | \`${pecot}issue_comment\` | \`o/r/1\` |`)
      expect(summary).toContain('| `Bash` | `gh issue close 1` |')
      for (const hidden of ['考えた文', '本文の中身']) expect(summary).not.toContain(hidden)
    })
  })

  it('setup-node は、secret を持つ job なので npm のキャッシュを戻さず保存もしない', async () => {
    await explains('`pecot-handoff.yml` の、`actions/setup-node` のテストです。secret を持つ job のため、`package-manager-cache` が `false` で、npm のキャッシュを使わないことを確認します。')
    const action = givenStepSync('pecot-handoff.yml に actions/setup-node の step がある', () => 'actions/setup-node')
    const setupNode = whenStepSync('setup-node の step を読む', () => stepUsing(action))
    thenStepSync('package-manager-cache が false になっている', () => {
      expect(setupNode.with?.['package-manager-cache']).toBe(false)
    })
  })

  it('すべての action を 40 桁の SHA で固定する', async () => {
    await explains('`pecot-handoff.yml` の、action の指定のテストです。使っているすべての action が、40 桁の SHA で固定されていることを確認します。')
    const jobSteps = givenStepSync('handoff の job の step がある', () => steps)
    const uses = whenStepSync('step が使う action を集める', () => jobSteps.map(step => step.uses).filter(use => use !== undefined))
    thenStepSync('すべての action が 40 桁の SHA で固定されている', () => {
      expect(uses.length).toBeGreaterThan(0)
      for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/)
    })
  })
})
