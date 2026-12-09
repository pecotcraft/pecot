// 本文に書かれたツールの呼び出しを、TOOLS の定義と比べる。
// - 呼び出しの入力名が、そのツールの入力に実在する
// - w-help の commands.md に、TOOLS の全ツールが載っている
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { TOOLS } from '../../src/commands/registry.js'
import { TEMPLATE_RESOURCES, templateUri } from '../../src/mcp/templates.js'
import { readDocuments, readPluginFile, toolInputs } from './_helpers/documents.js'

interface Call {
  readonly line: number
  readonly tool: string
  readonly input: string
}

const INLINE_TOOL = /^`([a-z][a-z_]*)`$/u
const INLINE_INPUT = /^`([a-z][a-z_]*): (?:"|true\b|false\b|\[)[^`]*`$/u
const FENCE = /^(`{3,}|~{3,})/u
const BLOCK_INPUT = /^ {2}([a-z][a-z_]*):/u
// 実数 89 件に近い下限（95% 程度の切りのよい数）。実数が大きく増えたら引き上げる
const COUNT_FLOOR = 40
const TEMPLATE_URI = /pecot-template:\/\/[a-z]+\/[a-z-]+/gu

/**
本文から、ツールの呼び出しの入力名を集める。
インラインは「同じ段落で直前に出たツール名」への入力、`text` のブロックは「先頭行のツール名」への入力として数える
*/
function collectCalls(text: string, tools: ReadonlySet<string>): readonly Call[] {
  return scan(text, tools).calls
}

interface Scan {
  readonly calls: readonly Call[]
  // 文書の終わりで閉じていないコードフェンスの開始行
  readonly unclosedFence: number | undefined
}

