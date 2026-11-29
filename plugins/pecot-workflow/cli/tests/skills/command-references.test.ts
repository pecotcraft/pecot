// 本文に書かれたツールの呼び出しを、TOOLS の定義と比べる。
// - 呼び出しの入力名が、そのツールの入力に実在する
// - w-help の commands.md に、TOOLS の全ツールが載っている
// - w-release の release-multi.md が、project_get の repositories の packages の項目名で読む
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'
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
const COUNT_FLOOR = 70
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

function invalidCalls(text: string, file: string): readonly string[] {
  const inputs = toolInputs()
  return collectCalls(text, new Set(inputs.keys()))
    .filter(call => inputs.get(call.tool)?.has(call.input) !== true)
    .map(call => `${file}:${String(call.line)} ${call.tool} に入力 ${call.input} が無い`)
}

describe('本文のツールの呼び出し', () => {
  it('入力名が、そのツールの入力に実在する', async () => {
    await explains('スキルなどの本文に書かれたツール呼び出しのテストです。本文のインラインの記述と `text` ブロックに書かれた入力名が、そのツールの入力としてすべて存在することを確認します。')
    const invalid = stepSync('本文を読み、ツールの呼び出しの入力名を定義と比べる', () => readDocuments().flatMap(({ file, text }) => invalidCalls(text, file)))
    stepSync('存在しない入力名が無いことを確かめる', () => {
      expect(invalid).toEqual([])
    })
  })

  it('本文に書いたテンプレートの resource の URI は、サーバが提供する resource に存在する', async () => {
    await explains('本文に書かれたテンプレートの URI のテストです。`pecot-template://` で始まる URI が 1 件以上あり、すべてサーバが提供する resource に存在することを確認します。')
    const references = stepSync('本文を読み、テンプレートの URI を集める', () => readDocuments().flatMap(({ file, text }) => (text.match(TEMPLATE_URI) ?? []).map(uri => ({ file, uri }))))
    const unknown = stepSync('URI を、サーバが提供する resource と比べる', () => {
      const known = new Set(TEMPLATE_RESOURCES.map(template => templateUri(template)))
      return references.filter(({ uri }) => !known.has(uri)).map(({ file, uri }) => `${file} ${uri}`)
    })
    stepSync('URI が 1 件以上あり、存在しない URI が無いことを確かめる', () => {
      expect(references.length).toBeGreaterThan(0)
      expect(unknown).toEqual([])
    })
  })

  it('本文から 70 件以上のツール呼び出しを抽出できる', async () => {
    await explains('ツール呼び出しの抽出のテストです。本文から抽出できる呼び出しが 70 件以上あることを確認します。')
    const count = stepSync('本文を読み、ツール呼び出しを数える', () => {
      const tools = new Set(toolInputs().keys())
      return readDocuments().reduce((sum, { text }) => sum + collectCalls(text, tools).length, 0)
    })
    stepSync('70 件以上あることを確かめる', () => {
      expect(count).toBeGreaterThanOrEqual(COUNT_FLOOR)
    })
  })

  it('閉じていないコードフェンスを持つ文書が存在しない', async () => {
    await explains('本文のコードフェンスのテストです。どの文書にも、閉じずに終わるコードフェンスが存在しないことを確認します。')
    const unclosed = stepSync('本文を読み、閉じていないコードフェンスを集める', () => {
      const tools = new Set(toolInputs().keys())
      return readDocuments()
        .map(({ file, text }) => ({ file, line: scan(text, tools).unclosedFence }))
        .filter(({ line }) => line !== undefined)
        .map(({ file, line }) => `${file}:${String(line)}`)
    })
    stepSync('閉じていないコードフェンスが無いことを確かめる', () => {
      expect(unclosed).toEqual([])
    })
  })

  it('閉じていないコードフェンスを持つ見本の文書から、開始行を検出する', async () => {
    await explains('閉じていないコードフェンスの検出処理のテストです。閉じていない見本では開始行（1 行目）を返し、閉じている見本では `undefined` を返すことを確認します。')
    const unclosed = stepSync('閉じていない見本を走査する', () => scan(['```text', 'pr_check', '  title: "t"'].join('\n'), new Set(['pr_check'])).unclosedFence)
    const closed = stepSync('閉じている見本を走査する', () => scan(['```text', 'x', '```'].join('\n'), new Set()).unclosedFence)
    stepSync('開始行を返し、閉じている見本では undefined を返すことを確かめる', () => {
      expect(unclosed).toBe(1)
      expect(closed).toBeUndefined()
    })
  })

  it('存在しない入力名を書いたインラインの呼び出しを検出する', async () => {
    await explains('インラインの呼び出しの検証処理のテストです。`pr_check` に存在しない入力名 `no_such_input` を渡した記述が、行番号つきの違反として報告されることを確認します。')
    const invalid = stepSync('インラインの見本を検証する', () => invalidCalls('`pr_check` を `no_such_input: "x"` で呼ぶ', 'sample.md'))
    stepSync('行番号つきの違反が 1 件報告されることを確かめる', () => {
      expect(invalid).toEqual(['sample.md:1 pr_check に入力 no_such_input が無い'])
    })
  })

  it('存在しない入力名を書いた text ブロックの呼び出しを検出する', async () => {
    await explains('`text` ブロックの呼び出しの検証処理のテストです。`pr_check` のブロックに存在しない入力名を書いた行が、行番号つきの違反として報告されることを確認します。')
    const invalid = stepSync('text ブロックの見本を検証する', () => invalidCalls(['```text', 'pr_check', '  no_such_input: "x"', '  title: "t"', '```'].join('\n'), 'sample.md'))
    stepSync('行番号つきの違反が 1 件報告されることを確かめる', () => {
      expect(invalid).toEqual(['sample.md:3 pr_check に入力 no_such_input が無い'])
    })
  })

  it('ブロックの閉じフェンスより後の行は、呼び出しとして扱わない', async () => {
    await explains('`text` ブロックの終わりの判定のテストです。閉じフェンスより後に書かれた入力名は、呼び出しの入力として扱われず、違反にならないことを確認します。')
    const invalid = stepSync('閉じフェンスの後に入力名がある見本を検証する', () => invalidCalls(['```text', 'pr_check', '```', '  no_such_input: "x"'].join('\n'), 'sample.md'))
    stepSync('違反にならないことを確かめる', () => {
      expect(invalid).toEqual([])
    })
  })

  it('ブロックの中で、body の本文の深い字下げは入力として扱わない', async () => {
    await explains('`body` の本文の扱いのテストです。`body: |` の下に深く字下げして書かれた行は、入力名として扱われず、違反にならないことを確認します。')
    const invalid = stepSync('body の下に深い字下げがある見本を検証する', () => invalidCalls(['```text', 'pr_check', '  body: |', '    summary: x', '```'].join('\n'), 'sample.md'))
    stepSync('違反にならないことを確かめる', () => {
      expect(invalid).toEqual([])
    })
  })
})

