/**
@module-tag component
*/
// 案内のデータを MCP のツールの呼び方にする。ツールの形は、このファイルで登録したテスト用の形を使う
import { describe, expect, it } from 'vitest'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { formatHint, formatHinted, hintedTextOf, registerHintCommands } from '../../domain/command-hint.js'
import { commandHint, globalRepositoryHint, hinted, inputHint, inputNameHint, joinHinted, placeholder, RUN, RUN_COLON, runAgain } from '../command-hint.js'

testFeature('PW-MCP-COMMON')

registerHintCommands([
  { name: 'project_list', inputs: [] },
  { name: 'project_check', inputs: ['lanes'] },
  { name: 'project_activate', inputs: ['project'] },
  { name: 'project_get', inputs: [] },
  { name: 'issue_check', inputs: ['issues'] },
  { name: 'issue_judge', inputs: ['reads'] },
  { name: 'session_start', inputs: ['repo', 'base'] },
  { name: 'session_finish', inputs: ['repo', 'pr_ref'] },
  { name: 'pr_check', inputs: ['owner', 'repo', 'pullNumber', 'body'] },
  { name: 'pr_restack', inputs: ['continue'] },
])

describe('formatHint のツール', () => {
  it.for([
    { name: '複数の入力', hint: commandHint(['session', 'start'], { repo: 'o/r', base: 'main' }), expected: 'session_start with repo: "o/r", base: "main"' },
    { name: '入力を持たない案内', hint: commandHint(['project', 'list']), expected: 'project_list' },
    { name: '利用者が値を入力するプレースホルダー', hint: commandHint(['project', 'activate'], { project: placeholder('PROJECT') }), expected: 'project_activate with project: <PROJECT>' },
    { name: '真偽の入力', hint: commandHint(['pr', 'restack'], { continue: true }), expected: 'pr_restack with continue: true' },
    { name: '空白と引用符を含む値', hint: commandHint(['pr', 'check'], { owner: 'o', repo: 'r', pullNumber: 1, body: 'needs it\'s API' }), expected: 'pr_check with owner: "o", repo: "r", pullNumber: 1, body: "needs it\'s API"' },
    { name: '文字列の配列', hint: commandHint(['project', 'check'], { lanes: ['cli', 'docs'] }), expected: 'project_check with lanes: ["cli","docs"]' },
  ])('ツールの案内（$name）は、ツール名と入力の呼び方に整形される', async ({ name, hint, expected }) => {
    await explains(`ツールの案内を MCP のツールの呼び方に整形する処理のテストです。${name}の場合に、ツール名と入力が期待どおりの文字列になることを確認します。`)
    const input = givenStepSync(`ツールの案内（${name}）がある`, () => hint)
    const formatted = whenStepSync('ツールの案内を整形する', () => formatHint(input))
    thenStepSync('ツール名と入力の呼び方の文字列を返す', () => {
      expect(formatted).toBe(expected)
    })
  })

  it('入力は、渡した順に並べる', async () => {
    await explains('複数の入力を持つ案内のテストです。入力が、案内へ渡した順で並ぶことを確認します。')
    const hint = givenStepSync('repo と pr_ref の順に入力を渡した案内がある', () => commandHint(['session', 'finish'], { repo: 'o/r', pr_ref: 'o/r/5' }))
    const formatted = whenStepSync('案内を整形する', () => formatHint(hint))
    thenStepSync('入力を渡した順に並べた文字列を返す', () => {
      expect(formatted).toBe('session_finish with repo: "o/r", pr_ref: "o/r/5"')
    })
  })
})

describe('formatHint の入力', () => {
  it.for([
    { name: '値を持つ入力', hint: inputHint(['session', 'start'], 'base', 'main'), expected: 'base: "main"' },
    { name: '真偽の入力', hint: inputHint(['pr', 'restack'], 'continue'), expected: 'continue: true' },
    { name: '名前だけの入力', hint: inputNameHint(['pr', 'check'], 'pullNumber'), expected: 'pullNumber' },
    { name: '共通の repo の名前', hint: globalRepositoryHint(), expected: 'repo' },
    { name: '共通の repo と値', hint: globalRepositoryHint(placeholder('owner/repo')), expected: 'repo: <owner/repo>' },
  ])('入力の案内（$name）は、入力のキーに整形される', async ({ name, hint, expected }) => {
    await explains(`入力の案内を MCP の入力のキーに整形する処理のテストです。${name}の場合に、期待どおりの文字列になることを確認します。`)
    const input = givenStepSync(`入力の案内（${name}）がある`, () => hint)
    const formatted = whenStepSync('入力の案内を整形する', () => formatHint(input))
    thenStepSync('入力のキーの文字列を返す', () => {
      expect(formatted).toBe(expected)
    })
  })
})

describe('案内の誤り', () => {
  it.for([
    { name: '定義に存在しないツール', make: () => commandHint(['issue', 'quick']), message: '案内のツール \'issue_quick\' が定義に無い' },
    { name: '定義に存在しない入力', make: () => commandHint(['project', 'get'], { owner_repo: 'o/r' }), message: '案内の入力 \'owner_repo\' が \'project_get\' の定義に無い' },
    { name: '入力名だけの指定で、定義に存在しない入力名', make: () => inputNameHint(['issue', 'check'], 'issue'), message: '案内の入力 \'issue\' が \'issue_check\' の定義に無い' },
    { name: 'ツールに無い dry_run', make: () => inputHint(['issue', 'judge'], 'dry_run'), message: '案内の入力 \'dry_run\' が \'issue_judge\' の定義に無い' },
  ])('案内に $name を指定して整形すると、TypeError が発生する', async ({ name, make, message }) => {
    await explains(`案内の整形で、入力の誤りを検出する処理のテストです。${name}を指定した場合に、原因を示すメッセージの \`TypeError\` が発生することを確認します。`)
    const build = givenStepSync(`${name}を指定した案内を作る処理がある`, () => make)
    const outcome = whenStepSync('案内を作って整形する', () => outcomeOf(() => formatHint(build())))
    thenStepSync('原因を示すメッセージの TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError(message))
    })
  })
})

