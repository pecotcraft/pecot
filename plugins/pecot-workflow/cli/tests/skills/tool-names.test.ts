// スキル・エージェントの本文に出るツール名が、TOOLS に実在することを確かめる。
// あわせて、`pecot <サブコマンド>` の書き方（R-19）が本文に残らないことを確かめる。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { COMMAND_GROUPS } from '@pecot/workflow-core/commands-shared/names.js'
import { TOOLS } from '../../src/commands/registry.js'
import { compareStrings } from '../parity/baseline.js'
import { pluginRoot, readDocuments, toolInputs } from './_helpers/documents.js'

// 本文に残してよい `pecot <サブコマンド>` の箇所（`<プラグインからの相対パス>:<行>`）。CLI は無いので空
const TERMINAL_COMMANDS: readonly string[] = []

// ツール名に似るが、入力の値や概念を指す語。TOOL_LIKE に合う語だけを置く
const NOT_TOOLS: ReadonlySet<string> = new Set(['release_branch', 'session_id', 'workflow_dispatch'])

// GitHub の公式の MCP のツール・引数・feature の名前と、それに合わせたテンプレートの鍵
const OFFICIAL_MCP_NAMES: ReadonlySet<string> = new Set([
  'issue_read', 'issue_write', 'issue_dependency_read', 'issue_dependency_write', 'issue_dependencies', 'issue_fields', 'issue_number', 'project_fields', 'workflow_id', 'workflow_runs_filter',
])

