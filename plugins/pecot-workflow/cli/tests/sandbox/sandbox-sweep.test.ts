/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはテストの一時ディレクトリ配下のみ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- フィクスチャを組み替える作業用のクラスを渡す */
// sandbox-sweep.sh を、gh のテストダブルで動かして結果を確かめる。
// gh のテストダブルは呼び出しの引数を記録し、読む呼び出しにはエンドポイントごとのフィクスチャを返す。書き込みの有無と順は、その記録で見る。
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { readFakeCalls } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { fixtureName, makeSandbox, pluginScript, runScript, splitLines, type Result, type Sandbox } from './_helpers/run.js'

const SANDBOX = 'pecotcraft/pecot-sandbox'
const REFS = `repos/${SANDBOX}/git/matching-refs/heads/`
const ISSUES = `repos/${SANDBOX}/issues?state=open&per_page=100`
const ALL_ISSUES = `repos/${SANDBOX}/issues?state=all&per_page=100`
const RELEASES = `repos/${SANDBOX}/releases?per_page=100`
const script = pluginScript('scripts/sandbox/sandbox-sweep.sh')

// FAKE_GH_FAIL の部分文字列を含む呼び出しは失敗する。読む呼び出し（-X の無い api）は、エンドポイントの記号を _ に替えた名前のフィクスチャを返す
const FAKE_GH = [
  'if [ -n "${FAKE_GH_FAIL:-}" ] && [[ "$*" == *"$FAKE_GH_FAIL"* ]]; then',
  '    echo "HTTP 422: Reference does not exist" >&2',
  '    exit 1',
  'fi',
  'if [ "$1" = "project" ] && [ "$2" = "list" ]; then',
  '    if [ -f "$FAKE_GH_DIR/project_list" ]; then cat "$FAKE_GH_DIR/project_list"; else echo \'{"projects":[]}\'; fi',
  '    exit 0',
  'fi',
  '[ "$1" = "api" ] || exit 0',
  'shift',
  'endpoint=""; method=""',
  'while [ "$#" -gt 0 ]; do',
  '    case "$1" in',
  '        -X) method="$2"; shift 2 ;;',
  '        -f|-F|-H) shift 2 ;;',
  '        -*) shift ;;',
  '        *) [ -z "$endpoint" ] && endpoint="$1"; shift ;;',
  '    esac',
  'done',
  '[ -n "$method" ] && exit 0',
  'f="$FAKE_GH_DIR/${endpoint//[^A-Za-z0-9]/_}"',
  '[ -f "$f" ] || { echo "HTTP 404: Not Found ($endpoint)" >&2; exit 1; }',
  'cat "$f"',
].join('\n')

interface Issue { number: number, title: string, state: string, pull_request?: { url: string } }

function reference(name: string): object {
  return { ref: `refs/heads/${name}`, object: { sha: '0'.repeat(40) } }
}

// state は 1 件ずつ取る API が返す今の状態。一覧の API は、閉じた直後でも開いたまま返すことがある
function issue(number: number, title: string, options: { pr?: boolean, state?: string } = {}): Issue {
  const { pr = false, state = 'open' } = options
  return { number, title, state, ...(pr && { pull_request: { url: `https://api.github.com/repos/${SANDBOX}/pulls/${String(number)}` } }) }
}

function card(itemId: string, number: number, title: string, isArchived = false): object {
  return {
    id: itemId,
    isArchived,
    content: { __typename: 'Issue', number, title, repository: { nameWithOwner: SANDBOX } },
  }
}

function listed(item: Readonly<Issue>): object {
  return { number: item.number, title: item.title, ...(item.pull_request && { pull_request: item.pull_request }) }
}

function isRead(call: string): boolean {
  return call.startsWith('project list ') || (call.startsWith('api ') && !` ${call} `.includes(' -X '))
}

class Environment {
  fail = ''

  constructor(readonly sandbox: Sandbox) {
    // 何も無い状態を既定にする
    this.refs()
    this.issues()
    this.cards()
    this.releases()
  }

  // --paginate の出力は、ページごとの JSON を続けて並べた形になる
  private put(endpoint: string, pages: readonly unknown[]): void {
    writeFileSync(path.join(this.sandbox.fake, fixtureName(endpoint)), pages.map(page => JSON.stringify(page)).join('\n'))
  }

  refs(...names: string[]): void {
    this.put(REFS, [names.map(name => reference(name))])
  }

  issues(...pages: Issue[][]): void {
    this.put(ISSUES, pages.length === 0 ? [[]] : pages.map(page => page.map(item => listed(item))))
    this.put(ALL_ISSUES, pages.length === 0 ? [[]] : pages.map(page => page.map(item => listed(item))))
    for (const item of pages.flat()) this.put(`repos/${SANDBOX}/issues/${String(item.number)}`, [{ state: item.state }])
  }

