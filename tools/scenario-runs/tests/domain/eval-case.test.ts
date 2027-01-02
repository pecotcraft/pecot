/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { allowedTools, evalCaseFiles, executionLimits, graderFile, historyTranscript } from '../../src/domain/eval-case.js'
import type { EvalCaseInput, HistoryTurn } from '../../src/domain/eval-case.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const INPUT: EvalCaseInput = {
  name: 'w-ready',
  request: '#10 の次のサブタスクを\n1 件作ってください',
  givens: ['作業ディレクトリが clone になっている'],
  outcomes: [],
  scaffolds: [],
  mocks: [],
}

interface TranscriptLine { type: string, isMeta?: boolean, parentUuid: string | null, uuid: string, message: { content: unknown } }

function transcriptLine(line: string): TranscriptLine {
  // eslint-disable-next-line no-restricted-syntax -- historyTranscript が書いた行で、形はこのテストが確かめる
  return JSON.parse(line) as TranscriptLine
}

describe('graderFile', () => {
  it.each([
    {
      text: '子のセッションが mcp__a__check を mcp__github__issue_write より前に呼び出す',
      grader: '---\ntype: "tool_order"\narm: "both"\nbefore: "mcp__a__check"\nafter: "mcp__github__issue_write"\n---\n',
    },
    {
      text: 'mcp__github__add_issue_comment を呼び出さない',
      grader: '---\ntype: "tool_used"\narm: "both"\ntool: "mcp__github__add_issue_comment"\nmin: 0\nmax: 0\n---\n',
    },
    {
      text: '子のセッションが w-help スキルを呼び出す',
      grader: '---\ntype: "tool_used"\narm: "both"\ntool: "Skill"\ninput_match: "\\"skill\\"\\\\s*:\\\\s*\\"(?:[\\\\w-]+:)?w-help\\""\n---\n',
    },
    {
      text: '決定のカードの問いが「#13 をこの案で計画してよいですか」になる',
      grader: '---\ntype: "regex"\narm: "both"\ntarget: "mock_calls"\npattern: "#13 をこの案で計画してよいですか"\n---\n',
    },
    {
      text: '子のセッションがエラー無く答える',
      grader: '---\ntype: "regex"\narm: "both"\ntarget: "trace"\nflags: "m"\npattern: "^(?=[^\\\\n]*\\"type\\":\\"result\\")(?=[^\\\\n]*\\"is_error\\":false)(?=[^\\\\n]*\\"subtype\\":\\"success\\")"\n---\n',
    },
  ])('決まった形の Then（$text）は、機械的に採点する grader にする', async ({ text, grader }) => {
    await explains('grader の作り方のテストです。ツールの順・呼ばないツール・呼ぶスキル・カードの問い・エラー無く答える形の Then の場合に、claude plugin eval の grader を作ることを確認します。tool_order・tool_used・regex を使い、両方の arm で採点する形にします。')
    const outcome = givenStepSync('決まった形の Then がある', () => ({ text }))
    const file = whenStepSync('grader を作る', () => graderFile(outcome, INPUT))
    thenStepSync('機械的に採点する grader になる', () => {
      expect(file).toBe(grader)
    })
  })

  it('スキルの名前と問いの正規表現の記号は、文字として照らす', async () => {
    await explains('grader の作り方のテストです。スキルの名前とカードの問いに正規表現の記号がある場合に、記号を文字として照らすようにエスケープすることを確認します。')
    const outcomes = givenStepSync('記号を含むスキルと問いの Then がある', () => [{ text: 'a.b スキルを呼び出す' }, { text: '決定のカードの問いが「(1+1)*」になる' }])
    const files = whenStepSync('grader を作る', () => outcomes.map(outcome => graderFile(outcome, INPUT)))
    thenStepSync('記号をエスケープする', () => {
      expect(files[0]).toContain(String.raw`(?:[\\w-]+:)?a\\.b\"`)
      expect(files[1]).toContain(String.raw`pattern: "\\(1\\+1\\)\\*"`)
    })
  })

  it('決まった形でない Then は、依頼と前提を添えた llm の grader にする', async () => {
    await explains('grader の作り方のテストです。決まった形でない Then の場合に、依頼の文を引用し、Given の前提と Then の文を添えた llm の grader を作ることを確認します。前提の無いときは前提の段落を省きます。')
    const outcome = givenStepSync('決まった形でない Then がある', () => ({ text: 'Issue の本文が 2 つ目の GAP を扱う' }))
    const files = whenStepSync('前提の有り無しで grader を作る', () => [graderFile(outcome, INPUT), graderFile(outcome, { ...INPUT, givens: [] })])
    thenStepSync('llm の grader になる', () => {
      expect(files).toEqual([
        '---\ntype: "llm"\narm: "both"\n---\n\n利用者は次の依頼を送りました。\n\n> #10 の次のサブタスクを\n> 1 件作ってください\n\n依頼の前提は次のとおりです。\n\n- 作業ディレクトリが clone になっている\n\n次を満たせば PASS、満たさなければ FAIL です。\n\nIssue の本文が 2 つ目の GAP を扱う\n',
        '---\ntype: "llm"\narm: "both"\n---\n\n利用者は次の依頼を送りました。\n\n> #10 の次のサブタスクを\n> 1 件作ってください\n\n次を満たせば PASS、満たさなければ FAIL です。\n\nIssue の本文が 2 つ目の GAP を扱う\n',
      ])
    })
  })

  it.each([
    {
      case: 'arm の無い frontmatter',
      docString: '---\ntype: regex\ntarget: final_message\npattern: "Closes #7"\n---',
      grader: '---\ntype: regex\ntarget: final_message\npattern: "Closes #7"\narm: both\n---\n',
    },
    {
      case: 'arm のある frontmatter',
      docString: '---\ntype: llm\narm: with-only\n---\n\nRead the PR body.',
      grader: '---\ntype: llm\narm: both\n---\n\nRead the PR body.\n',
    },
    {
      case: 'frontmatter の無い本文',
      docString: 'Read the PR body.',
      grader: '---\ntype: "llm"\narm: "both"\n---\n\nRead the PR body.\n',
    },
  ])('doc string の Then（$case）は、arm だけを both にしてそのまま使う', async ({ docString, grader }) => {
    await explains('grader の作り方のテストです。Then に doc string がある場合に、frontmatter の arm だけを both に替え、ほかはそのまま grader にすることを確認します。frontmatter が無ければ llm の grader の frontmatter を付けます。')
    const outcome = givenStepSync('doc string を持つ Then がある', () => ({ text: '本文が条件を満たす', docString }))
    const file = whenStepSync('grader を作る', () => graderFile(outcome, INPUT))
    thenStepSync('arm だけを替えた grader になる', () => {
      expect(file).toBe(grader)
    })
  })
})