const GROUP_WORDS = COMMAND_GROUPS.map(group => group.name).join('|')
// 1 語目がグループの語の名前を拾う。pecot-workflow__ の続きは除く。
// eslint-disable-next-line security/detect-non-literal-regexp -- 語は COMMAND_GROUPS から作る
const TOOL_LIKE = new RegExp(String.raw`(?<![\w-])(?:${GROUP_WORDS})_[a-z_]+\b`, 'gu')
// コマンドの名前の全体。グループの語だけの形を除く。
const TOP_WORDS = [...new Set(TOOLS.map(tool => tool.name.replace('_', ' ')))].toSorted(compareStrings).map(name => name.replaceAll(' ', String.raw`\s+`)).join('|')
// deny の hook の起動形を拾う。起動形は pecot・$PECOT・${PECOT}・.../bin/pecot で、クオート付きを含む。
// 後ろに `--repo <値>` があってもよい。その後ろに、サブコマンドか `--help`・`--version` が来る形を拾う。
// eslint-disable-next-line security/detect-non-literal-regexp -- サブコマンドの語は TOOLS の名前から作る
const CLI_FORM = new RegExp(
  String.raw`(?:^|[\s\x60(;&|'])"?(?:\$\{?PECOT\}?|[^\s"'=]*/bin/pecot|pecot)"?`
  + String.raw`(?:\s+--repo(?:=|\s+)\S+)?\s+(?:${TOP_WORDS}|--help|--version)(?![\w-])`,
  'u',
)
// #428 で改名した入力名（repo_ref・owner_repo・branch_name・plan・issue）と、消したツール issue_quick。
// issue は `issue:` の形だけ拾う（issue_ref・issue 番号の語は拾わない）。plan は `plan: true` の形だけ拾う。
const OLD_INPUT_NAMES = /\b(?:repo_ref|owner_repo|branch_name|issue_quick)\b|`plan: (?:true|false)`|`issue: "/u
const PREFIXED = /mcp__plugin_pecot-w_pecot-workflow__([a-z_]+)/gu

function lineNumberAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length
}

describe('本文のツール名', () => {
  const tools = toolInputs()
  const inputNames = new Set<string>()
  for (const names of tools.values()) for (const name of names) inputNames.add(name)
  const documents = readDocuments()

  it('走査する本文が 30 件を超える', async () => {
    await explains('本文の走査対象のテストです。スキルとエージェントの文書が 30 件を超えることを確認します。')
    const scanned = givenStepSync('走査する文書の一覧がある', () => documents)
    const count = whenStepSync('文書の件数を数える', () => scanned.length)
    thenStepSync('文書が 30 件を超える', () => {
      expect(count).toBeGreaterThan(30)
    })
  })

  it('ツール名らしい語は、TOOLS のツール名・入力名、またはツールでない語の一覧のどれかに含まれる', async () => {
    await explains('本文のツール名のテストです。`issue_show` のようなツール名らしい語が、すべて `TOOLS` のツール名・入力名、またはツールではない語の一覧のどれかに含まれることを確認します。')
    const known = givenStepSync('ツール名・入力名・ツールでない語の一覧がある', () => ({ tools, inputNames, notTools: NOT_TOOLS, official: OFFICIAL_MCP_NAMES }))
    const unknown = whenStepSync('本文を読み、ツール名らしい語のうち一覧に無いものを集める', () => {
      const found: string[] = []
      for (const { file, text } of documents) {
        for (const match of text.matchAll(TOOL_LIKE)) {
          const word = match[0]
          if (!known.tools.has(word) && !known.inputNames.has(word) && !known.notTools.has(word) && !known.official.has(word)) found.push(`${file}:${String(lineNumberAt(text, match.index))} ${word}`)
        }
      }
      return found
    })
    thenStepSync('一覧に無い語が無い', () => {
      expect(unknown).toEqual([])
    })
  })

  it('ツールではない語の一覧は、どれもツール名らしい語の正規表現に一致する', async () => {
    await explains('ツールではない語の一覧のテストです。一覧のすべての語が、ツール名らしい語を拾う正規表現に一致することを確認します。')
    const words = givenStepSync('ツールではない語の一覧がある', () => [...NOT_TOOLS])
    const unmatched = whenStepSync('一覧の語から、正規表現に一致しないものを集める', () => words.filter(word => word.match(TOOL_LIKE)?.[0] !== word))
    thenStepSync('一致しない語が無い', () => {
      expect(unmatched).toEqual([])
    })
  })

  it('古い入力名と古いツール名が、本文に含まれない', async () => {
    await explains('本文の入力名のテストです。改名前の入力名（`repo_ref`・`owner_repo`・`branch_name`）と、廃止した `issue_quick` が、どの文書にも含まれないことを確認します。')
    const pattern = givenStepSync('古い入力名を検出する正規表現がある', () => OLD_INPUT_NAMES)
    const offenders = whenStepSync('本文を読み、古い入力名を含む行を集める', () => {
      const found: string[] = []
      for (const { file, text } of documents) {
        for (const [index, line] of text.split('\n').entries()) {
          if (pattern.test(line)) found.push(`${file}:${String(index + 1)}`)
        }
      }
      return found
    })
    thenStepSync('古い入力名を含む行が無い', () => {
      expect(offenders).toEqual([])
    })
  })

  it('本文以外の文書（hooks/README.md など）にも、古い入力名と古いツール名を書かない。バッククォートが付くかは問わない', async () => {
    await explains('本文以外の Markdown のテストです。`hooks/README.md` などの文書にも、改名前の入力名と廃止したツール名が、バッククォートの有無を問わず含まれないことを確認します。')
    const excluded = givenStepSync('除外する名前が 3 つある', () => ['node_modules', 'CHANGELOG.md', 'test-results'])
    const { files, offenders } = whenStepSync('プラグイン配下の Markdown を集め、古い入力名を含む行を集める', () => {
      const found: string[] = []
      const markdowns = globSync('**/*.md', { cwd: pluginRoot, exclude: name => excluded.includes(name) })
      for (const file of markdowns) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- 読むのはプラグイン配下の md のみ
        const lines = readFileSync(path.join(pluginRoot, file), 'utf8').split('\n')
        for (const [index, line] of lines.entries()) {
          if (OLD_INPUT_NAMES.test(line)) found.push(`${file}:${String(index + 1)}`)
        }
      }
      return { files: markdowns, offenders: found }
    })
    thenStepSync('hooks/README.md が対象に入り、古い入力名を含む行が無い', () => {
      expect(files).toContain('hooks/README.md')
      expect(offenders).toEqual([])
    })
  })

  it('古い入力名の正規表現は、古い入力に一致し、現在の入力に一致しない', async () => {
    await explains('古い入力名を検出する正規表現のテストです。`repo_ref` や `issue_quick` などの古い記述には一致し、`repo` や `issue_ref` などの現在の記述には一致しないことを確認します。')
    const samples = givenStepSync('古い記述の見本と現在の記述の見本がある', () => ({
      old: ['`repo_ref: "o/r"`', '`owner_repo` | x', '`branch_name: "feat/x"`', '`issue_quick` を呼ぶ', '`plan: true`', '`issue: "o/r/1"`'],
      current: ['`repo: "o/r"`', '`branch: "feat/x"`', '`delete_branch: true`', '`issue_ref: "o/r/1"`'],
    }))
    const { missed, falsePositives } = whenStepSync('2 組の見本を、正規表現と比べる', () => ({
      missed: samples.old.filter(sample => !OLD_INPUT_NAMES.test(sample)),
      falsePositives: samples.current.filter(sample => OLD_INPUT_NAMES.test(sample)),
    }))
    thenStepSync('古い記述は一致し、現在の記述は一致しない', () => {
      expect(missed).toEqual([])
      expect(falsePositives).toEqual([])
    })
  })

  it('ツールではない語の一覧は、どれも本文のどこかに含まれる', async () => {
    await explains('ツールではない語の一覧のテストです。一覧のすべての語が、いずれかの文書に含まれていることを確認し、使われなくなった語が残るのを防ぎます。')
    const words = givenStepSync('ツールではない語の一覧がある', () => [...NOT_TOOLS])
    const unused = whenStepSync('本文を読み、使われていない語を集める', () => {
      const joined = documents.map(({ text }) => text).join('\n')
      return words.filter(word => !joined.includes(word))
    })
    thenStepSync('使われていない語が無い', () => {
      expect(unused).toEqual([])
    })
  })

  it('接頭辞付きの名前は、実在するツールを指す', async () => {
    await explains('`mcp__plugin_pecot-w_pecot-workflow__` で始まる名前のテストです。接頭辞の後ろの名前が、すべて実在するツールの名前であることを確認します。')
    const known = givenStepSync('TOOLS のツール名の一覧がある', () => tools)
    const unknown = whenStepSync('本文を読み、実在しないツールを指す接頭辞付きの名前を集める', () => {
      const found: string[] = []
      for (const { file, text } of documents) {
        for (const match of text.matchAll(PREFIXED)) {
          if (!known.has(match[1] ?? '')) found.push(`${file} ${match[0]}`)
        }
      }
      return found
    })
    thenStepSync('実在しないツールを指す名前が無い', () => {
      expect(unknown).toEqual([])
    })
  })

  it('接頭辞付きの名前は、スキルの frontmatter の allowed-tools にだけ書く', async () => {
    await explains('接頭辞つきのツール名の置き場所のテストです。接頭辞つきの名前が、スキルの frontmatter の `allowed-tools` の外（本文）に含まれないことを確認します。')
    const prefixes = givenStepSync('接頭辞が 2 つある', () => ['mcp__plugin_pecot-w_pecot-workflow__', 'pecot-workflow-'])
    const outside = whenStepSync('各文書の frontmatter を除いた本文から、接頭辞付きの名前を書いた文書を集める', () => documents.filter(({ text }) => {
      const body = text.replace(/^---\n[\s\S]*?\n---\n/u, '')
      return prefixes.some(prefix => body.includes(prefix))
    }).map(({ file }) => file))
    thenStepSync('本文に接頭辞付きの名前を書いた文書が無い', () => {
      expect(outside).toEqual([])
    })
  })

  it('w-pr の allowed-tools は、PR・ボード・コメントのチェックと、セッションのツールを許す', async () => {
    await explains('`w-pr` の `allowed-tools` のテストです。`pr_check`・`pr_restack`・`board_check`・`project_list` を許すことを確認します。`issue_comment_check`・`session_show`・`session_finish` も確認します。')
    const file = givenStepSync('確かめる文書が w-pr の SKILL.md になっている', () => 'skills/w-pr/SKILL.md')
    const skill = whenStepSync('w-pr の SKILL.md を探す', () => documents.find(entry => entry.file === file))
    thenStepSync('7 つのツールを許している', () => {
      for (const tool of ['pr_check', 'pr_restack', 'board_check', 'project_list', 'issue_comment_check', 'session_show', 'session_finish']) expect(skill?.text).toContain(`mcp__plugin_pecot-w_pecot-workflow__${tool}`)
    })
  })

  it.for(['w-active', 'w-quick', 'w-breakdown'])('%s の allowed-tools は、取りこぼしの片付けに使う session_finish だけを許す', async (skillName) => {
    await explains(`\`${skillName}\` の \`allowed-tools\` のテストです。許可するツールが、取りこぼしの片付けに使う \`session_finish\` だけであることを確認します。`)
    const file = givenStepSync('確かめる文書がスキルの SKILL.md になっている', () => `skills/${skillName}/SKILL.md`)
    const line = whenStepSync('SKILL.md を探し、allowed-tools の行を読む', () => documents.find(entry => entry.file === file)?.text.split('\n').find(candidate => candidate.startsWith('allowed-tools: ')))
    thenStepSync('session_finish だけを許している', () => {
      expect(line).toBe('allowed-tools: mcp__plugin_pecot-w_pecot-workflow__session_finish')
    })
  })

  it('スキルの allowed-tools は、1 行で書くときにカンマで区切らない', async () => {
    await explains('スキルの `allowed-tools` の書式のテストです。pecot の決まりとして、1 行で書いた値にカンマが存在しないことを確認します。')
    const suffix = givenStepSync('確かめる文書の名前が SKILL.md になっている', () => '/SKILL.md')
    const fields = whenStepSync('各 SKILL.md から、allowed-tools の値を集める', () => documents.filter(({ file }) => file.endsWith(suffix)).flatMap(({ file, text }) => text.split('\n').filter(line => line.startsWith('allowed-tools: ')).map(line => ({ file, value: line.slice('allowed-tools: '.length) }))))
    thenStepSync('4 件以上あり、カンマを含む値が無い', () => {
      expect(fields.length).toBeGreaterThanOrEqual(4)
      expect(fields.filter(({ value }) => value.includes(',')).map(({ file }) => file)).toEqual([])
    })
  })

  it('TOOLS の全ツールの名前が重複しない', async () => {
    await explains('`TOOLS` のツール名のテストです。すべてのツール名が一意で、重複が存在しないことを確認します。')
    const registry = givenStepSync('TOOLS の定義がある', () => TOOLS)
    const names = whenStepSync('TOOLS のツール名を集める', () => registry.map(tool => tool.name))
    thenStepSync('ツール名が重ならない', () => {
      expect(new Set(names).size).toBe(names.length)
    })
  })
})

