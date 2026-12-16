// 配布する自動レビューのワークフローの雛形（`cli/templates/workflow/pecot-review.yml`）の形を確かめる。
// actionlint は pre-commit が掛ける（.pre-commit-config.yaml の actionlint-system が雛形も対象にする）。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'
import { stoppedMarker } from '@pecot/workflow-core/domain/review-finish.js'
import { attachOutput } from '../../../../libs/interface-spec/src/vitest/attach.js'
import { markdownSection } from './_helpers/markdown-section.js'

const pluginRoot = path.resolve(import.meta.dirname, '..', '..')
const template = readFileSync(path.join(pluginRoot, 'cli/templates/workflow/pecot-review.yml'), 'utf8')
const documentPath = path.join(pluginRoot, 'skills/w-onboarding/references/review-workflow.md')

// ワークフローの jq の式を動かし、受けた出力を添付して返す。
function runJq(arguments_: readonly string[], input: string): string {
  const stdout = execFileSync('jq', [...arguments_], { input, encoding: 'utf8' })
  attachOutput(`jq ${arguments_.join(' ').slice(0, 80)}`, 0, stdout, '')
  return stdout
}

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
  'concurrency'?: Record<string, unknown>
  'permissions'?: Record<string, string>
  'env'?: Record<string, string>
  'steps': Step[]
}
interface Workflow {
  on: Record<string, { types?: string[] } | null>
  jobs: Record<string, Job>
}

// parse は unknown を返す。雛形は下のテストが形を確かめる。
// eslint-disable-next-line no-restricted-syntax
const workflow = parse(template) as Workflow
const job: Job = workflow.jobs['review'] ?? { steps: [] }
const steps = job.steps
const condition = job.if ?? ''
const phrase = 'vars.PECOT_REVIEW_TRIGGER_PHRASE || \'@pecotbot review\''

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function stepUsing(action: string): Step {
  const step = steps.find(candidate => candidate.uses?.startsWith(`${action}@`))
  expect(step, `${action} の step が無い`).toBeDefined()
  return step ?? {}
}

const review = stepUsing('anthropics/claude-code-action')
const reviewInputs = review.with ?? {}
const claudeArguments = text(reviewInputs['claude_args'])
const finish = steps.find(step => step.uses?.startsWith('pecotcraft/pecot/actions/review-finish@') === true) ?? {}
const checkPr = steps.find(step => step.id === 'pr') ?? {}
const checkFirst = steps.find(step => step.id === 'first') ?? {}
const record = steps.find(step => step.name === 'Record the run') ?? {}
const laterCondition = '${{ (github.event_name == \'pull_request\' && steps.first.outputs.ok != \'false\') || steps.pr.outputs.ok == \'true\' }}'

// job の if を、event_name の比べで始まる 2 つの枝に分ける。
function branch(event: string): string {
  const start = condition.indexOf(`github.event_name == '${event}'`)
  expect(start, `${event} の枝が無い`).toBeGreaterThanOrEqual(0)
  const others = ['pull_request', 'issue_comment'].filter(name => name !== event)
  const ends = others.map(name => condition.indexOf(`github.event_name == '${name}'`, start)).filter(index => index > start)
  return condition.slice(start, ends.length > 0 ? Math.min(...ends) : undefined)
}

function toolList(flag: string): string[] {
  const start = claudeArguments.indexOf(`${flag} "`)
  expect(start, `${flag} が claude_args に無い`).toBeGreaterThanOrEqual(0)
  const valueStart = start + flag.length + 2
  const value = claudeArguments.slice(valueStart, claudeArguments.indexOf('"', valueStart))
  return value.replaceAll(/\$\{\{.*?\}\}/g, '').split(',').map(tool => tool.trim()).filter(tool => tool !== '')
}