  // 閉じたものを含む一覧。開いた一覧には出ない、閉じた Issue を足す
  allIssues(...items: Issue[]): void {
    this.put(ALL_ISSUES, [items.map(item => listed(item))])
  }

  boards(...boards: { number: number, title: string }[]): void {
    writeFileSync(path.join(this.sandbox.fake, 'project_list'), JSON.stringify({ projects: boards.map(board => ({ ...board, closed: false })), totalCount: boards.length }))
  }

  cards(...pages: object[][]): void {
    const withDefault = pages.length === 0 ? [[]] : pages
    this.put('graphql', withDefault.map(nodes => ({ data: { organization: { projectV2: { items: { nodes } } } } })))
  }

  // main の commit の一覧（100 件ずつのページ）・2 つの commit のワークフローの一覧・ファイルの中身。テストダブルは --jq を読まないので、中身は --jq の結果の文字列で置く
  mainHistory(pages: readonly (readonly { sha: string, message: string }[])[], workflows: Readonly<Record<string, Readonly<Record<string, string>>>>, contents: Readonly<Record<string, string>>): void {
    for (const [index, commits] of pages.entries()) this.put(`repos/${SANDBOX}/commits?sha=main&per_page=100&page=${String(index + 1)}`, [commits.map(commit => ({ sha: commit.sha, commit: { message: commit.message } }))])
    for (const [reference_, files] of Object.entries(workflows)) this.put(`repos/${SANDBOX}/contents/.github/workflows?ref=${reference_}`, [Object.entries(files).map(([name, sha]) => ({ type: 'file', path: `.github/workflows/${name}`, sha }))])
    for (const [endpoint, value] of Object.entries(contents)) writeFileSync(path.join(this.sandbox.fake, fixtureName(`repos/${SANDBOX}/contents/${endpoint}`)), value)
  }

  // main の commit の一覧を、API と同じに 100 件ずつのページで置く。最後のページの次は空のページになる
  mainCommits(commits: readonly { sha: string, message: string }[]): void {
    const pageCount = Math.ceil(commits.length / 100) + 1
    for (let page = 1; page <= pageCount; page++) {
      const slice = commits.slice((page - 1) * 100, page * 100)
      this.put(`repos/${SANDBOX}/commits?sha=main&per_page=100&page=${String(page)}`, [slice.map(commit => ({ sha: commit.sha, commit: { message: commit.message } }))])
    }
  }

  releases(...tags: string[]): void {
    this.put(RELEASES, [tags.map(tag => ({ tag_name: tag, name: tag }))])
  }

  run(...argumentList: string[]): Result {
    rmSync(path.join(this.sandbox.bin, 'gh.calls'), { force: true })
    return runScript(this.sandbox, script, argumentList, { FAKE_GH_FAIL: this.fail })
  }

  calls(): string[] {
    return readFakeCalls(this.sandbox.bin, 'gh').map(call => call.join(' '))
  }

  writes(): string[] {
    return this.calls().filter(call => !isRead(call))
  }
}

// Scenario が main に作る commit を、新しい順に count 件
function scenarioCommits(count: number): { sha: string, message: string }[] {
  return Array.from({ length: count }, (_, index) => ({ sha: `s${String(count - index)}`, message: 'cuj: .github/workflows/pecot-review.yml を置く' }))
}

// 456 の PR・ブランチ・Issue・カード・リリースと、形に合わないもの、457 のもの
function fullScene(environment: Environment): void {
  environment.refs('cuj/456-ab12', 'cuj/456-ab12/7', 'cuj/457-cd34', 'cuj/4560-ab12', 'cuj/notes')
  environment.issues([
    issue(11, '[Task] [cuj 456-ab12] 1 行直す'),
    issue(12, '[cuj 456-ab12] 1 行直す', { pr: true }),
    issue(13, '[Task] [cuj 457-cd34] 別の確かめ'),
    issue(14, 'ci.yml を直す', { pr: true }),
    issue(15, '[Task] [cuj 4560-ab12] 番号が長い'),
  ])
  environment.cards([
    card('PVTI_11', 11, '[Task] [cuj 456-ab12] 1 行直す'),
    card('PVTI_14', 14, 'ci.yml を直す'),
  ])
  environment.releases('cuj/456-ab12-tgz', 'v1.0.0')
}