describe('hinted と joinHinted', () => {
  it('文の中の案内を、ツールの呼び方に整形する', async () => {
    await explains('テンプレートリテラルに埋め込んだ案内（`hinted`）のテストです。文を整形すると、案内の部分だけがツールの呼び方の文字列になることを確認します。')
    const text = givenStepSync('案内を埋め込んだ文がある', () => hinted`no active project\n${RUN_COLON}${commandHint(['project', 'activate'], { project: placeholder('PROJECT') })}`)
    const formatted = whenStepSync('文を整形する', () => formatHinted(text))
    thenStepSync('案内の部分だけがツールの呼び方の文字列になる', () => {
      expect(formatted).toBe('no active project\ncall project_activate with project: <PROJECT>')
    })
  })

  it('joinHinted は、文字列と案内の文を改行でつなぐ', async () => {
    await explains('文字列と案内の文を結合する関数（`joinHinted`）のテストです。複数の要素が改行で連結され、案内がツールの入力の形に整形されることを確認します。')
    const parts = givenStepSync('文字列と、入力の案内を含む文がある', () => ({ first: 'first', second: hinted`pass ${inputHint(['pr', 'restack'], 'continue')}` }))
    const text = whenStepSync('文字列と文を改行でつなぐ', () => joinHinted([parts.first, parts.second]))
    thenStepSync('改行で連結され、案内が入力の形に整形される', () => {
      expect(formatHinted(text)).toBe('first\npass continue: true')
    })
  })

  it('案内を含まない文字列は、そのまま返す', async () => {
    await explains('案内を含まない文字列のテストです。整形しても、文字列が変更されずに返ることを確認します。')
    const plain = givenStepSync('案内を含まない文字列 plain がある', () => 'plain')
    const formatted = whenStepSync('文字列を整形する', () => formatHinted(plain))
    thenStepSync('文字列を変えずに返す', () => {
      expect(formatted).toBe('plain')
    })
  })
})

describe('hintedTextOf', () => {
  it('例外の hintedText が案内の文の場合は、その文を返し、それ以外の場合は undefined を返す', async () => {
    await explains('例外から案内の文を取り出す関数（`hintedTextOf`）のテストです。`hintedText` が案内の文の場合だけその文を返し、数値の配列を持つ例外や、`hintedText` を持たない例外と文字列では `undefined` を返すことを確認します。')
    const inputs = givenStepSync('案内の文を持つ例外と、数値の配列を持つ例外と、hintedText を持たない例外と、文字列がある', () => {
      const text = hinted`${RUN} ${commandHint(['project', 'list'])}`
      return {
        text,
        withHint: Object.assign(new Error('x'), { hintedText: text }),
        withNumbers: Object.assign(new Error('x'), { hintedText: [1] }),
        plain: new Error('x'),
        string: 'x',
      }
    })
    const results = whenStepSync('それぞれから案内の文を取り出す', () => ({
      withHint: hintedTextOf(inputs.withHint),
      withNumbers: hintedTextOf(inputs.withNumbers),
      plain: hintedTextOf(inputs.plain),
      string: hintedTextOf(inputs.string),
    }))
    thenStepSync('案内の文を持つ例外ではその文を返し、ほかは undefined を返す', () => {
      expect(results.withHint).toBe(inputs.text)
      expect(results.withNumbers).toBeUndefined()
      expect(results.plain).toBeUndefined()
      expect(results.string).toBeUndefined()
    })
  })
})

describe('案内の動詞', () => {
  it('RUN_COLON の後ろに、ツール名と入力が続く', async () => {
    await explains('ツールの案内の前に置く定数（`RUN_COLON`）のテストです。`call` の後ろにツール名と入力が続く文になることを確認します。')
    const text = givenStepSync('then の後に RUN_COLON とツールの案内を置いた文がある', () => hinted`then ${RUN_COLON}${commandHint(['pr', 'restack'], { continue: true })}`)
    const formatted = whenStepSync('文を整形する', () => formatHinted(text))
    thenStepSync('call の後ろにツール名と入力が続く文を返す', () => {
      expect(formatted).toBe('then call pr_restack with continue: true')
    })
  })

  it('RUN は、文の中の動詞を call にする', async () => {
    await explains('文の中で動詞になる定数（`RUN`）のテストです。`call` の後ろにツール名が続く文になることを確認します。')
    const text = givenStepSync('文の先頭に RUN とツールの案内を置いた文がある', () => hinted`${RUN} ${commandHint(['pr', 'restack'])} later`)
    const formatted = whenStepSync('文を整形する', () => formatHinted(text))
    thenStepSync('call の後ろにツール名が続く文を返す', () => {
      expect(formatted).toBe('call pr_restack later')
    })
  })

  it('runAgain は、call とツール名と again になる', async () => {
    await explains('再実行を促す案内（`runAgain`）のテストです。`call` の後ろにツール名と `again` が続くことを確認します。')
    const text = givenStepSync('再実行を促す案内を埋め込んだ文がある', () => hinted`push was rejected\n${runAgain(commandHint(['pr', 'restack']))}`)
    const formatted = whenStepSync('文を整形する', () => formatHinted(text))
    thenStepSync('call の後ろにツール名と again が続く文を返す', () => {
      expect(formatted).toBe('push was rejected\ncall pr_restack again')
    })
  })
})
