/**
@module-tag component-integration
*/
// drawio_create のハンドラのコンポーネント統合テスト。ハンドラは deps を内部で組み立てるため、実 fixture・一時ディレクトリ・失敗注入 env で分岐を作る。
// tools/list を通した契約は src/mcp/tests/contract.test.ts が持つ。文面確認の lintText は実物（辞書同梱）を使う。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { copyFixtureTheme } from '../../../../tests/_helpers/theme-fixtures.js'
import { closeMcp, connectMcp, type ConnectedMcp } from '../../tests/_client.js'
import { drawioCreateTool as drawioCreateDefinition } from '../drawio-create.js'
import { CALL, CANCELLED, dataOf, sentenceOf, structuredOf } from './_call.js'
import { ICON_INCLUDED, MINIMAL, useDrawioDirectories } from './_drawio.js'
import { withOutputCheck } from './_output.js'
import { CLEAN, HYPE, HYPE_2, HYPE_3, HYPE_ID, PARITY_RULES, PARITY_TEXT, ruleIdsOf, VIOLATION_MESSAGE_1, VIOLATION_MESSAGE_3, violationsOf } from './_text-rules.js'

testFeature('PV-MCP-DRAWIO_CREATE')

const drawioCreateTool = withOutputCheck(drawioCreateDefinition)

const makeTemporaryDirectory = useDrawioDirectories()