describe('review のワークフローの雛形', () => {
  it('1 行目に、テンプレートの名前と版を示すコメントが存在する', async () => {
    await explains('`pecot-review.yml` テンプレートの 1 行目のテストです。`# pecot-workflow-template: review <版の数字>` の形のコメントが存在することを確認します。')
    const text = givenStepSync('review のワークフローの雛形の本文がある', () => template)
    const first = whenStepSync('雛形の 1 行目を読む', () => text.split('\n', 1)[0])
    thenStepSync('1 行目が、テンプレートの名前と版を示すコメントになっている', () => {
      expect(first).toMatch(/^# pecot-workflow-template: review \d+$/)
    })
  })

  it('YAML として読み込め、review の job にステップが存在する', async () => {
    await explains('`pecot-review.yml` の構造のテストです。YAML として読み込め、`review` の job に 1 つ以上のステップが存在することを確認します。')
    const parsed = givenStepSync('review のワークフローの雛形を YAML として読んだ結果がある', () => workflow)
    const reviewSteps = whenStepSync('review の job の step を読む', () => parsed.jobs['review']?.steps ?? [])
    thenStepSync('step が 1 つ以上ある', () => {
      expect(reviewSteps.length).toBeGreaterThan(0)
    })
  })

  it('pull_request_target のトリガーを持たない', async () => {
    await explains('ワークフローのトリガーのテストです。`on` に `pull_request_target` が含まれないことを確認します。')
    const parsed = givenStepSync('review のワークフローの雛形を YAML として読んだ結果がある', () => workflow)
    const triggers = whenStepSync('トリガーを読む', () => parsed.on)
    thenStepSync('トリガーに pull_request_target が無い', () => {
      expect(triggers).not.toHaveProperty('pull_request_target')
    })
  })

  it('トリガーは pull_request の opened', async () => {
    await explains('ワークフローのトリガーのテストです。`on` が `pull_request` と `issue_comment` だけで、種類が `opened`・`ready_for_review`・`synchronize`・`created` だけであることを確認します。')
    const parsed = givenStepSync('review のワークフローの雛形を YAML として読んだ結果がある', () => workflow)
    const triggers = whenStepSync('トリガーを読む', () => parsed.on)
    thenStepSync('トリガーが pull_request と issue_comment だけで、種類が決まったものだけになっている', () => {
      expect(Object.keys(triggers).toSorted((a, b) => a.localeCompare(b))).toEqual(['issue_comment', 'pull_request'])
      expect(triggers['pull_request']?.types).toEqual(['opened', 'ready_for_review', 'synchronize'])
      expect(triggers['issue_comment']?.types).toEqual(['created'])
    })
  })

  it('pull_request の場合の条件は、fork・draft・bot の判定を持つ', async () => {
    await explains('job の `if` のうち、`pull_request` の側の条件のテストです。fork のリポジトリ・draft の PR・許可していない bot を除く判定が含まれることを確認します。')
    const event = givenStepSync('review の job の if に pull_request の枝がある', () => 'pull_request')
    const pullRequest = whenStepSync('if の pull_request の側の条件を読む', () => branch(event))
    thenStepSync('条件が fork・draft・許可していない bot を除く判定を含む', () => {
      expect(pullRequest).toContain('github.event.pull_request.head.repo.full_name == github.repository')
      expect(pullRequest).toContain('github.event.pull_request.draft')
      expect(pullRequest).toContain('contains(fromJSON(vars.PECOT_REVIEW_ALLOWED_BOTS || \'[]\'), github.event.pull_request.user.login)')
    })
  })

  it('issue_comment の場合の条件は、PR へのコメント・人・author_association・起動用のフレーズの 4 つの判定を持つ', async () => {
    await explains('job の `if` のうち、`issue_comment` の側の条件のテストです。PR へのコメントであること、Bot でないこと、`author_association`、起動用のフレーズに一致することの判定が含まれることを確認します。')
    const event = givenStepSync('review の job の if に issue_comment の枝がある', () => 'issue_comment')
    const comment = whenStepSync('if の issue_comment の側の条件を読む', () => branch(event))
    thenStepSync('条件が PR へのコメント・Bot でないこと・author_association・起動用のフレーズの判定を含む', () => {
      expect(comment).toContain('github.event.issue.pull_request')
      expect(comment).toContain('github.event.comment.user.type != \'Bot\'')
      expect(comment).toContain('contains(fromJSON(\'["OWNER","MEMBER","COLLABORATOR"]\'), github.event.comment.author_association)')
      expect(comment).toContain(`github.event.comment.body == (${phrase})`)
      expect(comment).toContain(`startsWith(github.event.comment.body, format('{0} ', ${phrase}))`)
      expect(comment).toContain(`startsWith(github.event.comment.body, format('{0}{1}', ${phrase}, fromJSON('"\\n"')))`)
      expect(comment).toContain(`startsWith(github.event.comment.body, format('{0}{1}', ${phrase}, fromJSON('"\\r\\n"')))`)
    })
  })

  it('issue_comment のときは PR の状態を確認し、checkout はその head.sha を使う', async () => {
    await explains('`issue_comment` で起動した場合のテストです。PR を確認するステップが結果を出力し、`checkout` がその `head.sha` を指定し、後続のステップが確認の結果に従うことを確認します。')
    const check = givenStepSync('雛形に PR の確認ステップがある', () => checkPr)
    const checkout = whenStepSync('checkout の step を読む', () => stepUsing('actions/checkout'))
    thenStepSync('PR の確認ステップが結果を出力し、checkout が head.sha を指定し、後続の step が確認の結果に従う', () => {
      expect(check.if).toContain('github.event_name == \'issue_comment\'')
      expect(check.run).toContain('GITHUB_OUTPUT')
      expect(checkout.with?.['ref']).toBe('${{ github.event.pull_request.head.sha || steps.pr.outputs.sha }}')
      expect(checkout.with?.['fetch-depth']).toBe(1)
      expect(checkout.with?.['persist-credentials']).toBe(false)
      const afterCheck = steps.slice(steps.indexOf(check) + 1)
      for (const step of afterCheck) {
        if (step === finish || step === record) continue
        expect(step.if, `${step.name ?? ''} が PR の確かめの結果を見ない`).toContain('steps.pr.outputs.ok == \'true\'')
      }
    })
  })

  it('前のレビューの確認ステップは、synchronize のときだけ動き、トークンと PR 番号を env で受け取る', async () => {
    await explains('前回のレビューの有無を確認するステップのテストです。`synchronize` のときだけ動き、トークンと PR 番号を環境変数で受け取って、結果を `GITHUB_OUTPUT` に書くことを確認します。')
    const check = givenStepSync('雛形に前のレビューの確認ステップがある', () => checkFirst)
    const recordStart = whenStepSync('開始時刻を記録する step の位置を読む', () => steps.findIndex(step => step.name === 'Record the start time'))
    thenStepSync('確認ステップが synchronize のときだけ動き、トークンと PR 番号を env で受け取って結果を GITHUB_OUTPUT に書く', () => {
      expect(check.if).toBe('${{ github.event.action == \'synchronize\' }}')
      expect(steps.indexOf(check)).toBeGreaterThan(recordStart)
      expect(check.env).toEqual({ GH_TOKEN: '${{ github.token }}', PR: '${{ github.event.pull_request.number }}' })
      expect(check.run).toContain('gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$PR/comments"')
      expect(check.run).toContain('echo "ok=$ok" >> "$GITHUB_OUTPUT"')
    })
  })

  it('前のレビューの確認ステップは、API の失敗を隠すパイプとプロセス置換を使わない', async () => {
    await explains('前回のレビューの有無を確認するステップのテストです。式の埋め込み・プロセス置換・パイプが含まれず、API の失敗が隠れないことを確認します。')
    const check = givenStepSync('雛形に前のレビューの確認ステップがある', () => checkFirst)
    const script = whenStepSync('確認ステップの run を読む', () => check.run)
    thenStepSync('run が式の埋め込み・プロセス置換・パイプを含まない', () => {
      expect(script).not.toContain('${{')
      expect(script).not.toContain('< <(')
      expect(script?.replace(/--jq '[^']*'/, '')).not.toContain('|')
    })
  })

  it('前のレビューの確認ステップの jq は、Bot の指摘の一覧と、レビューが止まったことを示すコメントだけを抽出する', async () => {
    await explains('前回のレビューの有無を確認する jq のテストです。Bot が投稿した指摘の一覧と、止まったことを示すコメントの ID だけを抽出し、人が書いたコメントは抽出しないことを確認します。')
    const { filter, comments } = givenStepSync('Bot の指摘・止まったことを示すコメント・人が書いたコメントと、確認ステップの jq の式がある', () => ({
      filter: /--jq '([^']*)'/.exec(checkFirst.run ?? '')?.[1] ?? '',
      comments: [
        { id: 1, user: { type: 'Bot' }, body: '\n## Findings — 先頭に改行がある' },
        { id: 2, user: { type: 'Bot' }, body: `止まった\n\n${stoppedMarker({ runId: '9', attempt: '1' })}\n` },
        { id: 3, user: { type: 'User' }, body: '## Findings — 人が書いた' },
        { id: 4, user: { type: 'Bot' }, body: '## Resolution — 関係の無いコメント' },
        { id: 5, user: { type: 'User' }, body: stoppedMarker({ runId: '9', attempt: '1' }) },
      ],
    }))
    const found = whenStepSync('確認ステップの jq にコメントを渡す', () => runJq(['-r', filter], JSON.stringify(comments)))
    thenStepSync('抽出したコメントの ID が、Bot の指摘と止まったことを示すコメントの 2 件になっている', () => {
      expect(found.trim().split('\n')).toEqual(['1', '2'])
    })
  })

  it('w-review が前回の指摘を取得する jq は、指摘の一覧と対応のコメントだけを抽出し、ログのコメントは抽出しない', async () => {
    await explains('`w-review` の `SKILL.md` にある、前回の指摘を取得する jq のテストです。`## Findings` と `## Resolution` のコメントだけを抽出し、CUJ のログに含まれる同じ見出しは抽出しないことを確認します。')
    const { filter, comments } = givenStepSync('指摘・対応・CUJ のログ・ふつうのコメントと、w-review の SKILL.md の jq の式がある', () => ({
      filter: /gh pr view [^\n]*--jq '([^']*)'/.exec(readFileSync(path.join(pluginRoot, 'skills/w-review/SKILL.md'), 'utf8'))?.[1] ?? '',
      comments: [
        { body: '\n## Findings — 先頭に改行がある' },
        { body: '## Resolution — 書き手の対応' },
        { body: '<details>\n<summary>CUJ 1 のログ</summary>\n\n```text\n## Findings — ログの途中の行\n```\n\n</details>' },
        { body: 'ふつうのコメント' },
      ],
    }))
    const found = whenStepSync('前回の指摘を取得する jq にコメントを渡す', () => runJq(['-r', filter], JSON.stringify({ comments })))
    thenStepSync('抽出したコメントが、指摘の一覧と対応のコメントだけになっている', () => {
      expect(found.trim().split('\n')).toEqual(['## Findings — 先頭に改行がある', '## Resolution — 書き手の対応'])
    })
  })

  it('前のレビューの確認ステップが探す文字列は、指摘の一覧のテンプレートと、止まったことを示す目印の書き出しに一致する', async () => {
    await explains('前回のレビューの有無を確認するステップの検索文字列のテストです。指摘の一覧のテンプレートの見出し `## Findings` と、止まったことを示す目印の書き出しが、検索する文字列と一致することを確認します。')
    const check = givenStepSync('雛形に前のレビューの確認ステップがある', () => checkFirst)
    const findings = whenStepSync('指摘の一覧のテンプレートを読む', () => readFileSync(path.join(pluginRoot, 'cli/templates/comment/review-findings.md'), 'utf8'))
    thenStepSync('確認ステップの検索文字列が、指摘の一覧の見出しと、止まったことを示す目印の書き出しに一致する', () => {
      // 書き方の説明のコメントの後ろにある、本文の最初の見出しを読む
      const heading = /^## \S+/mu.exec(findings.slice(findings.indexOf('-->')))?.[0]
      expect(heading).toBe('## Findings')
      expect(check.run).toContain('test("\\\\A\\\\s*## Findings")')
      expect(stoppedMarker({ runId: '1', attempt: '1' }).startsWith('<!-- pecot-review-stopped ')).toBe(true)
      expect(check.run).toContain('contains("<!-- pecot-review-stopped ")')
    })
  })

  it('Checkout から Review までのステップは、前回のレビューがある場合と、PR の確認を通らなかった場合に動かない', async () => {
    await explains('Checkout から Review までのステップのテストです。前回のレビューがある場合と PR の確認を通らなかった場合に動かない条件を持つことを確認します。')
    const actions = givenStepSync('Checkout・Setup Node・Review の 3 つの action がある', () => ['actions/checkout', 'actions/setup-node', 'anthropics/claude-code-action'])
    const conditions = whenStepSync('それぞれの step の if を読む', () => actions.map(action => stepUsing(action).if))
    thenStepSync('どの step の if も、前回のレビューがある場合と PR の確認を通らなかった場合は動かない条件を持つ', () => {
      for (const condition of conditions) expect(condition).toBe(laterCondition)
    })
  })

  it('PR の確認ステップは、コメントした人の permission を取得し、admin か write の場合だけ通す', async () => {
    await explains('PR を確認するステップのテストです。コメントした人の権限を取得し、`admin` と `write` の場合だけ通し、`role_name` は使わないことを確認します。')
    const check = givenStepSync('雛形に PR の確認ステップがある', () => checkPr)
    const script = whenStepSync('確認ステップの run を読む', () => check.run)
    thenStepSync('確認ステップが、コメントした人の権限を取得し、admin か write の場合だけ通し、role_name を使わない', () => {
      expect(check.env?.['COMMENTER']).toBe('${{ github.event.comment.user.login }}')
      expect(script).toContain('collaborators/$COMMENTER/permission" --jq .permission)')
      expect(script).toContain('case "$permission" in admin|write) ok=true')
      // role_name はカスタムロールの名前を返すので、書き込みを基にしたカスタムロールの人が止まる
      expect(script).not.toContain('role_name')
    })
  })

  it('PR の確認ステップは、起動用のコメントより後のコミットが head の場合は通さない', async () => {
    await explains('PR を確認するステップのテストです。起動用のコメントより後に作成されたコミットが head の場合に通さないよう、コメントとコミットの時刻を比較していることを確認します。')
    const check = givenStepSync('雛形に PR の確認ステップがある', () => checkPr)
    const script = whenStepSync('確認ステップの run を読む', () => check.run)
    thenStepSync('確認ステップが、コメントとコミットの時刻を比べて、後のコミットが head の場合は通さない', () => {
      expect(check.env?.['COMMENT_AT']).toBe('${{ github.event.comment.created_at }}')
      // CodeQL の CommentVsHeadDateCheck は、`date -d` で *_at を読む 2 つのコマンドを確かめと認める
      expect(script).toContain('commit_time=$(date -d "$COMMIT_AT" +%s)')
      expect(script).toContain('comment_time=$(date -d "$COMMENT_AT" +%s)')
      expect(script).toContain('[ "$commit_time" -le "$comment_time" ]')
    })
  })

  it('PR の確認ステップは、API の失敗をプロセス置換で隠さない', async () => {
    await explains('PR を確認するステップのテストです。プロセス置換と式の埋め込みを使わず、`gh api` の結果を変数に受け取っていることを確認します。')
    const check = givenStepSync('雛形に PR の確認ステップがある', () => checkPr)
    const script = whenStepSync('確認ステップの run を読む', () => check.run)
    thenStepSync('run がプロセス置換と式の埋め込みを使わず、gh api の結果を変数に受け取る', () => {
      expect(script).not.toContain('< <(')
      expect(script).toContain('pr=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR")')
      expect(script).not.toContain('${{')
    })
  })

  it('job の if・timeout-minutes・concurrency は、env を参照しない', async () => {
    await explains('job の設定のテストです。`if`・`timeout-minutes`・`concurrency` が `env` を参照しないことを確認します。')
    const reviewJob = givenStepSync('雛形に review の job がある', () => job)
    const settings = whenStepSync('if・timeout-minutes・concurrency を読む', () => ({ condition: reviewJob.if, timeout: reviewJob['timeout-minutes'], concurrency: reviewJob.concurrency }))
    thenStepSync('どれも env を参照しない', () => {
      expect(settings.condition).not.toContain('env.')
      expect(settings.timeout).not.toContain('env.')
      expect(JSON.stringify(settings.concurrency)).not.toContain('env.')
    })
  })

  it('利用者が変える 6 つの変数に、既定値の式がある', async () => {
    await explains('テンプレートの変数のテストです。利用者が変える 6 つの変数それぞれに、`vars.<名前> || \'<既定値>\'` の形で既定値を指定していることを確認します。')
    const text = givenStepSync('review のワークフローの雛形の本文がある', () => template)
    const expressions = whenStepSync('雛形に書かれた既定値の式を読む', () => text)
    thenStepSync('6 つの変数それぞれに、既定値の式がある', () => {
      expect(expressions).toContain(phrase)
      expect(expressions).toContain('vars.PECOT_REVIEW_ALLOWED_BOTS || \'[]\'')
      expect(expressions).toContain('vars.PECOT_REVIEW_MODEL || \'opus\'')
      expect(expressions).toContain('vars.PECOT_REVIEW_EFFORT || \'high\'')
      expect(expressions).toContain('vars.PECOT_REVIEW_MAX_TURNS || \'60\'')
      expect(expressions).toContain('vars.PECOT_REVIEW_TIMEOUT_MINUTES || \'30\'')
    })
  })

  it('timeout-minutes は、変数を fromJSON で数値に変換する', async () => {
    await explains('job の `timeout-minutes` のテストです。変数 `PECOT_REVIEW_TIMEOUT_MINUTES` を `fromJSON` で数値に変換し、既定値を 30 とした式であることを確認します。')
    const reviewJob = givenStepSync('雛形に review の job がある', () => job)
    const timeout = whenStepSync('timeout-minutes を読む', () => reviewJob['timeout-minutes'])
    thenStepSync('timeout-minutes が、変数を fromJSON で数値に変換する式となっている', () => {
      expect(timeout).toBe('${{ fromJSON(vars.PECOT_REVIEW_TIMEOUT_MINUTES || \'30\') }}')
    })
  })

  it('action に、書き込み権限を持たない人を通す入力・追跡のモード・API キーを渡さない', async () => {
    await explains('`claude-code-action` の入力のテストです。`allowed_non_write_users`・`track_progress`・`anthropic_api_key`・`restrict_untrusted_prs` が含まれないことを確認します。')
    const keys = givenStepSync('渡さないキーの一覧がある', () => ['allowed_non_write_users', 'track_progress', 'anthropic_api_key', 'restrict_untrusted_prs'])
    const actionInputs = whenStepSync('action の入力を読む', () => reviewInputs)
    thenStepSync('どのキーも action の入力に無い', () => {
      for (const key of keys) {
        expect(actionInputs).not.toHaveProperty(key)
      }
    })
  })

  it('OAuth のトークンを渡し、その secret が空の場合だけ Workload Identity Federation の 4 つの入力に変数の値を渡す', async () => {
    await explains('`claude-code-action` の認証の入力のテストです。OAuth のトークンを渡し、その secret が空の場合だけ Workload Identity Federation の入力を渡すことを確認します。')
    const federation = givenStepSync('Workload Identity Federation の 4 つの入力がある', (): [string, string][] => [
      ['anthropic_federation_rule_id', 'FEDERATION_RULE_ID'],
      ['anthropic_organization_id', 'ORGANIZATION_ID'],
      ['anthropic_service_account_id', 'SERVICE_ACCOUNT_ID'],
      ['anthropic_workspace_id', 'WORKSPACE_ID'],
    ])
    const actionInputs = whenStepSync('action の入力を読む', () => reviewInputs)
    thenStepSync('OAuth のトークンを渡し、その secret が空の場合だけ 4 つの入力に変数の値を渡す', () => {
      expect(actionInputs['claude_code_oauth_token']).toBe('${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}')
      for (const [input, variable] of federation) {
        expect(new Map(Object.entries(actionInputs)).get(input)).toBe(`\${{ secrets.CLAUDE_CODE_OAUTH_TOKEN == '' && vars.PECOT_AGENT_ANTHROPIC_${variable} || '' }}`)
      }
    })
  })

  it('classify_inline_comments には "false" を指定する', async () => {
    await explains('`claude-code-action` の入力のテストです。`classify_inline_comments` に文字列 `false` を指定していることを確認します。')
    const actionInputs = givenStepSync('review の step の with がある', () => reviewInputs)
    const value = whenStepSync('classify_inline_comments の入力を読む', () => actionInputs['classify_inline_comments'])
    thenStepSync('classify_inline_comments が文字列 false になっている', () => {
      expect(value).toBe('false')
    })
  })

  it('issue_comment のときは、PR の確認の後で、起動用のコメントに eyes のリアクションを付ける', async () => {
    await explains('`issue_comment` で起動した場合のテストです。PR の確認ステップより後に、起動用のコメントへ `eyes` のリアクションを付けるステップがあり、確認を通った場合だけ動くことを確認します。')
    const jobSteps = givenStepSync('review の job の step がある', () => steps)
    const acknowledge = whenStepSync('eyes のリアクションを付ける step を探す', () => jobSteps.find(step => step.run?.includes('content=eyes') === true))
    thenStepSync('PR の確認ステップより後に、確認を通った場合だけ動く eyes のリアクションの step がある', () => {
      expect(acknowledge).toBeDefined()
      expect(jobSteps.indexOf(acknowledge ?? {})).toBeGreaterThan(jobSteps.indexOf(checkPr))
      expect(acknowledge?.if).toContain('github.event_name == \'issue_comment\'')
      expect(acknowledge?.if).toContain('steps.pr.outputs.ok == \'true\'')
      expect(acknowledge?.run).not.toContain('${{')
    })
  })

  it('prompt は、PR の本文・タイトル・ブランチ名・コメントを埋め込まない', async () => {
    await explains('`claude-code-action` の `prompt` のテストです。`/pecot-w:w-review ` で始まり、PR の本文・タイトル・ブランチ名・コメントを埋め込まないことを確認します。')
    const actionInputs = givenStepSync('review の step の with がある', () => reviewInputs)
    const prompt = whenStepSync('prompt の入力を読む', () => text(actionInputs['prompt']))
    thenStepSync('prompt が /pecot-w:w-review で始まり、PR の本文・タイトル・ブランチ名・コメントを埋め込まない', () => {
      expect(prompt).toContain('/pecot-w:w-review ')
      for (const field of ['pull_request.body', 'pull_request.title', 'head.ref', 'comment.body', 'issue.title', 'issue.body']) {
        expect(prompt).not.toContain(field)
      }
    })
  })

  it('prompt は、変数 PECOT_REVIEW_PROJECT が設定されているときだけ、末尾に project=<名前> を追加する', async () => {
    await explains('`prompt` の末尾のテストです。変数 `PECOT_REVIEW_PROJECT` が空でない場合だけ、末尾に ` project=<名前>` を追加する式であることを確認します。')
    const actionInputs = givenStepSync('review の step の with がある', () => reviewInputs)
    const prompt = whenStepSync('prompt の入力を読む', () => text(actionInputs['prompt']))
    thenStepSync('prompt の末尾が、変数が空でない場合だけ project=<名前> を追加する式になっている', () => {
      expect(prompt.endsWith('${{ vars.PECOT_REVIEW_PROJECT != \'\' && format(\' project={0}\', vars.PECOT_REVIEW_PROJECT) || \'\' }}')).toBe(true)
    })
  })

  it('job の permissions は contents: read・pull-requests: write・issues: read・id-token: write だけになる', async () => {
    await explains('job の `permissions` のテストです。`contents: read`・`pull-requests: write`・`issues: read`・`id-token: write` の 4 つだけであることを確認します。')
    const reviewJob = givenStepSync('雛形に review の job がある', () => job)
    const permissions = whenStepSync('job の permissions を読む', () => reviewJob.permissions)
    thenStepSync('permissions が 4 つだけになっている', () => {
      expect(permissions).toEqual({ 'contents': 'read', 'pull-requests': 'write', 'issues': 'read', 'id-token': 'write' })
    })
  })

  it('自前の GitHub App のトークンを発行するステップを持たず、PECOT_AGENT_APP_* を読まない', async () => {
    await explains('投稿者を決めるトークンのテストです。`actions/create-github-app-token` のステップが存在せず、変数と secret の `PECOT_AGENT_APP_*` を読まないことを確認します。')
    const jobSteps = givenStepSync('review の job の step がある', () => steps)
    const found = whenStepSync('トークン発行の step と PECOT_AGENT_APP_* の参照を探す', () => ({
      hasAppToken: jobSteps.some(step => step.uses?.startsWith('actions/create-github-app-token@') === true),
      hasTokenStep: jobSteps.some(step => step.id === 'token'),
      readsAgentApp: template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n').includes('PECOT_AGENT_APP_'),
    }))
    thenStepSync('トークン発行の step が無く、PECOT_AGENT_APP_* を読まない', () => {
      expect(found).toEqual({ hasAppToken: false, hasTokenStep: false, readsAgentApp: false })
    })
  })

  it('github_token を渡さず、GH_TOKEN・PECOT_GITHUB_COM_TOKEN・後始末の token には github.token を渡す', async () => {
    await explains('トークンの受け渡しのテストです。`github_token` は渡さず、`GH_TOKEN`・`PECOT_GITHUB_COM_TOKEN`・後始末の `token` に `github.token` を渡すことを確認します。')
    const sources = givenStepSync('review・後始末・PR の確認・前のレビューの確認の step がある', () => ({ review, finish, checkPr, checkFirst }))
    const passed = whenStepSync('各 step の入力と env を読む', () => ({
      inputs: Object.keys(sources.review.with ?? {}),
      reviewToken: sources.review.env?.['PECOT_GITHUB_COM_TOKEN'],
      finishToken: sources.finish.with?.['token'],
      checkPrToken: sources.checkPr.env?.['GH_TOKEN'],
      checkFirstToken: sources.checkFirst.env?.['GH_TOKEN'],
    }))
    thenStepSync('github_token が渡されず、github.token が GH_TOKEN・PECOT_GITHUB_COM_TOKEN・後始末の token に渡される', () => {
      expect(passed.inputs).not.toContain('github_token')
      expect(passed.reviewToken).toBe('${{ github.token }}')
      expect(passed.finishToken).toBe('${{ github.token }}')
      expect(passed.checkPrToken).toBe('${{ github.token }}')
      expect(passed.checkFirstToken).toBe('${{ github.token }}')
    })
  })

  it('job に timeout-minutes と PR 番号ごとの concurrency があり、待機中の job を取り消さない', async () => {
    await explains('job の同時実行の設定のテストです。`timeout-minutes` が存在し、`concurrency` が PR 番号ごとのグループで、実行待ちの job を取り消さない設定であることを確認します。')
    const reviewJob = givenStepSync('雛形に review の job がある', () => job)
    const settings = whenStepSync('timeout-minutes と concurrency を読む', () => ({ hasTimeout: 'timeout-minutes' in reviewJob, concurrency: reviewJob.concurrency }))
    thenStepSync('timeout-minutes があり、concurrency が PR 番号ごとのグループで、待機中の job を取り消さない', () => {
      expect(settings.hasTimeout).toBe(true)
      expect(settings.concurrency).toEqual({
        'group': 'pecot-review-${{ github.event.pull_request.number || github.event.issue.number }}',
        'cancel-in-progress': false,
        'queue': 'max',
      })
    })
  })

  it('claude_args は権限モード・ターン数の上限・許可・拒否を持ち、コメントの行を含まない', async () => {
    await explains('`claude_args` のテストです。権限モード・ターン数の上限・モデル・effort・許可・拒否を指定し、`#` のコメントを含まないことを確認します。')
    const arguments_ = givenStepSync('雛形に claude_args の入力がある', () => claudeArguments)
    const specified = whenStepSync('claude_args の指定を読む', () => arguments_)
    thenStepSync('claude_args が権限モード・ターン数の上限・モデル・effort・許可・拒否を持ち、# のコメントを含まない', () => {
      expect(specified).toContain('--permission-mode default')
      expect(specified).toContain('--max-turns ${{ vars.PECOT_REVIEW_MAX_TURNS || \'60\' }}')
      expect(specified).toContain('--model ${{ vars.PECOT_REVIEW_MODEL || \'opus\' }}')
      expect(specified).toContain('--effort ${{ vars.PECOT_REVIEW_EFFORT || \'high\' }}')
      expect(specified).toContain('--allowedTools "')
      expect(specified).toContain('--disallowedTools "')
      expect(specified).not.toContain('#')
    })
  })

  it('Edit と Write を拒否し、Bash は PR を読み取る gh のコマンドだけを許可する', async () => {
    await explains('ツールの許可と拒否のテストです。`Edit` と `Write` は拒否し、`Bash` は `gh pr diff` と `gh pr view` だけを許可して、`gh api` や `git` は許可しないことを確認します。')
    const flags = givenStepSync('claude_args に許可と拒否のツールの指定がある', () => ({ allowedFlag: '--allowedTools', disallowedFlag: '--disallowedTools' }))
    const { allowed, disallowed } = whenStepSync('許可するツールと拒否するツールの一覧を読む', () => ({ allowed: toolList(flags.allowedFlag), disallowed: toolList(flags.disallowedFlag) }))
    thenStepSync('Edit と Write が拒否され、Bash は gh pr diff と gh pr view だけが許可される', () => {
      for (const tool of ['Edit', 'Write']) {
        expect(allowed.filter(entry => entry.startsWith(tool))).toEqual([])
        expect(disallowed).toContain(tool)
      }
      expect(allowed.filter(entry => entry.startsWith('Bash'))).toEqual(['Bash(gh pr diff:*)', 'Bash(gh pr view:*)'])
      for (const prefix of ['Bash(gh api', 'Bash(git', 'Bash(gh pr comment']) {
        expect(allowed.filter(entry => entry.startsWith(prefix))).toEqual([])
      }
      expect(disallowed).not.toContain('Bash')
    })
  })

  it('hook が許可を返す git clone と、環境変数を読み取れる /proc を拒否する', async () => {
    await explains('`--disallowedTools` の内容のテストです。`Edit`・`Write`・`NotebookEdit`・`AskUserQuestion`・`Agent` に加え、`Bash(git clone:*)` と `Read(//proc/**)` を拒否することを確認します。')
    const flag = givenStepSync('claude_args に拒否するツールの指定 --disallowedTools がある', () => '--disallowedTools')
    const disallowed = whenStepSync('拒否するツールの一覧を読む', () => toolList(flag))
    thenStepSync('Edit・Write・NotebookEdit・AskUserQuestion・Agent に加え、git clone と /proc の読み取りを拒否する', () => {
      expect(disallowed).toEqual([
        'Edit',
        'Write',
        'NotebookEdit',
        'AskUserQuestion',
        'Agent',
        'Bash(git clone:*)',
        'Read(//proc/**)',
      ])
    })
  })

  it('PECOT_REVIEW_WEB_ACCESS が false でないとき、Context7 を追加し、WebSearch・docs.github.com・Context7 のツールを許可する', async () => {
    await explains('変数 `PECOT_REVIEW_WEB_ACCESS` が `false` でない場合のテストです。Context7 の MCP 設定を追加し、`WebSearch`・`docs.github.com` の `WebFetch`・Context7 のツールを許可する式であることを確認します。')
    const arguments_ = givenStepSync('雛形に claude_args の入力がある', () => claudeArguments)
    const specified = whenStepSync('claude_args の指定を読む', () => arguments_)
    thenStepSync('Context7 の MCP 設定を追加し、WebSearch・docs.github.com の WebFetch・Context7 のツールを許可する式になっている', () => {
      expect(specified).toContain('${{ vars.PECOT_REVIEW_WEB_ACCESS != \'false\' && format(\'--mcp-config \'\'{0}\'\'\', secrets.CONTEXT7_API_KEY != \'\' && env.PECOT_REVIEW_CONTEXT7_WITH_KEY || env.PECOT_REVIEW_CONTEXT7) || \'\' }}')
      expect(specified).toContain('${{ vars.PECOT_REVIEW_WEB_ACCESS != \'false\' && \',WebSearch,WebFetch(domain:docs.github.com),mcp__context7__resolve-library-id,mcp__context7__query-docs\' || \'\' }}')
    })
  })

  it('WebFetch は docs.github.com だけをドメインつきで許可し、すべてのドメインは許可しない', async () => {
    await explains('`WebFetch` の許可のテストです。`--allowedTools` に含まれる `WebFetch` が、`WebFetch(domain:docs.github.com)` だけであることを確認します。')
    const arguments_ = givenStepSync('雛形に claude_args の入力がある', () => claudeArguments)
    const allowed = whenStepSync('許可するツールの指定を読む', () => /--allowedTools "([^"]*)"/.exec(arguments_)?.[1] ?? '')
    thenStepSync('許可する WebFetch が WebFetch(domain:docs.github.com) だけになっている', () => {
      expect(Array.from(allowed.matchAll(/WebFetch[^,']*/g), match => match[0])).toEqual(['WebFetch(domain:docs.github.com)'])
    })
  })

  it('PECOT_REVIEW_WEB_ACCESS が false のとき、WebFetch と WebSearch を拒否する', async () => {
    await explains('変数 `PECOT_REVIEW_WEB_ACCESS` が `false` の場合のテストです。`--disallowedTools` に `WebFetch` と `WebSearch` を追加する式であることを確認します。')
    const arguments_ = givenStepSync('雛形に claude_args の入力がある', () => claudeArguments)
    const specified = whenStepSync('claude_args の指定を読む', () => arguments_)
    thenStepSync('--disallowedTools に WebFetch と WebSearch を追加する式になっている', () => {
      expect(specified).toContain('Agent${{ vars.PECOT_REVIEW_WEB_ACCESS == \'false\' && \',WebFetch,WebSearch\' || \'\' }},Bash(git clone:*)')
    })
  })

  it('Context7 には OAuth を使わない URL で接続し、キーは step の env の CONTEXT7_API_KEY から渡す', async () => {
    await explains('Context7 の MCP 設定のテストです。`https://mcp.context7.com/mcp` に接続し、キーがある場合だけ `Authorization` ヘッダーに `CONTEXT7_API_KEY` を渡すことを確認します。')
    const environment = givenStepSync('review の job と step の env に Context7 の設定がある', () => ({ job: job.env, review: review.env }))
    const { withoutKey, withKey } = whenStepSync('Context7 の MCP 設定を JSON として読む', (): { withoutKey: unknown, withKey: unknown } => ({
      withoutKey: JSON.parse(environment.job?.['PECOT_REVIEW_CONTEXT7'] ?? ''),
      withKey: JSON.parse(environment.job?.['PECOT_REVIEW_CONTEXT7_WITH_KEY'] ?? ''),
    }))
    thenStepSync('OAuth を使わない URL に接続し、キーを step の env の CONTEXT7_API_KEY から渡す', () => {
      const server = { type: 'http', url: 'https://mcp.context7.com/mcp' }
      expect(withoutKey).toEqual({ mcpServers: { context7: server } })
      expect(withKey).toEqual({ mcpServers: { context7: { ...server, headers: { Authorization: 'Bearer ${CONTEXT7_API_KEY}' } } } })
      expect(environment.review?.['CONTEXT7_API_KEY']).toBe('${{ secrets.CONTEXT7_API_KEY }}')
    })
  })

  it('公式の GitHub の MCP サーバを digest で固定した docker で起動し、ツールを絞って --mcp-config で渡す', async () => {
    await explains('公式の GitHub の MCP サーバの設定のテストです。`github-official` が docker で `ghcr.io/github/github-mcp-server` の v2.3.0 を digest つきで起動することを確認します。token・ホスト・ツールを env で渡し、`--mcp-config` に job の env の値を渡すことも確認します。')
    const image = givenStepSync('GitHub の MCP サーバの image が v2.3.0 の digest つきで決まっている', () => 'ghcr.io/github/github-mcp-server:v2.3.0@sha256:f8ee4dedc7d5c8cb32854ab91cc92a31c55a8a5510708cf8742e9f9427588ca6')
    const server = whenStepSync('job の env から MCP サーバの設定を読む', (): unknown => JSON.parse(job.env?.['PECOT_REVIEW_GITHUB_MCP'] ?? ''))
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
      expect(claudeArguments).toContain('--mcp-config \'${{ env.PECOT_REVIEW_GITHUB_MCP }}\'')
    })
  })

  it('許可するツールは仕様で定めたものだけで、マージ・クローズ・リリースのツールを含まない', async () => {
    await explains('`--allowedTools` の内容のテストです。`Read`・`Glob`・`Grep` と、PR・Issue の参照とコメントのツールなど 11 件だけで、マージ・クローズ・リリースに関わるツールを含まないことを確認します。')
    const flag = givenStepSync('claude_args に許可するツールの指定 --allowedTools がある', () => '--allowedTools')
    const allowed = whenStepSync('許可するツールの一覧を読む', () => toolList(flag))
    thenStepSync('許可するツールが仕様で定めた 11 件だけで、マージ・クローズ・リリースのツールを含まない', () => {
      const pecot = 'mcp__plugin_pecot-w_pecot-workflow__'
      const official = 'mcp__github-official__'
      expect(allowed).toEqual([
        'Read',
        'Glob',
        'Grep',
        `${pecot}issue_comment_check`,
        `${official}issue_read`,
        `${official}pull_request_read`,
        `${official}add_issue_comment`,
        `${official}update_issue_comment`,
        'mcp__github_inline_comment__create_inline_comment',
        'Bash(gh pr diff:*)',
        'Bash(gh pr view:*)',
      ])
      for (const tool of allowed) expect(tool).not.toMatch(/merge|close|release|session_finish|branch_delete/)
    })
  })

  it('利用者が追加する許可は、job の env の変数から --allowedTools の末尾に追加する', async () => {
    await explains('利用者によるツールの追加のテストです。job の `env` の `PECOT_REVIEW_EXTRA_ALLOWED_TOOLS` が空で、値があるときだけ `--allowedTools` の末尾に追加する式であることを確認します。')
    const reviewJob = givenStepSync('雛形に review の job がある', () => job)
    const environment = whenStepSync('job の env を読む', () => reviewJob.env)
    thenStepSync('PECOT_REVIEW_EXTRA_ALLOWED_TOOLS は空で、値のあるときだけ --allowedTools の末尾へ追加する式を持つ', () => {
      expect(environment?.['PECOT_REVIEW_EXTRA_ALLOWED_TOOLS']).toBe('')
      expect(Object.keys(environment ?? {})).toEqual(['PECOT_REVIEW_GITHUB_MCP', 'PECOT_REVIEW_EXTRA_ALLOWED_TOOLS', 'PECOT_REVIEW_CONTEXT7', 'PECOT_REVIEW_CONTEXT7_WITH_KEY'])
      expect(claudeArguments).toContain('${{ env.PECOT_REVIEW_EXTRA_ALLOWED_TOOLS != \'\' && format(\',{0}\', env.PECOT_REVIEW_EXTRA_ALLOWED_TOOLS) || \'\' }}"')
    })
  })

  it('利用者が追加する行の範囲は、開始と終了を示すコメントで囲む', async () => {
    await explains('利用者が追加する行の範囲のテストです。`allowed-tools` と `prepare` のそれぞれに、開始と終了のコメント（`# pecot-review:<名前>:begin` と `:end`）が存在することを確認します。')
    const areas = givenStepSync('利用者が追加する行の範囲の名前がある', () => ['allowed-tools', 'prepare'])
    const text = whenStepSync('雛形の本文を読む', () => template)
    thenStepSync('どの範囲にも、開始と終了のコメントがこの順で存在する', () => {
      for (const area of areas) {
        const begin = text.indexOf(`# pecot-review:${area}:begin`)
        const end = text.indexOf(`# pecot-review:${area}:end`)
        expect(begin, `${area} の開始の印が無い`).toBeGreaterThanOrEqual(0)
        expect(end, `${area} の終了の印が無い`).toBeGreaterThan(begin)
      }
    })
  })

  it('後始末の step は、前のレビューの跡で飛ばした run のほかは if: always() で動き、PR の番号を with で渡す', async () => {
    await explains('後始末のステップ（`review-finish` の action）のテストです。前回のレビューがあった場合を除いて `always()` で動き、`run` を持たず、PR の番号を `with` で渡すことを確認します。')
    const finishStep = givenStepSync('雛形に review-finish の action の step がある', () => finish)
    const inputsOfFinish = whenStepSync('後始末の step の with を読む', () => finishStep.with ?? {})
    thenStepSync('後始末の step が、前回のレビューがあった場合を除いて always() で動き、run を持たず、PR の番号を with で渡す', () => {
      expect(finishStep.if).toBe('${{ always() && steps.first.outputs.ok != \'false\' }}')
      expect(finishStep.run).toBeUndefined()
      expect(inputsOfFinish['pr']).toBe('${{ github.event.pull_request.number || github.event.issue.number }}')
    })
  })

  it('後始末の step は自動レビューの 4 つの値を with で受け、自動レビューのトークンの値そのものは受けない', async () => {
    await explains('後始末のステップの入力のテストです。job の状態など 4 つの値を `with` で受け取り、トークンの値そのものは受け取らないことを確認します。')
    const finishStep = givenStepSync('雛形に review-finish の action の step がある', () => finish)
    const inputsOfFinish = whenStepSync('後始末の step の with を読む', () => finishStep.with ?? {})
    thenStepSync('後始末の step が 4 つの値を with で受け、トークンの値そのものは受けない', () => {
      expect(inputsOfFinish).toMatchObject({
        'job-status': '${{ job.status }}',
        'review-outcome': '${{ steps.claude.outcome }}',
        'review-conclusion': '${{ steps.claude.outputs.conclusion }}',
        'review-has-token': '${{ steps.claude.outputs.github_token != \'\' }}',
      })
      const finishValues = [...Object.values(inputsOfFinish), ...Object.values(finishStep.env ?? {})]
      for (const value of finishValues) {
        expect(value).not.toBe('${{ steps.claude.outputs.github_token }}')
      }
    })
  })

  it('後始末の step は、実行のファイルと最初の step が記録した開始時刻を with で、合言葉の変数を env で受ける', async () => {
    await explains('後始末のステップの入力のテストです。実行結果のファイルと開始時刻を `with` で、起動用のフレーズの変数を `env` で受け取ることを確認します。')
    const finishStep = givenStepSync('雛形に review-finish の action の step がある', () => finish)
    const inputsOfFinish = whenStepSync('後始末の step の with を読む', () => finishStep.with ?? {})
    thenStepSync('実行結果のファイルと開始時刻を with で、起動用のフレーズの変数を env で受ける', () => {
      expect(steps[0]?.id).toBe('start')
      expect(steps[0]?.run).toBe('echo "time=$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$GITHUB_OUTPUT"')
      expect(inputsOfFinish).toMatchObject({
        'execution-file': '${{ steps.claude.outputs.execution_file }}',
        'since': '${{ steps.start.outputs.time }}',
      })
      expect(finishStep.env).toEqual({ PECOT_REVIEW_TRIGGER_PHRASE: '${{ vars.PECOT_REVIEW_TRIGGER_PHRASE }}' })
    })
  })

  it('Review の settings は、使われた effort を RUNNER_TEMP のファイルに書き出す PreToolUse の hook だけを持つ', async () => {
    await explains('Review ステップの `settings` のテストです。使われた effort を `RUNNER_TEMP` のファイルへ書き出す `PreToolUse` の hook だけを持つことを確認します。')
    const raw = givenStepSync('review の step に settings の入力がある', () => text(reviewInputs['settings']))
    const settings = whenStepSync('settings を JSON として読む', (): unknown => JSON.parse(raw))
    thenStepSync('settings が、effort を RUNNER_TEMP のファイルに書き出す PreToolUse の hook だけを持つ', () => {
      expect(settings).toEqual({
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'printf %s "$CLAUDE_EFFORT" > "$RUNNER_TEMP/pecot-review-effort"' }] }],
        },
      })
    })
  })

  it('記録のステップは、Review の直後に置かれ、実行結果のファイルがある場合に動き、失敗しても job を失敗にしない', async () => {
    await explains('記録のステップ（`Record the run`）のテストです。Review の直後にあり、実行結果のファイルがある場合に動き、`continue-on-error` で job を失敗にしないことを確認します。')
    const recordStep = givenStepSync('雛形に実行を記録する step がある', () => record)
    const next = whenStepSync('Review の次の step を読む', () => steps[steps.indexOf(review) + 1])
    thenStepSync('記録の step が Review の直後にあり、実行結果のファイルがある場合に動き、失敗しても job を失敗にしない', () => {
      expect(next).toBe(recordStep)
      expect(recordStep.if).toBe('${{ always() && steps.claude.outputs.execution_file != \'\' }}')
      expect(recordStep['continue-on-error']).toBe(true)
      expect(recordStep.env).toEqual({ EXECUTION_FILE: '${{ steps.claude.outputs.execution_file }}' })
      expect(recordStep.run).not.toContain('${{')
    })
  })

  it('記録の jq は、モデル・effort・ツールの呼び出し・拒否を表に表示し、出力と本文は表示しない', async () => {
    await explains('記録のステップの jq のテストです。実行結果からモデル・effort・ツールの呼び出し・拒否を Markdown の表に出力し、AI の発言やツールの出力、コメントの本文は出力しないことを確認します。')
    const { filter, execution } = givenStepSync('モデル・effort・ツールの呼び出し・拒否を含む模擬した実行ログと、記録の jq の式がある', () => ({
      filter: /jq -r --arg effort "\$effort" '([^']*)'/.exec(record.run ?? '')?.[1] ?? '',
      execution: [
        { type: 'system', subtype: 'init', model: 'claude-opus-5-5' },
        { type: 'assistant', message: { content: [
          { type: 'text', text: '考えた文' },
          { type: 'tool_use', name: 'Read', input: { file_path: 'src/a|b.ts' } },
          { type: 'tool_use', name: 'mcp__pecot-workflow__issue_comment', input: { issue_ref: 'o/r/1', message: '本文の中身' } },
        ] } },
        { type: 'user', message: { content: [{ type: 'tool_result', content: 'ファイルの中身' }] } },
        { type: 'assistant', message: { content: [
          { type: 'tool_use', name: 'Bash', input: { command: 'echo ![x](https://example.com/a.png)\n<b>`x`' } },
          { type: 'tool_use', name: 'Other', input: { body: 'コメントの本文', line: 3 } },
        ] } },
        { type: 'result', subtype: 'error_max_turns', num_turns: 4, permission_denials: [
          { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'gh pr merge 1' } },
        ] },
      ],
    }))
    const summary = whenStepSync('実行ログを記録の jq に渡す', () => runJq(['-r', '--arg', 'effort', 'high', filter], JSON.stringify(execution)))
    thenStepSync('要約の表が、モデル・effort・ツールの呼び出し・拒否を出し、AI の発言・ツールの出力・コメントの本文を出さない', () => {
      expect(summary).toContain('| `claude-opus-5-5` | `high` | `4` | `error_max_turns` |')
      expect(summary).toContain('| 1 | `Read` | `src/a\\|b.ts` |')
      expect(summary).toContain('| 2 | `mcp__pecot-workflow__issue_comment` | `o/r/1` |')
      expect(summary).toContain('| 3 | `Bash` | `echo ![x](https://example.com/a.png) <b>x` |')
      expect(summary).toContain('| 4 | `Other` | `body, line` |')
      expect(summary).toContain('| `Bash` | `gh pr merge 1` |')
      for (const hidden of ['考えた文', '本文の中身', 'ファイルの中身', 'コメントの本文']) expect(summary).not.toContain(hidden)
    })
  })

  it('記録の jq は、ツールの呼び出しと拒否が存在しない場合は、None. を表示する', async () => {
    await explains('記録のステップの jq のテストです。ツールの呼び出しと拒否が存在しない場合に、それぞれの表の代わりに `None.` を 2 回出力することを確認します。')
    const { filter, execution } = givenStepSync('ツールの呼び出しと拒否が無い空の実行ログと、記録の jq の式がある', () => ({
      filter: /jq -r --arg effort "\$effort" '([^']*)'/.exec(record.run ?? '')?.[1] ?? '',
      execution: '[]',
    }))
    const summary = whenStepSync('実行ログを記録の jq に渡す', () => runJq(['-r', '--arg', 'effort', 'unknown', filter], execution))
    thenStepSync('要約の表が出力され、None. が 2 回出力される', () => {
      expect(summary).toContain('| `unknown` | `unknown` |  |  |')
      expect(summary.match(/^None\.$/gm)).toHaveLength(2)
    })
  })

  it('setup-node は、npm のキャッシュを復元せず、保存しない', async () => {
    await explains('`actions/setup-node` のテストです。secret を扱う job のため、`package-manager-cache` を `false` にして、キャッシュを復元せず保存しないことを確認します。')
    const action = givenStepSync('雛形に actions/setup-node の step がある', () => 'actions/setup-node')
    const setupNode = whenStepSync('setup-node の step を読む', () => stepUsing(action))
    thenStepSync('package-manager-cache が false になっている', () => {
      expect(setupNode.with?.['package-manager-cache']).toBe(false)
    })
  })

  it('pecot の action のほかは、すべての action を 40 桁の SHA で固定する', async () => {
    await explains('ステップが使う action のテストです。`pecotcraft/pecot/actions/` の action を除くすべての `uses` が、40 桁の SHA で固定されていることを確認します。')
    const jobSteps = givenStepSync('review の job の step がある', () => steps)
    const uses = whenStepSync('pecot の action 以外の step が使う action を集める', () => jobSteps.map(step => step.uses).filter(use => use !== undefined && !use.startsWith('pecotcraft/pecot/actions/')))
    thenStepSync('すべての action が 40 桁の SHA で固定されている', () => {
      expect(uses.length).toBeGreaterThan(0)
      for (const action of uses) expect(action).toMatch(/@[0-9a-f]{40}$/)
    })
  })

  it('後始末の step は、pecot の action の review-finish を、リリースのタグで呼ぶ', async () => {
    await explains('後始末のステップの action のテストです。`pecotcraft/pecot/actions/review-finish` を、`pecot-actions/v<版>` のリリースのタグで指定して呼ぶことを確認します。')
    const finishStep = givenStepSync('雛形に後始末の step がある', () => finish)
    const uses = whenStepSync('後始末の step の action の指定を読む', () => finishStep.uses)
    thenStepSync('review-finish がリリースのタグで指定されている', () => {
      expect(uses).toMatch(/^pecotcraft\/pecot\/actions\/review-finish@pecot-actions\/v\d+\.\d+\.\d+$/)
    })
  })
})