describe('`pecot <サブコマンド>` の残り（R-19）', () => {
  it('残りは、端末で打つコマンドとして許した箇所の一覧と一致する', async () => {
    await explains('`pecot <サブコマンド>` の形の記述のテストです。本文に残っているこの形の記述が、利用者が端末で打つコマンドとして許可した箇所の一覧と一致することを確認します。')
    const pattern = givenStepSync('pecot <サブコマンド> の形を検出する正規表現がある', () => CLI_FORM)
    const residual = whenStepSync('本文を読み、pecot <サブコマンド> の形の行を集める', () => {
      const found: string[] = []
      for (const { file, text } of readDocuments()) {
        for (const [index, line] of text.split('\n').entries()) {
          if (pattern.test(line)) found.push(`${file}:${String(index + 1)}`)
        }
      }
      return found
    })
    thenStepSync('許可した箇所の一覧と一致する', () => {
      expect(residual).toEqual(TERMINAL_COMMANDS)
    })
  })
})

describe('`pecot <サブコマンド>` の検出式', () => {
  const denied = [
    'pecot issue check 1',
    '$PECOT pr check o/r#1',
    '${PECOT} pr restack',
    '"$PECOT" board show',
    '"${CLAUDE_PLUGIN_ROOT}/bin/pecot" --repo o/r issue check',
    '/home/u/.claude/plugins/x/bin/pecot session show',
    'pecot --repo o/r session finish 3',
    'cd x && pecot --help',
    'pecot --version',
    'pecot branch check acme/demo feat/x',
    '$PECOT session start 3 --dry-run',
    'pecot workflow doctor review',
  ]
  const allowed = [
    'pecot-tools aws s3 ls',
    'pecotv issue show',
    'cd .pecot/work/350 && ls',
    'pecot-workflow issue show',
    '.pecot/state/pecot issue',
    'pecot について説明する',
    'pecot issue-tracker',
    'pecot create-branches',
    'pecot securityx',
    'pecot workflow management',
    'pecot issue',
  ]

  it('deny の hook が拒否する起動形の見本を、すべて検出する', async () => {
    await explains('`pecot <サブコマンド>` を検出する正規表現のテストです。`pecot issue check 1` や `${PECOT} pr restack` など、deny の hook が拒否する起動形の見本がすべて一致することを確認します。')
    const samples = givenStepSync('拒否する起動形の見本がある', () => denied)
    const missed = whenStepSync('見本から、検出式に一致しないものを集める', () => samples.filter(sample => !CLI_FORM.test(sample)))
    thenStepSync('検出されない見本が無い', () => {
      expect(missed).toEqual([])
    })
  })

  it('検出してはいけない見本を、検出しない', async () => {
    await explains('同じ正規表現のテストです。`pecot-tools aws s3 ls` や `pecot について説明する` など、検出してはいけない見本のどれにも一致しないことを確認します。')
    const samples = givenStepSync('検出してはいけない見本がある', () => allowed)
    const detected = whenStepSync('見本から、検出式に一致するものを集める', () => samples.filter(sample => CLI_FORM.test(sample)))
    thenStepSync('検出される見本が無い', () => {
      expect(detected).toEqual([])
    })
  })
})