describe('sandbox-sweep.sh', { timeout: 30_000 }, () => {
  let environment: Environment

  describe('契約の 6 つの場合', () => {
    it('形式に合う PR・ブランチ・Issue を、PR・ブランチ・Issue の順に片付ける', async () => {
      await explains('`sandbox-sweep.sh` がテスト環境リポジトリを片付ける動作のテストです。`cuj 456-ab12` の形式に合う PR・ブランチ・Issue が、PR・ブランチ・Issue の順に閉じられるか削除されることを確認します。')
      givenStepSync('gh のテストダブルに、形式に合う PR・ブランチ・Issue を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('cuj/456-ab12')
        environment.issues([issue(11, '[Task] [cuj 456-ab12] 直す'), issue(12, '[cuj 456-ab12] 直す', { pr: true })])
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('形式に合う PR・ブランチ・Issue を、PR・ブランチ・Issue の順に片付ける', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual([
          'PR #12 [cuj 456-ab12] 直す',
          'ブランチ cuj/456-ab12',
          'Issue #11 [Task] [cuj 456-ab12] 直す',
        ])
        expect(environment.writes()).toStrictEqual([
          `pr close 12 -R ${SANDBOX}`,
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/cuj/456-ab12`,
          `issue close 11 -R ${SANDBOX}`,
        ])
      })
    })

    it('形式に合わない名前の PR・ブランチ・Issue は、変更せずに残す', async () => {
      await explains('形式に合わない名前の扱いのテストです。`cuj/notes` や `[cuj 456]` などの名前は変更せず、形式に合う `cuj/456-ab12` と Issue #16 だけを片付けることを確認します。')
      givenStepSync('gh のテストダブルに、形式に合う名前と合わない名前を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('main', 'cuj/notes', 'fix/ci', 'cuj/456-ab12', 'cuj/456-ab12x', 'cuj/456-AB12')
        environment.issues([
          issue(14, 'ci.yml を直す', { pr: true }),
          issue(15, '[cuj 456] 乱数が無い'),
          issue(16, '[Task] [cuj 456-ab12] 直す'),
        ])
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('変更せずに残す', () => {
        expect(result.status).toBe(0)
        expect(environment.writes()).toStrictEqual([
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/cuj/456-ab12`,
          `issue close 16 -R ${SANDBOX}`,
        ])
      })
    })

    it('--issue で番号を指定すると、その番号のものだけを片付ける', async () => {
      await explains('`--issue 456` を指定した場合のテストです。番号 456 の PR・ブランチ・Issue だけが書き換えられ、457 と 4560 のものは書き換えられないことを確認します。')
      givenStepSync('gh のテストダブルに、456・457・4560 のものを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('その番号のものだけを片付ける', () => {
        expect(result.status).toBe(0)
        const joined = environment.writes().join('\n')
        expect(joined).not.toContain('457')
        expect(joined).not.toContain('4560')
        expect(` ${joined} `).not.toContain(' 13 ')
        expect(` ${joined} `).not.toContain(' 15 ')
      })
    })

    it('--dry-run を指定すると、書き換えずに一覧だけを表示する', async () => {
      await explains('`--dry-run` を指定した場合のテストです。片付ける対象の一覧と「6 件を書き換えていない」の行を表示し、書き込みの呼び出しが 1 件も存在しないことを確認します。')
      givenStepSync('gh のテストダブルに、456・457・4560 のものを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
      })
      const result = whenStepSync('--dry-run を指定して sandbox-sweep.sh を動かす', () => environment.run('--dry-run', '--issue', '456'))
      thenStepSync('書き換えずに一覧だけを表示する', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual([
          'PR #12 [cuj 456-ab12] 1 行直す',
          'ブランチ cuj/456-ab12',
          'ブランチ cuj/456-ab12/7',
          'Issue #11 [Task] [cuj 456-ab12] 1 行直す',
          'カード #11 [Task] [cuj 456-ab12] 1 行直す',
          'リリース cuj/456-ab12-tgz',
          '--dry-run のため、6 件を書き換えていない',
        ])
        expect(environment.calls().length).toBeGreaterThan(0)
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('片付ける対象が存在しない場合は、0 件と表示して何も書き換えない', async () => {
      await explains('片付ける対象が存在しない場合のテストです。「片付けるものは 0 件」と表示して正常終了し、書き込みの呼び出しが存在しないことを確認します。')
      givenStepSync('gh のテストダブルに、片付ける対象の無いブランチを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('main')
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('0 件と表示して何も書き換えない', () => {
        expect([result.status, result.stdout, result.stderr]).toStrictEqual([0, '片付けるものは 0 件\n', ''])
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('ブランチを 1 つ削除できなくても、残りの対象を続けて片付け、終了コード 1 で終了する', async () => {
      await explains('ブランチの削除に失敗した場合のテストです。失敗したブランチの分を標準エラーに表示して終了コード 1 になり、PR・Issue・カード・リリースの残りの書き込みは続けて行われることを確認します。')
      givenStepSync('gh のテストダブルに、456 のものを置き、1 つのブランチの削除を失敗させる', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
        environment.fail = 'git/refs/heads/cuj/456-ab12/7'
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('残りの対象を続けて片付け、終了コード 1 で終了する', () => {
        expect(result.status).toBe(1)
        expect(splitLines(result.stderr)).toStrictEqual(['error: ブランチ cuj/456-ab12/7 を消せない: HTTP 422: Reference does not exist'])
        expect(splitLines(result.stdout)).not.toContain('ブランチ cuj/456-ab12/7')
        expect(environment.writes()).toStrictEqual([
          `pr close 12 -R ${SANDBOX}`,
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/cuj/456-ab12`,
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/cuj/456-ab12/7`,
          `issue close 11 -R ${SANDBOX}`,
          'project item-archive 3 --owner pecotcraft --id PVTI_11',
          `release delete cuj/456-ab12-tgz --cleanup-tag --yes -R ${SANDBOX}`,
        ])
      })
    })
  })

  describe('足した 5 つの場合', () => {
    it('--issue に対応するリリースを、タグごと削除する', async () => {
      await explains('リリースの削除のテストです。`--issue 456` の場合に、`cuj/456-ab12-tgz` のリリースだけが `--cleanup-tag` つきで削除され、`v1.0.0` や 457 のリリースは削除されないことを確認します。')
      givenStepSync('gh のテストダブルに、リリースを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.releases('cuj/456-ab12-tgz', 'cuj/457-cd34-tgz', 'v1.0.0', 'cuj/456-ab12')
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('--issue に対応するリリースを、タグごと削除する', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['リリース cuj/456-ab12-tgz'])
        expect(environment.writes()).toStrictEqual([`release delete cuj/456-ab12-tgz --cleanup-tag --yes -R ${SANDBOX}`])
      })
    })

    it('題の途中にある cuj のタグを検出し、閉じた Issue のカードもアーカイブする', async () => {
      await explains('題の途中に `[cuj 456-ab12]` がある Issue とボードのカードのテストです。Issue を閉じ、その Issue と閉じた Issue のカードをアーカイブし、アーカイブ済みのカードには何もしないことを確認します。')
      givenStepSync('gh のテストダブルに、Issue とボードのカードを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.issues([issue(21, '[Task] [cuj 456-ab12] 題の途中にある')])
        environment.cards(
          [card('PVTI_20', 20, '[Task] [cuj 456-ab12] 閉じた Issue のカード')],
          [
            card('PVTI_21', 21, '[Task] [cuj 456-ab12] 題の途中にある'),
            card('PVTI_22', 22, '[Task] [cuj 456-ab12] アーカイブ済み', true),
          ],
        )
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('題の途中にある cuj のタグを検出し、閉じた Issue のカードもアーカイブする', () => {
        expect(result.status).toBe(0)
        expect(environment.writes()).toStrictEqual([
          `issue close 21 -R ${SANDBOX}`,
          'project item-archive 3 --owner pecotcraft --id PVTI_20',
          'project item-archive 3 --owner pecotcraft --id PVTI_21',
        ])
      })
    })

    it('セッションの番号が付いたブランチ（cuj/456-ab12/7）を対象にし、別の Issue 番号（4560）のブランチと区別する', async () => {
      await explains('ブランチ名の判定のテストです。`--issue 456` では `cuj/456-ab12/7` だけを削除し、引数を省略すると `cuj/4560-ab12` などの番号の長いブランチも合わせて 3 件を削除することを確認します。')
      givenStepSync('gh のテストダブルに、ブランチを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('cuj/456-ab12/7', 'cuj/4560-ab12', 'cuj/4560-ab12/9')
      })
      // 引数なしなら、番号の長いものも形に合う。run のたびに記録が消えるので、1 回目の結果はその場で控える
      const { first, firstWrites, second, secondWrites } = whenStepSync('--issue 456 を指定した場合と、引数なしの場合で sandbox-sweep.sh を動かす', () => {
        const firstResult = environment.run('--issue', '456')
        const writesOfFirst = environment.writes()
        const secondResult = environment.run()
        return { first: firstResult, firstWrites: writesOfFirst, second: secondResult, secondWrites: environment.writes() }
      })
      thenStepSync('--issue 456 では 456 のブランチだけを、引数なしでは番号の長いブランチも合わせて削除する', () => {
        expect(first.status).toBe(0)
        expect(firstWrites).toStrictEqual([`api -X DELETE repos/${SANDBOX}/git/refs/heads/cuj/456-ab12/7`])
        expect(second.status).toBe(0)
        expect(secondWrites).toHaveLength(3)
      })
    })

    it('題に接頭辞のある Issue の番号で終わるブランチを、Issue が閉じていても削除する', async () => {
      await explains('スキルが作る接頭辞の無いブランチの片付けのテストです。題に `cuj 456-ab12` のある Issue の番号で終わるブランチを、Issue が閉じていても削除し、題に接頭辞の無い Issue の番号のブランチは残すことを確認します。')
      givenStepSync('gh のテストダブルに、閉じた CUJ の Issue 21 と、接頭辞の無い Issue 22 のブランチを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('main', 'feat/fix-typo/21', 'claude/thread-x/21', 'feat/other/22', 'feat/fix-typo/210')
        environment.allIssues(issue(21, '[Task] [cuj 456-ab12] 誤字を直す', { state: 'closed' }), issue(22, '別の作業'))
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('Issue 21 の番号で終わる 2 つのブランチだけを削除する', () => {
        expect(result.status).toBe(0)
        expect(environment.writes()).toStrictEqual([
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/feat/fix-typo/21`,
          `api -X DELETE repos/${SANDBOX}/git/refs/heads/claude/thread-x/21`,
        ])
      })
    })

    it('題に接頭辞のある組織のボードを閉じ、ほかのボードは残す', async () => {
      await explains('使い捨てのボードの片付けのテストです。題に `cuj 456-ab12` のある開いた組織のボードを閉じ、テスト環境のボードや別の Issue の番号のボードは残すことを確認します。')
      givenStepSync('gh のテストダブルに、456・457 の使い捨てのボードとテスト環境のボードを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.boards({ number: 3, title: 'pecot sandbox' }, { number: 41, title: '[cuj 456-ab12] 作ったボード' }, { number: 42, title: '[cuj 457-cd34] 別の確かめ' })
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('41 番のボードだけを閉じる', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['ボード #41 [cuj 456-ab12] 作ったボード'])
        expect(environment.writes()).toStrictEqual(['project close 41 --owner pecotcraft'])
      })
    })

    it('すべての gh の呼び出しが、テスト環境のリポジトリとボードだけを指す', async () => {
      await explains('gh の呼び出しの宛先のテストです。すべての呼び出しがテスト環境リポジトリかボード（番号 3）だけを指し、一覧の取得に `--paginate` が付くことを確認します。')
      givenStepSync('gh のテストダブルに、456・457・4560 のものを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('すべての gh の呼び出しが、テスト環境のリポジトリとボードだけを指す', () => {
        expect(result.status).toBe(0)
        const calls = environment.calls()
        // 1 件ずつ今の状態を読む呼び出し（issues/<番号>）は一覧ではないので、ページ送りが要らない
        // 組織のボードの一覧は --limit で読む
        const reads = calls.filter(call => isRead(call) && !/\/issues\/\d+$/u.test(call) && !call.startsWith('project list '))
        expect(reads.length).toBeGreaterThan(0)
        expect(reads.every(call => call.includes('--paginate'))).toBe(true)
        // 使い捨てのボードは組織の単位で読み、閉じる
        const boardCalls = calls.filter(call => call.startsWith('project list ') || call.startsWith('project close '))
        const projectCalls = calls.filter(call => !boardCalls.includes(call) && (call.startsWith('project ') || call.startsWith('api graphql ')))
        const repositoryCalls = calls.filter(call => !projectCalls.includes(call) && !boardCalls.includes(call))
        expect(boardCalls.every(call => call.includes('--owner pecotcraft'))).toBe(true)
        expect(projectCalls.every(call => call.includes('pecotcraft') && /(?:^| )3(?: |$)|number=3/u.test(call))).toBe(true)
        expect(repositoryCalls.every(call => call.includes(`-R ${SANDBOX}`) || call.includes(`repos/${SANDBOX}/`))).toBe(true)
        expect(calls.every(call => !call.includes('--delete-branch'))).toBe(true)
      })
    })

    it('PR を閉じてからブランチを削除する', async () => {
      await explains('書き込みの順序のテストです。書き込みの呼び出しが PR・ブランチ・Issue・ボード・リリースの順に並び、先頭が PR を閉じる呼び出しであることを確認します。')
      givenStepSync('gh のテストダブルに、456・457・4560 のものを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('PR を閉じてからブランチを削除する', () => {
        expect(result.status).toBe(0)
        const kinds = environment.writes().map(call => (call.startsWith('api') ? 'branch' : (call.split(' ', 1)[0] ?? '')))
        const order = ['pr', 'branch', 'issue', 'project', 'release']
        expect(kinds).toStrictEqual(kinds.toSorted((a, b) => order.indexOf(a) - order.indexOf(b)))
        expect(kinds[0]).toBe('pr')
      })
    })
  })

  describe('引数と読めない場合', () => {
    it('一覧が開いたままと返しても、閉じた直後の Issue と PR は対象から除く', async () => {
      await explains('一覧の API が、閉じた直後の Issue を開いたままと返す場合のテストです。個別に取得した状態が `closed` の Issue と PR は対象から除き、開いている Issue #13 だけを閉じることを確認します。')
      givenStepSync('gh のテストダブルに、閉じた直後の Issue と PR、開いている Issue を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.issues([
          issue(11, '[Task] [cuj 456-ab12] 閉じた直後', { state: 'closed' }),
          issue(12, '[cuj 456-ab12] 閉じた直後', { pr: true, state: 'closed' }),
          issue(13, '[Task] [cuj 456-ab12] 開いている'),
        ])
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('閉じた直後の Issue と PR は対象から除く', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['Issue #13 [Task] [cuj 456-ab12] 開いている'])
        expect(environment.writes()).toStrictEqual([`issue close 13 -R ${SANDBOX}`])
      })
    })

    it('閉じた直後のものしか存在しない場合は、0 件になる', async () => {
      await explains('閉じた直後の Issue だけが残っている場合のテストです。「片付けるものは 0 件」と表示し、書き込みの呼び出しが存在しないことを確認します。')
      givenStepSync('gh のテストダブルに、閉じた直後の Issue を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.issues([issue(11, '[Task] [cuj 456-ab12] 閉じた直後', { state: 'closed' })])
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('0 件になる', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['片付けるものは 0 件'])
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('片付けた後のテスト環境リポジトリで再び実行しても、0 件になる', async () => {
      await explains('片付けた後にもう一度実行する場合のテストです。アーカイブ済みのカードと `cuj/notes` だけが残る状態で、「片付けるものは 0 件」と表示して正常終了することを確認します。')
      givenStepSync('gh のテストダブルに、アーカイブ済みのカードと cuj/notes を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.refs('cuj/notes')
        environment.cards([card('PVTI_11', 11, '[Task] [cuj 456-ab12] 1 行直す', true)])
      })
      const result = whenStepSync('--issue 456 を指定して sandbox-sweep.sh を動かす', () => environment.run('--issue', '456'))
      thenStepSync('0 件になる', () => {
        expect([result.status, result.stdout]).toStrictEqual([0, '片付けるものは 0 件\n'])
      })
    })

    it.for([
      ['--issue'],
      ['--issue', '45a'],
      ['--issue', 'cuj/456'],
      ['--repo', 'pecotcraft/pecot'],
      ['-R', 'pecotcraft/pecot'],
      ['extra'],
    ].map(argumentList => ({ argumentList })))('許可しない引数 $argumentList を渡すと、gh を呼ばずに終了コード 2 で終了する', async ({ argumentList }) => {
      await explains(`許可しない引数のテストです。\`${argumentList.join(' ')}\` を渡すと、\`error: \` で始まるメッセージを標準エラーに表示し、gh を呼ばずに終了コード 2 で終了することを確認します。`)
      const given = givenStepSync('許可しない引数がある', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        return argumentList
      })
      const result = whenStepSync('許可しない引数を指定して sandbox-sweep.sh を動かす', () => environment.run(...given))
      thenStepSync('gh を呼ばずに終了コード 2 で終了する', () => {
        expect(result.status).toBe(2)
        expect(result.stderr.startsWith('error: ')).toBe(true)
        expect(environment.calls()).toStrictEqual([])
      })
    })

    it('読み取りの呼び出しが失敗すると、書き換える前に終了コード 2 で止まる', async () => {
      await explains('リリースの一覧の取得に失敗した場合のテストです。「リリースの一覧を読めない」と標準エラーに表示して終了コード 2 になり、書き込みの呼び出しが存在しないことを確認します。')
      givenStepSync('gh のテストダブルに、456 のものを置き、リリースの一覧の取得を失敗させる', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        fullScene(environment)
        environment.fail = 'releases?per_page=100'
      })
      const result = whenStepSync('sandbox-sweep.sh を動かす', () => environment.run())
      thenStepSync('書き換える前に終了コード 2 で止まる', () => {
        expect(result.status).toBe(2)
        expect(splitLines(result.stderr)[0]?.startsWith('error: リリースの一覧を読めない: ')).toBe(true)
        expect(environment.writes()).toStrictEqual([])
      })
    })
  })

  describe('main のワークフローのファイルを戻す場合', () => {
    it('--restore-main を指定すると、Scenario が作っていない最新の commit の後に変わったワークフローのファイルを、その commit の中身に戻す', async () => {
      await explains('`--restore-main` の動作のテストです。取り消された run が main に置いたままのファイルが存在する場合に、元にあったファイルは元の中身に戻し、元に無かったファイルは削除することを確認します。')
      givenStepSync('gh のテストダブルに、Scenario の commit で変わった 2 つのワークフローのファイルと README を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainHistory(
          [[{ sha: 'c4', message: '[cuj 1422-a1b2] 前提の Issue を閉じる (#12)' }, { sha: 'c3', message: 'cuj: .github/workflows/pecot-review.yml を置く' }, { sha: 'c2', message: 'sandbox-ops.yml を置く' }]],
          {
            c2: { 'pecot-review.yml': 'blob-original', 'sandbox-ops.yml': 'blob-ops' },
            main: { 'pecot-review.yml': 'sha-review', 'extra.yml': 'sha-extra', 'sandbox-ops.yml': 'blob-ops' },
          },
          {
            '.github/workflows/pecot-review.yml?ref=main': 'sha-review',
            '.github/workflows/pecot-review.yml?ref=c2': 'b3JpZ2luYWw=',
            '.github/workflows/extra.yml?ref=main': 'sha-extra',
          },
        )
      })
      const result = whenStepSync('--restore-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main'))
      thenStepSync('元にあったファイルを元の中身で書き、元に無かったファイルを削除する', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual([
          'main の .github/workflows/extra.yml を消す',
          'main の .github/workflows/pecot-review.yml を戻す',
        ])
        const review = '.github/workflows/pecot-review.yml'
        const extra = '.github/workflows/extra.yml'
        expect(environment.writes()).toStrictEqual([
          ['api -X DELETE', `repos/${SANDBOX}/contents/${extra}`, `-f message=cuj: ${extra} を消す`, '-f branch=main -f sha=sha-extra'].join(' '),
          ['api -X PUT', `repos/${SANDBOX}/contents/${review}`, `-f message=cuj: ${review} を元に戻す`, '-f content=b3JpZ2luYWw= -f branch=main -f sha=sha-review'].join(' '),
        ])
      })
    })

    it('Scenario が作っていない commit が 100 件より前にあっても、その commit の中身に戻す', async () => {
      await explains('main の commit が増えた場合の `--restore-main` の動作のテストです。Scenario の commit が 100 件を超えた場合に、commit の一覧の次のページを読むことを確認します。Scenario が作っていない最新の commit の中身に、ワークフローのファイルを戻します。')
      givenStepSync('gh のテストダブルに、Scenario の commit を 100 件と、その前の Scenario が作っていない commit を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainHistory(
          [
            Array.from({ length: 100 }, (_, index) => ({ sha: `s${String(index)}`, message: 'cuj: pecot-review.yml を戻す' })),
            [{ sha: 's100', message: 'cuj: .github/workflows/pecot-review.yml を置く' }, { sha: 'c2', message: 'sandbox-ops.yml を置く' }, { sha: 'c1', message: '初期状態を置く' }],
          ],
          { c2: { 'pecot-review.yml': 'blob-original' }, main: { 'pecot-review.yml': 'sha-review' } },
          { '.github/workflows/pecot-review.yml?ref=main': 'sha-review', '.github/workflows/pecot-review.yml?ref=c2': 'b3JpZ2luYWw=' },
        )
      })
      const result = whenStepSync('--restore-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main'))
      thenStepSync('2 ページ目の commit の中身に、ワークフローのファイルを戻す', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['main の .github/workflows/pecot-review.yml を戻す'])
        expect(environment.calls()).toContain(`api repos/${SANDBOX}/contents/.github/workflows?ref=c2`)
      })
    })

    it('main の commit がすべて Scenario の commit なら、書き換えずに 2 で終わる', async () => {
      await explains('戻す先の commit が無い場合の `--restore-main` の動作のテストです。main の commit がすべて Scenario の commit の場合に、何も書き換えずに終了コード 2 で終わることを確認します。')
      givenStepSync('gh のテストダブルに、Scenario の commit だけの 1 ページと、空の 2 ページ目を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainHistory([[{ sha: 's1', message: 'cuj: pecot-review.yml を戻す' }], []], {}, {})
      })
      const result = whenStepSync('--restore-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main'))
      thenStepSync('Scenario が作っていない commit がないと表示し、何も書き換えない', () => {
        expect(result.status).toBe(2)
        expect(result.stderr).toContain('main に、Scenario が作っていない commit がない')
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('戻す先の commit にワークフローのディレクトリが無ければ、main のワークフローのファイルを消す', async () => {
      await explains('戻す先の commit に `.github/workflows` が無い場合の `--restore-main` の動作のテストです。ディレクトリの一覧が HTTP 404 で返る場合に、main のワークフローのファイルを元に無かったファイルとして削除することを確認します。')
      givenStepSync('gh のテストダブルに、main のワークフローの一覧だけを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainHistory(
          [[{ sha: 'c3', message: 'cuj: .github/workflows/extra.yml を置く' }, { sha: 'c2', message: '初期状態を置く' }]],
          { main: { 'extra.yml': 'sha-extra' } },
          { '.github/workflows/extra.yml?ref=main': 'sha-extra' },
        )
      })
      const result = whenStepSync('--restore-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main'))
      thenStepSync('main のワークフローのファイルを削除する', () => {
        const extra = '.github/workflows/extra.yml'
        expect(result.status).toBe(0)
        expect(environment.writes()).toStrictEqual([
          ['api -X DELETE', `repos/${SANDBOX}/contents/${extra}`, `-f message=cuj: ${extra} を消す`, '-f branch=main -f sha=sha-extra'].join(' '),
        ])
      })
    })

    it('ワークフローの一覧を読めなければ、書き換えずに 2 で終わる', async () => {
      await explains('ワークフローの一覧の読み取りが失敗した場合の `--restore-main` の動作のテストです。一覧の呼び出しが HTTP 404 以外で失敗した場合に、何も書き換えずに終了コード 2 で終わることを確認します。')
      givenStepSync('gh のテストダブルに、ワークフローの一覧の読み取りの失敗を設定する', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainHistory(
          [[{ sha: 'c3', message: 'cuj: .github/workflows/extra.yml を置く' }, { sha: 'c2', message: '初期状態を置く' }]],
          { c2: {}, main: { 'extra.yml': 'sha-extra' } },
          { '.github/workflows/extra.yml?ref=main': 'sha-extra' },
        )
        environment.fail = 'contents/.github/workflows?ref='
      })
      const result = whenStepSync('--restore-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main'))
      thenStepSync('一覧を読めないと表示し、何も書き換えない', () => {
        expect(result.status).toBe(2)
        expect(result.stderr).toContain('c2 のワークフローの一覧を読めない')
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('--reset-main を指定すると、main を Scenario が作っていない最新の commit へ強制的に戻す', async () => {
      await explains('`--reset-main` の動作のテストです。Scenario の commit が main で 112 件続く場合です。main のブランチを 113 件目の commit へ強制的に戻し、ファイルごとの commit は作らないことを確認します。')
      givenStepSync('gh のテストダブルに、112 件の Scenario の commit と、その前の commit を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainCommits([...scenarioCommits(112), { sha: 'base', message: 'sandbox-ops.yml を置く' }])
      })
      const result = whenStepSync('--reset-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--reset-main'))
      thenStepSync('main のブランチを、113 件目の commit へ force で書き換える', () => {
        expect(result.stderr).toBe('')
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['main を base に戻す'])
        expect(environment.writes()).toStrictEqual([`api -X PATCH repos/${SANDBOX}/git/refs/heads/main -f sha=base -F force=true`])
      })
    })

    it('--reset-main と --dry-run を指定すると、戻す commit を表示するだけで main を書き換えない', async () => {
      await explains('`--reset-main` と `--dry-run` を同時に指定する場合のテストです。main を戻す commit を表示し、main のブランチを書き換えないことを確認します。')
      givenStepSync('gh のテストダブルに、112 件の Scenario の commit と、その前の commit を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainCommits([...scenarioCommits(112), { sha: 'base', message: 'sandbox-ops.yml を置く' }])
      })
      const result = whenStepSync('--reset-main と --dry-run を指定して sandbox-sweep.sh を動かす', () => environment.run('--reset-main', '--dry-run'))
      thenStepSync('戻す commit と件数を表示し、何も書き換えない', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['main を base に戻す', '--dry-run のため、1 件を書き換えていない'])
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('--restore-main と --reset-main を同時に指定すると、書き換えずに終了コード 2 で止まる', async () => {
      await explains('引数の組み合わせのテストです。`--restore-main` と `--reset-main` を同時に指定した場合に、エラーを表示して何も書き換えないことを確認します。')
      givenStepSync('gh のテストダブルに、Scenario の commit と、その前の commit を置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainCommits([...scenarioCommits(3), { sha: 'base', message: 'sandbox-ops.yml を置く' }])
      })
      const result = whenStepSync('--restore-main と --reset-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--restore-main', '--reset-main'))
      thenStepSync('エラーを表示し、何も書き換えない', () => {
        expect(result.status).toBe(2)
        expect(result.stderr).toContain('--restore-main と --reset-main は同時に指定できない')
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('--reset-main を指定しても、main の先頭が Scenario の commit でなければ、何も書き換えない', async () => {
      await explains('`--reset-main` が書き換えない場合のテストです。main の最新の commit が Scenario の commit でない場合に、0 件と表示して何も書き換えないことを確認します。')
      givenStepSync('gh のテストダブルに、Scenario が作っていない commit だけを置く', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
        environment.mainCommits([{ sha: 'base', message: 'sandbox-ops.yml を置く' }])
      })
      const result = whenStepSync('--reset-main を指定して sandbox-sweep.sh を動かす', () => environment.run('--reset-main'))
      thenStepSync('0 件と表示し、何も書き換えない', () => {
        expect(result.status).toBe(0)
        expect(splitLines(result.stdout)).toStrictEqual(['片付けるものは 0 件'])
        expect(environment.writes()).toStrictEqual([])
      })
    })

    it('PECOT_SANDBOX_REPOSITORY を設定すると、そのリポを片付ける', async () => {
      await explains('書き先のリポを環境変数で替える動作のテストです。`PECOT_SANDBOX_REPOSITORY` に CI 専用のリポを設定した場合に、そのリポの一覧を読むことを確認します。')
      givenStepSync('gh のテストダブルに、何も置かない', () => {
        environment = new Environment(makeSandbox(FAKE_GH))
      })
      const result = whenStepSync('PECOT_SANDBOX_REPOSITORY に pecotcraft/pecot-ci-sandbox を設定して sandbox-sweep.sh を動かす', () => runScript(environment.sandbox, script, [], { PECOT_SANDBOX_REPOSITORY: 'pecotcraft/pecot-ci-sandbox' }))
      thenStepSync('pecot-ci-sandbox のブランチの一覧を読もうとする', () => {
        expect(result.status).toBe(2)
        expect(result.stderr).toContain('repos/pecotcraft/pecot-ci-sandbox/git/matching-refs/heads/')
      })
    })
  })
})