describe('自動レビューの導入の説明', () => {
  const document = existsSync(documentPath) ? readFileSync(documentPath, 'utf8') : ''
  const active = template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')

  it('導入の説明のファイルが、w-onboarding の参照に存在する', async () => {
    await explains('自動レビューの導入の説明のテストです。`skills/w-onboarding/references/review-workflow.md` が存在することを確認します。')
    givenStepSync('説明のファイルのパスが skills/w-onboarding/references/review-workflow.md になっている', () => documentPath)
    const isExisting = whenStepSync('そのファイルの有無を調べる', () => existsSync(documentPath))
    thenStepSync('ファイルが存在する', () => {
      expect(isExisting).toBe(true)
    })
  })

  it('テンプレートの変数と secret の名前が、すべて説明に記載されている', async () => {
    await explains('導入の説明の網羅のテストです。テンプレートが使う変数と secret の 14 個の名前が、すべて説明にバッククォートつきで記載されていることを確認します。')
    const text = givenStepSync('雛形のコメントを除いた記述がある', () => active)
    const names = whenStepSync('雛形が参照する変数と secret の名前を集める', () => new Set(Array.from(text.matchAll(/\b(?:vars|secrets)\.([A-Z][A-Z0-9_]+)/g), match => match[1] ?? '')))
    thenStepSync('名前が 14 個あり、すべて説明にバッククォートつきで記載されている', () => {
      expect([...names].toSorted((a, b) => a.localeCompare(b))).toEqual([
        'CLAUDE_CODE_OAUTH_TOKEN',
        'CONTEXT7_API_KEY',
        'PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID',
        'PECOT_AGENT_ANTHROPIC_ORGANIZATION_ID',
        'PECOT_AGENT_ANTHROPIC_SERVICE_ACCOUNT_ID',
        'PECOT_AGENT_ANTHROPIC_WORKSPACE_ID',
        'PECOT_REVIEW_ALLOWED_BOTS',
        'PECOT_REVIEW_EFFORT',
        'PECOT_REVIEW_MAX_TURNS',
        'PECOT_REVIEW_MODEL',
        'PECOT_REVIEW_PROJECT',
        'PECOT_REVIEW_TIMEOUT_MINUTES',
        'PECOT_REVIEW_TRIGGER_PHRASE',
        'PECOT_REVIEW_WEB_ACCESS',
      ])
      for (const name of names) expect(document).toContain(`\`${name}\``)
    })
  })

  it('利用者が変える 6 つの変数の既定値が、説明の表の同じ行に記載されている', async () => {
    await explains('導入の説明の表のテストです。利用者が変える 6 つの変数について、テンプレートの既定値が、説明の表の変数と同じ行に記載されていることを確認します。')
    const text = givenStepSync('雛形のコメントを除いた記述と説明がある', () => ({ template: active, document }))
    const { defaults, rows } = whenStepSync('雛形の既定値と説明の表の行を読む', () => ({
      defaults: new Map(Array.from(text.template.matchAll(/vars\.(PECOT_REVIEW_[A-Z_]+) \|\| '([^']*)'/g), match => [match[1] ?? '', match[2] ?? ''])),
      rows: text.document.split('\n').filter(line => line.startsWith('|')),
    }))
    thenStepSync('6 つの変数の既定値が、説明の表の同じ行に記載されている', () => {
      expect(new Set(defaults.keys())).toEqual(new Set([
        'PECOT_REVIEW_ALLOWED_BOTS',
        'PECOT_REVIEW_EFFORT',
        'PECOT_REVIEW_MAX_TURNS',
        'PECOT_REVIEW_MODEL',
        'PECOT_REVIEW_TIMEOUT_MINUTES',
        'PECOT_REVIEW_TRIGGER_PHRASE',
      ]))
      for (const [name, value] of defaults) {
        const row = rows.find(line => line.startsWith(`| \`${name}\` |`))
        expect(row, `${name} の行が説明の表に無い`).toBeDefined()
        expect(row).toContain(`\`${value}\``)
      }
    })
  })

  it('変数 PECOT_REVIEW_PROJECT が、説明の「設定値」の表に記載されている', async () => {
    await explains('導入の説明の表のテストです。変数 `PECOT_REVIEW_PROJECT` の行が、「設定値」の節の表に含まれることを確認します。')
    const text = givenStepSync('導入の説明がある', () => document)
    const rows = whenStepSync('「設定値」の節の表の行を読む', () => markdownSection(text, '### 設定値').split('\n'))
    thenStepSync('PECOT_REVIEW_PROJECT の行が含まれる', () => {
      expect(rows.some(line => line.startsWith('| `PECOT_REVIEW_PROJECT` |'))).toBe(true)
    })
  })

  it('利用者が追加する行の印の名前が、説明に記載されている', async () => {
    await explains('導入の説明のテストです。`pecot-review:allowed-tools` と `pecot-review:prepare` の印の名前が、説明に記載されていることを確認します。')
    const areas = givenStepSync('利用者が追加する行の範囲の名前がある', () => ['allowed-tools', 'prepare'])
    const text = whenStepSync('導入の説明の本文を読む', () => document)
    thenStepSync('どの範囲の印の名前も説明に記載されている', () => {
      for (const area of areas) expect(text).toContain(`pecot-review:${area}`)
    })
  })
})