// ブラウザの準備の処理の検証は chromium-guard.test.ts が持つ。
vi.mock('playwright', async () => {
  const { launchablePlaywright } = await import('../../../../tests/_helpers/fake-playwright.js')
  return launchablePlaywright()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// poster 相当: Inter の 52px。既定値では書体だけが外れ、テーマの宣言ではサイズも外れる。
function writePoster(): string {
  const inputPath = path.join(makeTemporaryDirectory(), 'poster.drawio')
  writeFileSync(inputPath, [
    '<mxfile><diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>',
    '<mxCell id="p" vertex="1" parent="1" value="Title" style="text;fontFamily=Inter;fontSize=52;"><mxGeometry width="100" height="40" as="geometry"/></mxCell>',
    '</root></mxGraphModel></diagram></mxfile>',
  ].join(''))
  return inputPath
}

function makeThemeDirectory(): string {
  const directory = path.join(makeTemporaryDirectory(), 'theme')
  copyFixtureTheme('with-declaration', directory)
  return directory
}

describe('drawio_create', () => {
  it('相対パスは実処理を呼ばずに invalid-path で返す', async () => {
    // 存在しない相対パスを渡す。実処理まで進めば input-not-found が返る。invalid-path なら、実行前に弾いている。
    await explains('`drawio_create` の入力パスの検証のテストです。`input_path` に相対パスを指定した場合に、実処理に進まず `invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの input_path を指定した引数がある', () => ({ input_path: 'tests/fixtures/drawio/minimal.drawio' }))
    const result = await whenStep('相対パスの input_path で drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))

    thenStepSync('invalid-path のエラーで、該当する input_path の指定の一覧が返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['input_path=tests/fixtures/drawio/minimal.drawio'])
    })
  })

  it('out_path だけが相対でも弾く', async () => {
    await explains('`drawio_create` の出力先パスの検証のテストです。`input_path` が絶対パスで `out_path` だけが相対パスの場合に、`invalid-path` のエラーを返し、`invalidPaths` に `out_path` の指定が入ることを確認します。')
    const toolArguments = givenStepSync('絶対パスの input_path と相対パスの out_path を指定した引数がある', () => ({ input_path: MINIMAL, out_path: 'out/diagram.drawio.html' }))
    const result = await whenStep('相対パスの out_path で drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))

    thenStepSync('invalid-path のエラーで、該当する out_path の指定が invalidPaths に入る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['out_path=out/diagram.drawio.html'])
    })
  })

  it('out_path 省略時は URL だけを返し、file を持たない', async () => {
    await explains('`drawio_create` の出力先を省略した場合のテストです。`out_path` を省略したときに、`file` を含まず `event`・`theme`・`url` だけを持つ結果を返し、既定のテーマが使われることを確認します。')
    const toolArguments = givenStepSync('out_path を省略した引数がある', () => ({ input_path: MINIMAL }))
    const result = await whenStep('out_path を省略して drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))
    const data = dataOf(result)

    thenStepSync('エラーが無く、結果の項目が event・theme・url だけになる', () => {
      expect(result.isError).toBeUndefined()
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(Object.keys(data).toSorted(compareStrings)).toEqual(['event', 'theme', 'url'])
    })
    thenStepSync('結果が既定のテーマと drawio.url.done の event を持ち、url が diagrams.net を指す', () => {
      expect(data['theme']).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
      expect(data['event']).toBe('drawio.url.done')
      expect(data['url']).toEqual(expect.stringContaining('https://app.diagrams.net/'))
    })
  })

  it('警告のある入力は、成功のまま警告本文を warnings に載せる', async () => {
    await explains('`drawio_create` の警告の扱いのテストです。解決できない `icon://` を含む入力の場合に、エラーにはせず成功のまま、警告の本文を `warnings` に載せ、`1 warnings` を含む文を返すことを確認します。')
    const toolArguments = givenStepSync('解決できない icon:// を含む図の引数がある', () => ({ input_path: ICON_INCLUDED }))
    const result = await whenStep('解決できない icon:// を含む図で drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))
    const structured = structuredOf(result)

    thenStepSync('エラーにならず、成功のまま保たれる', () => {
      // 実行そのものは完了しているので isError を立てない。
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
    })
    thenStepSync('warnings に icon not found の警告が入り、stderr の項目は無く、文に 1 warnings と書かれる', () => {
      expect(structured['warnings']).not.toEqual([])
      expect(dataOf(result)['warnings']).toEqual([expect.stringContaining('icon not found')])
      expect(structured).not.toHaveProperty('stderr')
      expect(sentenceOf(result)).toContain('1 warnings')
    })
  })

  describe('theme', () => {
    it('theme 無しは既定値で書体だけを確かめる（52px は警告にしない）', async () => {
      await explains('`drawio_create` の `theme` を省略した場合の検証のテストです。`theme` を省略すると既定値で書体だけが検証され、52px の文字サイズは警告にならず、警告が 1 件だけ返ることを確認します。')
      const poster = givenStepSync('書体と 52px の文字を含む poster の図がある', () => writePoster())
      const result = await whenStep('theme を省略して poster の図で drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: poster }, CALL))
      thenStepSync('警告が書体の 1 件だけで 52px を含まない', () => {
        expect(structuredOf(result)['warnings']).not.toEqual([])
        expect(dataOf(result)['warnings']).toHaveLength(1)
        expect(String(dataOf(result)['warnings'])).not.toContain('52px')
      })
    })

    it('theme にテーマのパスを渡すと、その宣言で書体とサイズを確かめる', async () => {
      await explains('`drawio_create` の `theme` でテーマのパスを指定した場合のテストです。テーマの宣言で書体と文字サイズの両方が検証され、警告が 2 件になり、結果の `theme` に指定したテーマの名前が入ることを確認します。')
      const themeDirectory = givenStepSync('宣言を持つテーマを一時ディレクトリへ写してある', () => makeThemeDirectory())
      const poster = givenStepSync('書体と 52px の文字を含む poster の図がある', () => writePoster())
      const result = await whenStep('テーマのパスを渡して poster の図で drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: poster, theme: themeDirectory }, CALL))
      thenStepSync('警告が書体とサイズの 2 件になる', () => {
        expect(structuredOf(result)['warnings']).not.toEqual([])
        expect(dataOf(result)['warnings']).toHaveLength(2)
        expect(sentenceOf(result)).toContain('(2 warnings; see warnings)')
        expect(String(dataOf(result)['warnings'])).toContain('52px')
      })
      thenStepSync('結果の theme にテーマの名前が入る', () => {
        expect(dataOf(result)['theme']).toMatchObject({ source: 'option', name: 'slidev-theme-pecotv-test-declared' })
      })
    })

    it('theme の file: に相対パスを渡すと実処理を呼ばずに invalid-option で弾く', async () => {
      await explains('`drawio_create` の `theme` の形式の検証のテストです。`theme` に `file:` つきの相対パスを指定した場合に、実処理に進まず `invalid-option` のエラーを返すことを確認します。')
      const toolArguments = givenStepSync('file: つきの相対パスの theme を指定した引数がある', () => ({ input_path: MINIMAL, theme: 'file:relative/theme' }))
      const result = await whenStep('file: つきの相対パスの theme で drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))
      thenStepSync('invalid-option のエラーが返る', () => {
        expect(result.isError).toBe(true)
        expect(structuredOf(result)).toMatchObject({ event: 'drawio.url.error', kind: 'invalid-option' })
      })
    })

    it('theme のパスが相対なら弾く（MCP サーバの作業ディレクトリは呼び出し元と異なる）', async () => {
      await explains('`drawio_create` の `theme` のパスの検証のテストです。MCP サーバの作業ディレクトリは呼び出し元と異なるため、相対パスを指定した場合に `invalid-option` のエラーを返すことを確認します。')
      const toolArguments = givenStepSync('相対パスの theme を指定した引数がある', () => ({ input_path: MINIMAL, theme: 'relative/theme' }))
      const result = await whenStep('相対パスの theme で drawio_create を呼ぶ', async () => drawioCreateTool.handler(toolArguments, CALL))
      thenStepSync('invalid-option のエラーが返る', () => {
        expect(structuredOf(result)).toMatchObject({ event: 'drawio.url.error', kind: 'invalid-option' })
      })
    })

    it('解けないテーマは invalid-theme で返す', async () => {
      await explains('`drawio_create` のテーマの解決のテストです。テーマの宣言を持たない空のディレクトリを `theme` で指定した場合に、`invalid-theme` のエラーを返すことを確認します。')
      const empty = givenStepSync('宣言を持たない空のディレクトリを用意してある', () => makeTemporaryDirectory())
      const result = await whenStep('空のディレクトリを theme に渡して drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: MINIMAL, theme: empty }, CALL))
      thenStepSync('invalid-theme のエラーが返る', () => {
        expect(structuredOf(result)).toMatchObject({ event: 'drawio.url.error', kind: 'invalid-theme' })
      })
    })
  })

  it('png:false 指定の out_path は表示用 HTML だけを file に載せ、png を持たない', async () => {
    await explains('`drawio_create` の PNG を出力しない指定のテストです。`png: false` と `out_path` を指定した場合に、表示用の HTML だけが書き出され、結果の `file` にそのパスが入り、`png` を含まないことを確認します。')
    const outPath = givenStepSync('HTML の出力先がある', () => path.join(makeTemporaryDirectory(), 'out.drawio.html'))
    const result = await whenStep('png: false と out_path を指定して drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: MINIMAL, out_path: outPath, png: false }, CALL))

    thenStepSync('結果の項目が file と theme だけで png を含まない', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(structuredOf(result)['file']).toBe(outPath)
      expect(dataOf(result)).toEqual({ event: 'drawio.url.done', file: outPath, theme: { source: 'default', fonts: { body: ['sans-serif'] } } })
    })
    thenStepSync('書き出した HTML が doctype で始まり、diagrams.net へのリンクを含む', () => {
      const written = readFileSync(outPath, 'utf8')
      expect(written.startsWith('<!doctype html>\n')).toBe(true)
      expect(written).toContain('<a id="target" href="https://app.diagrams.net/')
    })
    thenStepSync('文に HTML の書き出しと出力先が入る', () => {
      expect(sentenceOf(result)).toContain('wrote drawio viewer HTML')
      expect(sentenceOf(result)).toContain(outPath)
    })
  })

  it('PNG 生成が失敗しても表示用 HTML は残り、png:null / pngFailed:true になる', async () => {
    // 実 Chromium を起こさずに PNG 失敗ルートへ入るための失敗注入。
    await explains('`drawio_create` の PNG の生成に失敗した場合のテストです。`PECOTV_FORCE_PNG_FAIL=1` を指定すると、表示用の HTML は書き出され、`png` が `null`、`pngFailed` が `true` になり、警告が載ることを確認します。')
    const { directory, outPath } = givenStepSync('PNG を強制的に失敗させ、出力先を決めてある', () => {
      vi.stubEnv('PECOTV_FORCE_PNG_FAIL', '1')
      const directory = makeTemporaryDirectory()
      return { directory, outPath: path.join(directory, 'out.drawio.html') }
    })
    const result = await whenStep('PNG の失敗する状態で drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: MINIMAL, out_path: outPath }, CALL))
    const structured = structuredOf(result)

    thenStepSync('成功のまま警告があり、HTML のパスが返る', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(structured['warnings']).not.toEqual([])
      expect(structured['file']).toBe(outPath)
    })
    thenStepSync('PNG が書き出されていない', () => {
      // 生成できなかった PNG は png に載せない。
      expect(existsSync(path.join(directory, 'out.drawio.png'))).toBe(false)
    })
    thenStepSync('結果の png が null になり、pngFailed が true になる', () => {
      expect(dataOf(result)).toEqual({
        event: 'drawio.url.done',
        file: outPath,
        // eslint-disable-next-line unicorn/no-null -- CLI の --json と同形性を保つため PNG 失敗時は null を pin する
        png: null,
        pngFailed: true,
        warnings: [expect.stringContaining('PNG export failed')],
        theme: { source: 'default', fonts: { body: ['sans-serif'] } },
      })
    })
  })
})

function diagram(cells: string): string {
  return `<mxfile><diagram id="d" name="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`
}

function placeDiagram(cells: string): { input: string, out: string } {
  const directory = makeTemporaryDirectory()
  const input = path.join(directory, 'd.drawio')
  writeFileSync(input, diagram(cells), 'utf8')
  return { input, out: path.join(directory, 'd.drawio.html') }
}

function callDrawio(input: string, out: string): Promise<CallToolResult> {
  return drawioCreateTool.handler({ input_path: input, out_path: out, png: false }, CALL)
}

describe('drawio_create の文面確認', () => {
  afterEach(() => {
    vi.doUnmock('@pecot/text-rules')
    vi.resetModules()
  })

  it('違反のあるラベルが 1 件の場合は、text-violation で失敗し、ファイルを書き出さない', async () => {
    await explains('文章規則に違反するラベルが 1 件ある図を、`drawio_create` で変換する場合のテストです。`text-violation` の失敗になり、違反の項目、規則名、文が返され、出力のファイルが作成されないことを確認します。')
    const { input, out } = givenStepSync('違反のあるラベルを 1 件持つ図を置いてある', () => placeDiagram(`<mxCell id="n1" value="${HYPE}" vertex="1" parent="1"/>`))

    const result = await whenStep('drawio_create で違反のある図を変換する', async () => await callDrawio(input, out))

    thenStepSync('text-violation の失敗になり、文面とイベントが返る', () => {
      const structured = structuredOf(result)
      expect(result.isError).toBe(true)
      expect(structured['kind']).toBe('text-violation')
      expect(sentenceOf(result)).toContain(VIOLATION_MESSAGE_1)
      expect(dataOf(result)['event']).toBe('drawio.url.error')
      expect(structuredOf(result)['kind']).toBe('text-violation')
    })
    thenStepSync('違反の項目・規則名・文が 1 件だけ返る', () => {
      const [violation, ...rest] = violationsOf(result)
      expect(rest).toStrictEqual([])
      expect(violation).toMatchObject({ item: 'mxCell id="n1"', ruleId: HYPE_ID, text: HYPE })
      expect(typeof violation?.['message']).toBe('string')
    })
    thenStepSync('出力のファイルが作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('違反のあるラベルが 3 件（value、object の label、html=1 の value）の場合は、すべてを返し、違反のないセルは含めない', async () => {
    await explains('3 種類の書き方で違反のあるラベルと、違反のないラベルを含む図を、`drawio_create` で変換する場合のテストです。違反のある 3 件だけが返され、違反のないセルは含まれず、出力のファイルが作成されないことを確認します。')
    const { input, out } = givenStepSync('3 種類の書き方の違反ラベルと違反の無いラベルを持つ図を置いてある', () => placeDiagram(
      `<mxCell id="n1" value="${HYPE}" vertex="1" parent="1"/>`
      + `<object id="n2" label="${HYPE_2}"><mxCell vertex="1" parent="1"/></object>`
      + `<mxCell id="n3" value="&lt;b&gt;${HYPE_3}&lt;/b&gt;" style="html=1;" vertex="1" parent="1"/>`
      + `<mxCell id="n4" value="${CLEAN}" vertex="1" parent="1"/>`,
    ))

    const result = await whenStep('drawio_create で図を変換する', async () => await callDrawio(input, out))

    thenStepSync('違反のある 3 件だけが返る', () => {
      expect(sentenceOf(result)).toContain(VIOLATION_MESSAGE_3)
      expect(violationsOf(result).map(v => [v['item'], v['ruleId'], v['text']])).toStrictEqual([
        ['mxCell id="n1"', HYPE_ID, HYPE],
        ['mxCell id="n2"', HYPE_ID, HYPE_2],
        ['mxCell id="n3"', HYPE_ID, HYPE_3],
      ])
    })
    thenStepSync('出力のファイルが作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('違反がない場合は、これまでどおり表示用の HTML を書き出す', async () => {
    await explains('文章規則に違反するラベルがない図を、`drawio_create` で変換する場合のテストです。失敗の `kind` が含まれず、出力の HTML ファイルが作成されることを確認します。')
    const { input, out } = givenStepSync('違反の無いラベルを持つ図を置いてある', () => placeDiagram(`<mxCell id="n1" value="${CLEAN}" vertex="1" parent="1"/>`))

    const result = await whenStep('drawio_create で違反の無い図を変換する', async () => await callDrawio(input, out))

    thenStepSync('失敗の kind が無く、HTML が書き出される', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(existsSync(out)).toBe(true)
    })
  })

  it('文章規則の確認自体が失敗した場合は、text-lint-failed で失敗し、ファイルを書き出さない', async () => {
    await explains('文章規則の確認が失敗する場合の、`drawio_create` のテストです。`text-lint-failed` の失敗になり、`detail` に失敗の原因が含まれ、`violations` を含まず、出力のファイルが作成されないことを確認します。')
    givenStepSync('lintText が失敗する差し替えを用意してある', () => {
      vi.doMock('@pecot/text-rules', () => ({
        lintText: () => Promise.reject(new Error('辞書を読めません')),
      }))
    })
    const { input, out } = givenStepSync('違反の無いラベルを持つ図を置いてある', () => placeDiagram(`<mxCell id="n1" value="${CLEAN}" vertex="1" parent="1"/>`))

    const result = await whenStep('文面確認が失敗する状態で drawio_create を呼ぶ', async () => await callDrawio(input, out))

    thenStepSync('text-lint-failed の失敗と原因と、violations が無い', () => {
      expect(structuredOf(result)['kind']).toBe('text-lint-failed')
      expect(String(dataOf(result)['detail'])).toContain('辞書を読めません')
      expect(dataOf(result)['violations']).toBeUndefined()
    })
    thenStepSync('出力のファイルが作られない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })
})

describe('止める場所ごとの規則名の一致', () => {
  it('drawio_create に禁止文を渡すと、ほかの止める場所と同じ 3 つの規則名を返す', async () => {
    await explains('禁止された表現を含むラベルの図を、`drawio_create` に渡した場合のテストです。返された違反の規則名が、ほかの確認の場所と同じ 3 つになることを確認します。')
    const { input, out } = givenStepSync('禁止された表現のラベルを持つ図を置いてある', () => placeDiagram(`<mxCell id="n1" value="${PARITY_TEXT}" vertex="1" parent="1"/>`))

    const result = await whenStep('drawio_create で図を変換する', async () => await callDrawio(input, out))

    thenStepSync('違反の規則名の集合が 3 つの規則名と一致する', () => {
      expect(ruleIdsOf(violationsOf(result))).toStrictEqual(PARITY_RULES)
    })
  })
})

describe('取り消し済みの呼び出し', () => {
  it('drawio_create の呼び出しが取り消されていると、ファイルを作成しない', async () => {
    await explains('`drawio_create` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。')
    const output = givenStepSync('有効な入力と、まだ存在しない出力先がある', () => {
      return path.join(makeTemporaryDirectory(), 'flow.drawio.html')
    })

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', async () => await drawioCreateDefinition.handler({ input_path: MINIMAL, out_path: output, png: false }, CANCELLED))

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })
})

describe('MCP ツール (tools/list)', () => {
  let connected: ConnectedMcp
  let convertedPath = ''

  beforeAll(async () => {
    connected = await connectMcp([drawioCreateDefinition])
  })

  // 実行ホストが WSL でも `C:\` 実体へ書かないよう mount root を差し替える。
  beforeEach(() => {
    const mountRoot = makeTemporaryDirectory()
    convertedPath = path.join(mountRoot, 'c', 'pecotv-1094', 'missing')
    mkdirSync(convertedPath, { recursive: true })
    vi.stubEnv('PECOTV_WSL_MOUNT_ROOT', mountRoot)
  })

  afterAll(async () => {
    await closeMcp(connected)
  })

  it('drawio_create の out_path に Windows 形式のパスを指定すると、変換後のパスに出力し、file に変換後のパスを返す', async () => {
    // Chromium が要らない設定 (png: false) で、out_path が下流で使われることまで見る。
    await explains('`drawio_create` の出力先（`out_path`）に Windows 形式のパスを指定した場合のテストです。変換後のパスの配下に出力され、応答の `file` に変換後のパスが含まれることを確認します。')
    const { inputPath, windowsOutPath, expectedOutPath } = givenStepSync('変換元の図と、Windows 形式の出力先と、変換後の出力先がある', () => ({
      inputPath: MINIMAL,
      windowsOutPath: String.raw`C:\pecotv-1094\missing\diagram.drawio.html`,
      expectedOutPath: path.join(convertedPath, 'diagram.drawio.html'),
    }))

    const response = await whenStep('out_path に Windows 形式のパスを指定して drawio_create を呼ぶ', async () => connected.client.callTool({
      name: 'drawio_create',
      arguments: { input_path: inputPath, out_path: windowsOutPath, png: false },
    }))
    const structured = whenStepSync('応答から structuredContent を取り出す', () => structuredOf(response))

    thenStepSync('失敗の kind が無く、file が変換後のパスになる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(structured['file']).toBe(expectedOutPath)
    })
  })
})