describe('evalCaseFiles', () => {
  it('依頼・scaffold・Then・mock から、claude plugin eval のケースのファイルを作る', async () => {
    await explains('eval のケースの作り方のテストです。scaffold・mock・2 つの Then がある場合に、prompt.md・case.yaml・Then ごとの grader・mock のファイルを作ることを確認します。setup.sh は scaffold を順に読む形にします。')
    const input = givenStepSync('scaffold・mock・2 つの Then を持つ Scenario がある', (): EvalCaseInput => ({
      ...INPUT,
      outcomes: [{ text: 'w-ready スキルを呼び出す' }, { text: 'Issue を作る' }],
      scaffolds: [{ name: 'common', script: 'git init\n' }, { name: 'plan', script: 'echo plan\n' }],
      mocks: [{ server: 'github', tool: 'issue_read', content: '{}' }, { server: 'thread', tool: 'request_decision', content: 'ok\n' }],
    }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('ケースのディレクトリのファイルを返す', () => {
      expect(Object.keys(Object.fromEntries(files))).toEqual([
        'prompt.md',
        'setup.sh',
        'scaffold/1-common.sh',
        'scaffold/2-plan.sh',
        'case.yaml',
        'graders/then-1.md',
        'graders/then-2.md',
        'mocks/github/issue_read.md',
        'mocks/thread/request_decision.md',
      ])
      expect(files.get('prompt.md')).toBe('---\nmax_turns: 60\ntimeout_seconds: 1200\nallowed_tools: [Read, Glob, Grep, Skill]\n---\n\n#10 の次のサブタスクを\n1 件作ってください\n')
      expect(files.get('case.yaml')).toBe('schema_version: "1.1"\nname: "w-ready"\ncontext:\n  scaffold_script: setup.sh\n')
      expect(files.get('setup.sh')).toBe('#!/usr/bin/env bash\nset -euo pipefail\nsource "$(dirname "$0")/scaffold/1-common.sh"\nsource "$(dirname "$0")/scaffold/2-plan.sh"\n')
      expect(files.get('scaffold/2-plan.sh')).toBe('echo plan\n')
      expect(files.get('mocks/github/issue_read.md')).toBe('{}\n')
      expect(files.get('mocks/thread/request_decision.md')).toBe('ok\n')
    })
  })

  it('前のやりとりのあるケースは、transcript を置いて case.yaml の history_file に書く', async () => {
    await explains('eval のケースの作り方のテストです。前のやりとりと scaffold がある場合、`history.jsonl` を作ることを確認します。`case.yaml` の `context` には、`scaffold_script` と `history_file` を並べます。')
    const input = givenStepSync('前のやりとりと scaffold を持つ Scenario がある', (): EvalCaseInput => ({
      ...INPUT,
      outcomes: [{ text: 'w-ready スキルを呼び出す' }],
      scaffolds: [{ name: 'common', script: 'git init\n' }],
      history: [{ role: 'user', text: '直してください' }, { role: 'assistant', text: '計画を投稿しました' }],
    }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('transcript を置き、context に 2 つを書く', () => {
      expect(files.get('case.yaml')).toBe('schema_version: "1.1"\nname: "w-ready"\ncontext:\n  scaffold_script: setup.sh\n  history_file: history.jsonl\n')
      expect(files.get('history.jsonl')).toBe(historyTranscript(input.history ?? []))
    })
  })

  it('決定のカードのある Claude の発言の後に、カードを表示するツールの呼び出しと結果を transcript に書く', async () => {
    await explains('eval のケースの作り方のテストです。前のやりとりの Claude の発言に決定のカードがある場合、本番のスレッドと同じく、発言の後に request_decision の呼び出しと結果を書くことを確認します。')
    const card = { question: '何文字で切りますか', options: [{ label: '50 文字', consequence: '50 文字で切ります' }, { label: '20 文字', consequence: '20 文字で切ります' }] }
    const turns = givenStepSync('決定のカードのある Claude の発言と、利用者の返信がある', (): HistoryTurn[] => [
      { role: 'user', text: '直してください' },
      { role: 'assistant', text: 'カードで伺います。', card },
      { role: 'user', text: '50 文字を選びました' },
    ])
    const lines = whenStepSync('transcript を作る', () => historyTranscript(turns).trim().split('\n').map(line => transcriptLine(line)))
    thenStepSync('Claude の発言・カードの呼び出し・結果・利用者の返信の順に並べる', () => {
      expect(lines.map(line => line.type)).toEqual(['user', 'assistant', 'assistant', 'user', 'user'])
      expect(lines[2]?.message.content).toEqual([{ type: 'tool_use', id: 'toolu_history_2', name: 'mcp__thread__request_decision', input: { ...card, recommended: 0 } }])
      expect(lines[3]?.message.content).toEqual([expect.objectContaining({ type: 'tool_result', tool_use_id: 'toolu_history_2' })])
    })
  })

  it('Claude の発言の後に呼び出したスキルは、呼び出しと結果を transcript に並べ、決定のカードより前にする', async () => {
    await explains('eval のケースの作り方のテストです。前のやりとりの Claude の発言に、サブエージェントで実行するスキルの呼び出しと決定のカードがある場合、発言・スキル・カードの順に書くことを確認します。呼び出しの記録が無いと、子がスキルをもう一度呼び出すためです。')
    const card = { question: '直しますか', options: [{ label: '直す', consequence: '直します' }, { label: 'やめる', consequence: '直しません' }] }
    const turns = givenStepSync('スキルの呼び出しと決定のカードのある Claude の発言がある', (): HistoryTurn[] => [
      { role: 'user', text: '直してください' },
      { role: 'assistant', text: 'レビューします。', fork: { name: 'pecot-w:w-plan-review', args: 'plan-7.md', result: '指摘は 1 件です。' }, card },
    ])
    const lines = whenStepSync('transcript を作る', () => historyTranscript(turns).trim().split('\n').map(line => transcriptLine(line)))
    thenStepSync('発言・スキルの呼び出し・結果・カードの呼び出し・結果の順に並べる', () => {
      expect(lines.map(line => line.type)).toEqual(['user', 'assistant', 'assistant', 'user', 'assistant', 'user'])
      expect(lines[2]?.message.content).toEqual([{ type: 'tool_use', id: 'toolu_history_2', name: 'Skill', input: { skill: 'pecot-w:w-plan-review', args: 'plan-7.md' } }])
      expect(lines[3]?.message.content).toEqual([{ type: 'tool_result', tool_use_id: 'toolu_history_2', content: 'Skill "pecot-w:w-plan-review" completed (forked execution).\n\nResult:\n指摘は 1 件です。' }])
      expect(lines[4]?.message.content).toEqual([expect.objectContaining({ type: 'tool_use', name: 'mcp__thread__request_decision' })])
    })
  })

  it('スキルを読み込む利用者の発言の後に、スキルの呼び出しと本文を transcript に書く', async () => {
    await explains('eval のケースの作り方のテストです。前のやりとりの利用者の発言がスキルを読み込む場合、その発言の後に Skill の呼び出しと結果、スキルの本文の発言を書くことを確認します。前のターンで読み込んだスキルの本文が、本番と同じく続きのターンの文脈に残ります。')
    const turns = givenStepSync('/pecot-w:w-active で始まる発言と、Claude の返信がある', (): HistoryTurn[] => [
      { role: 'user', text: '/pecot-w:w-active #7', skill: { name: 'pecot-w:w-active', args: '#7' } },
      { role: 'assistant', text: '計画を投稿しました' },
    ])
    const lines = whenStepSync('transcript を作る', () => historyTranscript(turns, new Map([['pecot-w:w-active', { directory: '/p/skills/w-active', body: '# Ready のタスクの実装\n' }]])).trim().split('\n').map(line => transcriptLine(line)))
    thenStepSync('利用者の発言・Skill の呼び出し・結果・本文・Claude の返信の順に並べる', () => {
      expect(lines.map(line => line.type)).toEqual(['user', 'assistant', 'user', 'user', 'assistant'])
      expect(lines[1]?.message.content).toEqual([{ type: 'tool_use', id: 'toolu_history_1', name: 'Skill', input: { skill: 'pecot-w:w-active', args: '#7' } }])
      expect(lines[2]?.message.content).toEqual([{ type: 'tool_result', tool_use_id: 'toolu_history_1', content: 'Launching skill: pecot-w:w-active' }])
      expect(lines[3]?.isMeta).toBe(true)
      expect(lines[3]?.message.content).toEqual([{ type: 'text', text: 'Base directory for this skill: /p/skills/w-active\n\n# Ready のタスクの実装\n\nARGUMENTS: #7' }])
      expect(lines.slice(1).map(line => line.parentUuid)).toEqual(lines.slice(0, -1).map(line => line.uuid))
    })
  })

  it('scaffold の無いケースは、setup.sh を作らず case.yaml に context を書かない', async () => {
    await explains('eval のケースの作り方のテストです。scaffold の無い Scenario の場合に、setup.sh を作らず、case.yaml に scaffold_script を書かないことを確認します。')
    const input = givenStepSync('scaffold の無い Scenario がある', () => ({ ...INPUT, outcomes: [{ text: 'w-help スキルを呼び出す' }] }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('prompt.md・case.yaml・grader だけを返す', () => {
      expect(Object.keys(Object.fromEntries(files))).toEqual(['prompt.md', 'case.yaml', 'graders/then-1.md'])
      expect(files.get('case.yaml')).toBe('schema_version: "1.1"\nname: "w-ready"\n')
    })
  })

  it('システムプロンプトに 3 つ以上続く - があると、frontmatter の区切りと読まれないように escape する', async () => {
    await explains('eval のケースの作り方のテストです。`-` が 3 つ以上続く表をシステムプロンプトへ足す場合に、`prompt.md` の値の `-` を YAML の escape で書くことを確認します。')
    const input = givenStepSync('表を含むシステムプロンプトがある', () => ({ ...INPUT, systemPrompts: ['| a |\n|-----|'] }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('- を escape して書く', () => {
      expect(files.get('prompt.md')).toContain(String.raw`append_system_prompt: "| a |\n|\u002d\u002d\u002d\u002d\u002d|"`)
    })
  })

  it('上限を渡したケースは、prompt.md の max_turns と timeout_seconds にその値を書く', async () => {
    await explains('eval のケースの作り方のテストです。実行の上限を渡した場合に、`prompt.md` の `max_turns` と `timeout_seconds` に渡した値を書くことを確認します。')
    const input = givenStepSync('上限を持つ Scenario がある', () => ({ ...INPUT, limits: { maxTurns: 200, timeoutSeconds: 3600 } }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('渡した上限を prompt.md に書く', () => {
      expect(files.get('prompt.md')).toMatch(/^---\nmax_turns: 200\ntimeout_seconds: 3600\n/)
    })
  })
})

describe('executionLimits', () => {
  it('pecot-visual には claude plugin eval の上限を返し、ほかのプラグインには既定の上限を返す', async () => {
    await explains('子のセッションの実行の上限のテストです。図を描くサブエージェントを起動する `pecot-visual` の場合に、`claude plugin eval` が許す最大の上限を返すことを確認します。ほかのプラグインには既定の上限を返します。')
    const plugins = givenStepSync('pecot-visual と pecot-workflow がある', () => ['pecot-visual', 'pecot-workflow'])
    const limits = whenStepSync('上限を求める', () => plugins.map(plugin => executionLimits(plugin)))
    thenStepSync('プラグインごとの上限を返す', () => {
      expect(limits).toEqual([{ maxTurns: 200, timeoutSeconds: 3600 }, { maxTurns: 60, timeoutSeconds: 1200 }])
    })
  })
})

describe('allowedTools', () => {
  it('pecot-workflow には git と pecot のツールを許し、ほかのプラグインには何も足さない', async () => {
    await explains('子に許すツールのテストです。pecot-workflow の場合に、origin への push を含む git・MCP ツールを許すことを確認します。決まっていないプラグインには空を返します。')
    const plugins = givenStepSync('pecot-workflow と pecot-tools がある', () => ['pecot-workflow', 'pecot-tools'])
    const tools = whenStepSync('許すツールを求める', () => plugins.map(plugin => allowedTools(plugin)))
    thenStepSync('pecot-workflow にだけ許すツールを返す', () => {
      expect(tools[0]).toContain('Bash(git status *)')
      expect(tools[0]).toContain('Bash(git push origin *)')
      expect(tools[0]).not.toContain('Bash(git push *)')
      expect(tools[0]).toContain('mcp__plugin_pecot-w_pecot-workflow__pr_wait')
      expect(tools[0]).not.toContain('Bash(node *)')
      expect(tools[0]).toContain('mcp__plugin_pecot-w_pecot-workflow__issue_check')
      expect(tools[0]).toContain('mcp__plugin_pecot-w_pecot-workflow__workflow_install')
      expect(tools[1]).toEqual([])
    })
  })

  it('pecot-visual にはファイルの書き込みと出力先の作成と slide_dev を除く pecot-visual のツールを許す', async () => {
    await explains('子に許すツールのテストです。`pecot-visual` の場合に、ファイルの書き込みと出力先の作成と図・スライド・エビデンスを作成するツールを許し、プレビューのサーバを常駐させる `slide_dev` を含めないことを確認します。')
    const plugin = givenStepSync('pecot-visual がある', () => 'pecot-visual')
    const tools = whenStepSync('許すツールを求める', () => allowedTools(plugin))
    thenStepSync('pecot-visual のツールを許す', () => {
      expect(tools).toEqual(expect.arrayContaining(['Write', 'Bash(mkdir *)', 'mcp__plugin_pecot-v_pecot-visual__drawio_create', 'mcp__plugin_pecot-v_pecot-visual__drawio_export', 'mcp__plugin_pecot-v_pecot-visual__slide_sync']))
      expect(tools).not.toContain('mcp__plugin_pecot-v_pecot-visual__slide_dev')
    })
  })
})

describe('historyTranscript', () => {
  it('前のやりとりを、親の uuid でつないだ transcript の行にする', async () => {
    await explains('前のやりとりの transcript のテストです。利用者と Claude の 2 つの発言がある場合に、発言ごとに 1 行の JSON を書き、2 行目の `parentUuid` が 1 行目の `uuid` を指すことを確認します。')
    const turns = givenStepSync('利用者と Claude の発言が 1 つずつある', (): HistoryTurn[] => [{ role: 'user', text: '計画を見せてください' }, { role: 'assistant', text: '計画を投稿しました' }])
    const lines = whenStepSync('transcript を作る', () => historyTranscript(turns).trimEnd().split('\n').map((line): unknown => JSON.parse(line)))
    thenStepSync('発言の順に、親をたどれる行を返す', () => {
      expect(lines).toMatchObject([
        { type: 'user', message: { role: 'user', content: '計画を見せてください' } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '計画を投稿しました' }] } },
      ])
      expect(lines[0]).toHaveProperty('parentUuid', JSON.parse('null'))
      const firstUuid = /"uuid":"([^"]+)"/.exec(JSON.stringify(lines[0]))?.[1]
      expect(lines[1]).toHaveProperty('parentUuid', firstUuid)
    })
  })
})