function scan(text: string, tools: ReadonlySet<string>): Scan {
  const calls: Call[] = []
  let openedAt = 0
  let current: string | undefined
  let blockTool: string | undefined
  let opener: string | undefined
  for (const [index, line] of text.split('\n').entries()) {
    const fence = FENCE.exec(line)?.[1]
    const rest = fence === undefined ? '' : line.slice(fence.length)
    if (opener !== undefined) {
      if (fence?.startsWith(opener) === true && rest.trim() === '') {
        opener = undefined
        blockTool = undefined
        continue
      }
      if (blockTool === undefined && tools.has(line.trim())) blockTool = line.trim()
      else if (blockTool !== undefined) {
        const input = BLOCK_INPUT.exec(line)?.[1]
        if (input !== undefined) calls.push({ line: index + 1, tool: blockTool, input })
      }
      continue
    }
    if (fence !== undefined) {
      opener = fence
      openedAt = index + 1
      continue
    }
    // 空行と見出しで、直前のツール名を忘れる。段落をまたいだ入力を、別のツールのものにしないため
    if (line.trim() === '' || line.startsWith('#')) current = undefined
    for (const match of line.matchAll(/`[^`]+`/gu)) {
      const tool = INLINE_TOOL.exec(match[0])?.[1]
      if (tool !== undefined && tools.has(tool)) current = tool
      const input = INLINE_INPUT.exec(match[0])?.[1]
      if (input !== undefined && current !== undefined) calls.push({ line: index + 1, tool: current, input })
    }
  }
  return { calls, unclosedFence: opener === undefined ? undefined : openedAt }
}

function invalidCalls(text: string, file: string, inputs: ReadonlyMap<string, ReadonlySet<string>> = toolInputs()): readonly string[] {
  return collectCalls(text, new Set(inputs.keys()))
    .filter(call => inputs.get(call.tool)?.has(call.input) !== true)
    .map(call => `${file}:${String(call.line)} ${call.tool} に入力 ${call.input} が無い`)
}

describe('本文のツールの呼び出し', () => {
  it('入力名が、そのツールの入力に実在する', async () => {
    await explains('スキルなどの本文に書かれたツール呼び出しのテストです。本文のインラインの記述と `text` ブロックに書かれた入力名が、そのツールの入力としてすべて存在することを確認します。')
    const inputs = givenStepSync('ツールごとの入力名の定義がある', () => toolInputs())
    const invalid = whenStepSync('本文を読み、定義に無い入力名の呼び出しを集める', () => readDocuments().flatMap(({ file, text }) => invalidCalls(text, file, inputs)))
    thenStepSync('存在しない入力名が無い', () => {
      expect(invalid).toEqual([])
    })
  })

  it('本文に書いたテンプレートの resource の URI は、サーバが提供する resource に存在する', async () => {
    await explains('本文に書かれたテンプレートの URI のテストです。`pecot-template://` で始まる URI が 1 件以上あり、すべてサーバが提供する resource に存在することを確認します。')
    const known = givenStepSync('サーバが提供するテンプレートの resource の URI がある', () => new Set(TEMPLATE_RESOURCES.map(template => templateUri(template))))
    const { references, unknown } = whenStepSync('本文を読み、テンプレートの URI と、存在しない URI を集める', () => {
      const found = readDocuments().flatMap(({ file, text }) => (text.match(TEMPLATE_URI) ?? []).map(uri => ({ file, uri })))
      return { references: found, unknown: found.filter(({ uri }) => !known.has(uri)).map(({ file, uri }) => `${file} ${uri}`) }
    })
    thenStepSync('URI が 1 件以上あり、存在しない URI が無い', () => {
      expect(references.length).toBeGreaterThan(0)
      expect(unknown).toEqual([])
    })
  })

  it('本文から 40 件以上のツール呼び出しを抽出できる', async () => {
    await explains('ツール呼び出しの抽出のテストです。本文から抽出できる呼び出しが 40 件以上あることを確認します。')
    const tools = givenStepSync('ツールの名前の集合がある', () => new Set(toolInputs().keys()))
    const count = whenStepSync('本文を読み、ツール呼び出しを数える', () => readDocuments().reduce((sum, { text }) => sum + collectCalls(text, tools).length, 0))
    thenStepSync('40 件以上ある', () => {
      expect(count).toBeGreaterThanOrEqual(COUNT_FLOOR)
    })
  })

  it('閉じていないコードフェンスを持つ文書が存在しない', async () => {
    await explains('本文のコードフェンスのテストです。どの文書にも、閉じずに終わるコードフェンスが存在しないことを確認します。')
    const tools = givenStepSync('ツールの名前の集合がある', () => new Set(toolInputs().keys()))
    const unclosed = whenStepSync('本文を読み、閉じていないコードフェンスを集める', () => readDocuments()
      .map(({ file, text }) => ({ file, line: scan(text, tools).unclosedFence }))
      .filter(({ line }) => line !== undefined)
      .map(({ file, line }) => `${file}:${String(line)}`))
    thenStepSync('閉じていないコードフェンスが無い', () => {
      expect(unclosed).toEqual([])
    })
  })

  it('閉じていないコードフェンスを持つ見本の文書から、開始行を検出する', async () => {
    await explains('閉じていないコードフェンスの検出処理のテストです。閉じていない見本では開始行（1 行目）を返し、閉じている見本では `undefined` を返すことを確認します。')
    const samples = givenStepSync('閉じていない見本と閉じている見本がある', () => ({
      unclosed: ['```text', 'pr_check', '  title: "t"'].join('\n'),
      closed: ['```text', 'x', '```'].join('\n'),
    }))
    const { unclosed, closed } = whenStepSync('2 つの見本を走査する', () => ({
      unclosed: scan(samples.unclosed, new Set(['pr_check'])).unclosedFence,
      closed: scan(samples.closed, new Set()).unclosedFence,
    }))
    thenStepSync('閉じていない見本は開始行を返し、閉じている見本は undefined を返す', () => {
      expect(unclosed).toBe(1)
      expect(closed).toBeUndefined()
    })
  })

  it('存在しない入力名を書いたインラインの呼び出しを検出する', async () => {
    await explains('インラインの呼び出しの検証処理のテストです。`pr_check` に存在しない入力名 `no_such_input` を渡した記述が、行番号つきの違反として報告されることを確認します。')
    const sample = givenStepSync('存在しない入力名を書いたインラインの見本がある', () => '`pr_check` を `no_such_input: "x"` で呼ぶ')
    const invalid = whenStepSync('見本を検証する', () => invalidCalls(sample, 'sample.md'))
    thenStepSync('行番号つきの違反が 1 件報告される', () => {
      expect(invalid).toEqual(['sample.md:1 pr_check に入力 no_such_input が無い'])
    })
  })

  it('存在しない入力名を書いた text ブロックの呼び出しを検出する', async () => {
    await explains('`text` ブロックの呼び出しの検証処理のテストです。`pr_check` のブロックに存在しない入力名を書いた行が、行番号つきの違反として報告されることを確認します。')
    const sample = givenStepSync('存在しない入力名を書いた text ブロックの見本がある', () => ['```text', 'pr_check', '  no_such_input: "x"', '  title: "t"', '```'].join('\n'))
    const invalid = whenStepSync('見本を検証する', () => invalidCalls(sample, 'sample.md'))
    thenStepSync('行番号つきの違反が 1 件報告される', () => {
      expect(invalid).toEqual(['sample.md:3 pr_check に入力 no_such_input が無い'])
    })
  })

  it('ブロックの閉じフェンスより後の行は、呼び出しとして扱わない', async () => {
    await explains('`text` ブロックの終わりの判定のテストです。閉じフェンスより後に書かれた入力名は、呼び出しの入力として扱われず、違反にならないことを確認します。')
    const sample = givenStepSync('閉じフェンスの後に入力名を書いた見本がある', () => ['```text', 'pr_check', '```', '  no_such_input: "x"'].join('\n'))
    const invalid = whenStepSync('見本を検証する', () => invalidCalls(sample, 'sample.md'))
    thenStepSync('違反にならない', () => {
      expect(invalid).toEqual([])
    })
  })

  it('ブロックの中で、body の本文の深い字下げは入力として扱わない', async () => {
    await explains('`body` の本文の扱いのテストです。`body: |` の下に深く字下げして書かれた行は、入力名として扱われず、違反にならないことを確認します。')
    const sample = givenStepSync('body の下に深い字下げを含む見本がある', () => ['```text', 'pr_check', '  body: |', '    summary: x', '```'].join('\n'))
    const invalid = whenStepSync('見本を検証する', () => invalidCalls(sample, 'sample.md'))
    thenStepSync('違反にならない', () => {
      expect(invalid).toEqual([])
    })
  })
})

describe('commands.md', () => {
  it('commands.md に TOOLS の全ツールが記載されている', async () => {
    await explains('w-help の `commands.md` のテストです。`TOOLS` に登録されたすべてのツールの名前が、バッククォートで囲んで記載されていることを確認します。')
    const names = givenStepSync('TOOLS に登録されたツール名がある', () => TOOLS.map(tool => tool.name))
    const document = whenStepSync('commands.md を読む', () => readPluginFile('skills/w-help/references/commands.md'))
    thenStepSync('載っていないツールが無い', () => {
      const missing = names.filter(name => !document.includes(`\`${name}\``))
      expect(missing).toEqual([])
    })
  })
})