describe('commands.md', () => {
  it('commands.md に TOOLS の全ツールが記載されている', async () => {
    await explains('w-help の `commands.md` のテストです。`TOOLS` に登録されたすべてのツールの名前が、バッククォートで囲んで記載されていることを確認します。')
    const document = stepSync('commands.md を読む', () => readPluginFile('skills/w-help/references/commands.md'))
    const missing = stepSync('TOOLS のツール名を、本文と比べる', () => TOOLS.map(tool => tool.name).filter(name => !document.includes(`\`${name}\``)))
    stepSync('載っていないツールが無いことを確かめる', () => {
      expect(missing).toEqual([])
    })
  })
})

describe('release-multi.md', () => {
  it('release-multi.md は、対象リポジトリの package の一覧から package を選ぶ書き方になっている', async () => {
    await explains('w-release の `release-multi.md` のテストです。`project_get` の結果の `repositories` が `packages` の項目を持ち、文書がその項目名を読む書き方で、古い `package: NAME` の書き方が含まれないことを確認します。')
    const repositoryFields = stepSync('project_get の出力の repositories の項目名を読む', () => {
      const tool = TOOLS.find(entry => entry.name === 'project_get')
      // eslint-disable-next-line no-restricted-syntax -- toJSONSchema は形の決まらない JSON Schema を返すので、読む項目だけの形に絞る
      const schema = z.toJSONSchema(tool?.output ?? z.never()) as { properties?: { repositories?: { items?: { properties?: Record<string, unknown> } } } }
      return Object.keys(schema.properties?.repositories?.items?.properties ?? {})
    })
    const document = stepSync('release-multi.md を読む', () => readPluginFile('skills/w-release/references/release-multi.md'))
    stepSync('packages の項目を読む書き方で、古い書き方が無いことを確かめる', () => {
      expect(repositoryFields).toContain('packages')
      expect(document).toContain('対象リポの package の一覧から、対象の package 名を選ぶ')
      expect(document).toContain('選んだ要素の `packages` のうち、`name` が `<package>` の要素の `changelog` のファイルを編集する')
      expect(document).not.toContain('package: NAME')
    })
  })
})