describe('pecot の起動のランチャー', () => {
  // 単独の PECOT= の代入と、サブコマンドの付かない ${CLAUDE_PLUGIN_ROOT}/bin/pecot は、R-19 の検出式では拾えない
  const LAUNCHER = /\$\{?PECOT\}?(?!\w)|^\s*PECOT=/mu
  const skillDocuments = readDocuments().filter(({ file }) => file.startsWith('skills/'))

  it('スキルの文書に SKILL.md が 1 件以上含まれる', async () => {
    await explains('ランチャーの検証の前提のテストです。スキルの文書に `SKILL.md` が 1 件以上含まれることを確認します。')
    const documentsInSkills = givenStepSync('スキルの文書の一覧がある', () => skillDocuments)
    const hasSkillFile = whenStepSync('SKILL.md を探す', () => documentsInSkills.some(({ file }) => file.endsWith('/SKILL.md')))
    thenStepSync('SKILL.md が含まれる', () => {
      expect(hasSkillFile).toBe(true)
    })
  })

  it('スキルの本文に、Claude Code だけで動く ${CLAUDE_PLUGIN_ROOT}/bin/pecot を書かない', async () => {
    await explains('スキルの本文のテストです。Claude Code だけで動く `${CLAUDE_PLUGIN_ROOT}/bin/pecot` が、どの文書にも含まれないことを確認します。')
    const launcher = givenStepSync('Claude Code だけで動く起動のパスがある', () => '${CLAUDE_PLUGIN_ROOT}/bin/pecot')
    const offenders = whenStepSync('スキルの文書から、そのパスを含むものを集める', () => skillDocuments.filter(({ text }) => text.includes(launcher)).map(({ file }) => file))
    thenStepSync('含む文書が無い', () => {
      expect(offenders).toEqual([])
    })
  })

  it('スキルに、ランチャー変数（PECOT=... と $PECOT）を書かない', async () => {
    await explains('スキルの文書のテストです。`PECOT=...` の代入と `$PECOT` の参照が、どの文書にも含まれないことを確認します。')
    const pattern = givenStepSync('ランチャー変数を検出する正規表現がある', () => LAUNCHER)
    const offenders = whenStepSync('スキルから、ランチャー変数を含む文書を集める', () => readDocuments().filter(({ file }) => file.startsWith('skills/')).filter(({ text }) => pattern.test(text)).map(({ file }) => file))
    thenStepSync('含む文書が無い', () => {
      expect(offenders).toEqual([])
    })
  })

  it('ランチャー変数の正規表現は、代入と参照に一致し、PECOT_HOME のような別の名前に一致しない', async () => {
    await explains('ランチャー変数を検出する正規表現のテストです。`PECOT=pecot` や `$PECOT` には一致し、`PECOT_HOME` のような別の名前には一致しないことを確認します。')
    const samples = givenStepSync('代入と参照の見本と、別の名前の見本がある', () => ({
      matching: ['PECOT=pecot', '  PECOT="$X"', 'run $PECOT issue', 'run ${PECOT} x'],
      other: ['PECOT_HOME=1', 'echo $PECOT_HOME', 'MYPECOT=1'],
    }))
    const { missed, falsePositives } = whenStepSync('2 組の見本を、正規表現と比べる', () => ({
      missed: samples.matching.filter(sample => !LAUNCHER.test(sample)),
      falsePositives: samples.other.filter(sample => LAUNCHER.test(sample)),
    }))
    thenStepSync('代入と参照は一致し、別の名前は一致しない', () => {
      expect(missed).toEqual([])
      expect(falsePositives).toEqual([])
    })
  })
})
