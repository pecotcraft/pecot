// commands/drawio/url.ts の integration test。
// DI override で readFile をスタブし、view/edit、output の有無、エラー時の出力をカバーする。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { writeFile as fsWriteFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DrawioUrlRuntimeError,
  DrawioUrlUsageError,
  drawioUrlDefaultDependencies,
  errorData,
  executeDrawioUrl,
  runDrawioUrl,
} from '../../../src/commands/drawio/url.js'
import type { LintText } from '../../../src/domain/_shared/text-check.js'
import { defaultLintText } from '../../../src/infra/text-lint.js'
import { resolvePluginRoot } from '../../../src/infra/_shared/plugin-root.js'
import { attachFile, readOutput } from '../../_helpers/attach.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { verifies } from '../../_helpers/verifies.js'
import { makeStream } from '../../_helpers/talk-directory.js'
import type { CapturedStream } from '../../_helpers/talk-directory.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

const failingLintText: LintText = () => Promise.reject(new Error('辞書を読めません'))

// 違反文を literal で持たない。語を分けて組み立てる。
const HYPE = ['ゲーム', 'チェンジャー', 'となる基盤です。'].join('')

const HERE = import.meta.dirname
const PLUGIN_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const FIXTURES = path.resolve(HERE, '..', '..', 'fixtures', 'drawio')
const MINIMAL_FIXTURE = path.join(FIXTURES, 'minimal.drawio')
const ICON_INCLUDED_FIXTURE = path.join(FIXTURES, 'icon-included.drawio')
// 未解決 icon 2 種（うち 1 種は 2 つの mxCell から参照）。警告の dedupe 粒度を pin する。
const ICON_UNRESOLVED_MULTI_FIXTURE = path.join(FIXTURES, 'icon-unresolved-multi.drawio')
// 生成 URL が 8,000 文字超になる大型 fixture（長大 URL の欠損検知用）。icon:// 13 件を含む。
// スキルの samples は見た目の規範で入れ替わるため、サイズ条件はテスト専用 fixture で担保する。
const LONG_URL_FIXTURE = path.join(FIXTURES, 'long-url.drawio')

const META_REFRESH_REGEX = /<meta http-equiv="refresh" content="0;url=([^"]*)">/
const TARGET_ANCHOR_REGEX = /<a id="target" href="([^"]*)">/

/**
表示用 HTML が URL を持つ 2 箇所（meta refresh / 可視リンク）から URL を取り出し、
HTML 属性エスケープを戻す。長大 URL の途中欠損はここで byte 比較して検出する。
*/
function extractUrls(html: string): readonly [string, string] {
  const meta = META_REFRESH_REGEX.exec(html)?.[1]
  const anchor = TARGET_ANCHOR_REGEX.exec(html)?.[1]
  if (meta === undefined || anchor === undefined) {
    throw new Error('表示用 HTML から URL を取り出せません')
  }
  return [unescapeHtmlAttribute(meta), unescapeHtmlAttribute(anchor)]
}

function unescapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- write を持つ stub
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream として narrowing
  return captured as unknown as NodeJS.WritableStream
}

function buildDependencies(overrides: Partial<{
  readonly readFile: (filePath: string) => Promise<string>
  readonly writeFile: (filePath: string, content: string) => Promise<void>
  readonly capturePng: (xmlString: string, outputPath: string, fonts: readonly string[]) => Promise<void>
  readonly lintText: LintText
  readonly stdout: NodeJS.WritableStream
  readonly stderr: NodeJS.WritableStream
  readonly pluginRoot: string
}> = {}): ReturnType<typeof drawioUrlDefaultDependencies> {
  return {
    pluginRoot: overrides.pluginRoot ?? PLUGIN_ROOT,
    stdout: overrides.stdout ?? asStream(makeStream()),
    stderr: overrides.stderr ?? asStream(makeStream()),
    readFile: overrides.readFile ?? ((filePath: string) => Promise.resolve(readFileSync(filePath, 'utf8'))),
    writeFile: overrides.writeFile ?? ((filePath: string, content: string) => fsWriteFile(filePath, content, 'utf8')),
    capturePng: overrides.capturePng ?? (() => Promise.resolve()),
    lintText: overrides.lintText ?? defaultLintText,
    now: () => 0,
  }
}

describe('runDrawioUrl', () => {
  it('最小の図から、`view` の URL を生成する', async () => {
    await explains('`runDrawioUrl` の URL の生成のテストです。最小の図を `view` で渡した場合に、`https://app.diagrams.net/?viewbox=` で始まる URL を返し、URL に `#R` が含まれることを確認します。')
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('最小の図を view で URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('URL は app.diagrams.net の viewbox で始まり #R を含み、mode は view で、入力ファイルは入力と一致する', () => {
      expect(summary.url.startsWith('https://app.diagrams.net/?viewbox=')).toBe(true)
      expect(summary.url).toContain('#R')
      expect(summary.mode).toBe('view')
      expect(summary.inputFile).toBe(MINIMAL_FIXTURE)
    })
  })

  it('`mode` が `view` でも `edit` でも、同じ URL を返す', async () => {
    await explains('`runDrawioUrl` の `mode` のテストです。同じ図を `view` と `edit` で渡した場合に、どちらも同じ URL を返すことを確認します。')
    const fixture = givenStepSync('最小の図がある', () => MINIMAL_FIXTURE)
    const urls = await whenStep('同じ図を view と edit で URL にする', async () => ({
      view: await runDrawioUrl(fixture, { mode: 'view', png: true }, buildDependencies()),
      edit: await runDrawioUrl(fixture, { mode: 'edit', png: true }, buildDependencies()),
    }))
    thenStepSync('view と edit の URL が一致する', () => {
      expect(urls.view.url).toBe(urls.edit.url)
    })
  })

  it('入力ファイルが存在しなければ、`input-not-found` の `DrawioUrlRuntimeError` を投げる', async () => {
    await explains('`runDrawioUrl` の入力の検証のテストです。存在しない入力ファイルを渡した場合に、`DrawioUrlRuntimeError` の例外が発生することを確認します。')
    const missing = givenStepSync('存在しない入力ファイルのパスがある', () => '/nonexistent/path/file.drawio')
    const rejected = await whenStep('存在しない入力を URL にして、失敗の理由を受け取る', async () => await rejectionOf(runDrawioUrl(
      missing,
      { mode: 'view', png: true },
      buildDependencies(),
    )))
    thenStepSync('DrawioUrlRuntimeError の例外が発生する', () => {
      expect(rejected).toBeInstanceOf(DrawioUrlRuntimeError)
    })
  })

  it('HTML の警告は標準エラー出力へ出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の HTML の警告のテストです。対応しない `<font>` の属性を含む図を渡した場合に、標準エラー出力へ警告を表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({
      stderr: asStream(stderr),
      // 警告を発生させる XML をスタブ経由で渡す
      readFile: () => Promise.resolve(`<root><mxCell id="x" style="fontFamily=sans-serif;" value="&lt;font weight=&quot;bold&quot;&gt;X&lt;/font&gt;"/></root>`),
    })] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('対応しない font の属性を含む図を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('標準エラー出力へ font 属性の警告が出て、warningCount が 1 になる', () => {
      expect(stderr.chunks.join('')).toContain('unsupported <font> attribute')
      expect(summary.warningCount).toBe(1)
    })
  })

  it('`whiteSpace=wrap` がない図は、標準エラー出力へ警告を出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の折り返しの警告のテストです。`whiteSpace=wrap` を持たないセルを含む図の場合に、標準エラー出力へそのセルの `id` を含む警告を表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const wrapMissingXml = `<root><mxCell id="cellA" vertex="1" style="rounded=1;fillColor=#fff;fontFamily=sans-serif;" value="日本語テキスト"/></root>`
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({
      stderr: asStream(stderr),
      readFile: () => Promise.resolve(wrapMissingXml),
    })] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('whiteSpace=wrap の無いセルを含む図を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('標準エラー出力へ whiteSpace=wrap とセルの id が出て、warningCount が 1 になる', () => {
      expect(stderr.chunks.join('')).toContain('whiteSpace=wrap')
      expect(stderr.chunks.join('')).toContain('mxCell id=cellA')
      expect(summary.warningCount).toBe(1)
    })
  })

  it('`whiteSpace=wrap` がある図は、折り返しの警告を出さない', async () => {
    await explains('`runDrawioUrl` の折り返しの警告のテストです。`whiteSpace=wrap` を持つセルだけの図の場合に、標準エラー出力へ警告を表示せず、`warningCount` が 0 になることを確認します。')
    const stderr = makeStream('stderr')
    const wrapPresentXml = `<root><mxCell id="cellA" vertex="1" style="rounded=1;whiteSpace=wrap;fillColor=#fff;fontFamily=sans-serif;" value="日本語テキスト"/></root>`
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({
      stderr: asStream(stderr),
      readFile: () => Promise.resolve(wrapPresentXml),
    })] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('whiteSpace=wrap を持つセルだけの図を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('折り返しの警告が無く warningCount が 0 になる', () => {
      expect(stderr.chunks.join('')).not.toContain('whiteSpace=wrap')
      expect(summary.warningCount).toBe(0)
    })
  })

  it('`icon` が見つからない場合は、標準エラー出力へ警告を出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の `icon://` の警告のテストです。見つからない `icon://` を含む図の場合に、標準エラー出力へ `icon not found` の警告を 1 件表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await givenStep('見つからない icon:// を含む図を URL にする', async () => await runDrawioUrl(
      ICON_INCLUDED_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    const stderrText = whenStepSync('標準エラー出力の内容を取り出す', () => stderr.chunks.join(''))
    thenStepSync('icon not found の警告が 1 件あり warningCount が 1 になる', () => {
      expect(stderrText.match(/icon not found/g)).toHaveLength(1)
      expect(summary.warningCount).toBe(1)
    })
  })

  it('解決できない `icon` の警告は、アイコン 1 種類につき 1 件にまとめる', async () => {
    await explains('`runDrawioUrl` の `icon://` の警告のテストです。解決できない `icon://` を複数含む図の場合に、同じ種類は 1 件にまとめ、警告が 2 件で `warningCount` も 2 になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await givenStep('解決できない icon:// を複数含む図を URL にする', async () => await runDrawioUrl(
      ICON_UNRESOLVED_MULTI_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    const stderrText = whenStepSync('標準エラー出力の内容を取り出す', () => stderr.chunks.join(''))
    thenStepSync('警告が種類ごとの 2 件で warningCount が 2 になる', () => {
      expect(stderrText.match(/icon not found/g)).toHaveLength(2)
      expect(summary.warningCount).toBe(2)
    })
  })

  it('警告がない場合は、`warningCount` が 0 になる', async () => {
    await explains('`runDrawioUrl` の警告の件数のテストです。警告のない最小の図の場合に、`warningCount` が 0 になることを確認します。')
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('警告のない最小の図を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('warningCount が 0 になる', () => {
      expect(summary.warningCount).toBe(0)
    })
  })
})

const WARN_XML = `<root><mxCell id="x" style="fontFamily=sans-serif;" value="&lt;font weight=&quot;bold&quot;&gt;X&lt;/font&gt;"/></root>`
const WRAP_MISSING_XML = `<root><mxCell id="cellA" vertex="1" style="rounded=1;fillColor=#fff;fontFamily=sans-serif;" value="日本語テキスト"/></root>`

function violatingDrawio(): string {
  return `<mxfile><diagram id="d" name="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="${HYPE}" vertex="1" parent="1"/></root></mxGraphModel></diagram></mxfile>`
}

type CapturePng = (xmlString: string, outputPath: string, fonts: readonly string[]) => Promise<void>

function pngSpy(implementation: CapturePng = () => Promise.resolve()): ReturnType<typeof vi.fn<CapturePng>> {
  return vi.fn<CapturePng>(implementation)
}

describe('executeDrawioUrl', () => {
  // 各ケースで一時ディレクトリを作って後始末する
  let workDirectory = ''

  afterEach(() => {
    if (workDirectory === '') {
      return
    }

    rmSync(workDirectory, { recursive: true, force: true })
    workDirectory = ''
  })

  function temporaryWorkDirectory(): string {
    workDirectory = mkdtempSync(path.join(tmpdir(), 'drawio-url-test-'))
    return workDirectory
  }

  describe('output なし', () => {
    it('data に drawio.url.done と URL を載せ、ファイルを書かず、警告 0 で終える', async () => {
      await explains('`drawio url` コマンドの成功時の結果のテストです。URL の表示だけを行う場合に、`drawio.url.done` のイベントへ URL が含まれ、ファイルは書き出さず、警告が 0 件であることを確認します。')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('出力先を指定せず最小の図の URL を求める', async () => await executeDrawioUrl(...input))
      thenStepSync('done のイベントの URL は結果の URL と一致し、成果物と出力先は無い', () => {
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 0 })
        expect(execution.data['url']).toBe(execution.url)
        expect(execution.url.startsWith('https://app.diagrams.net/')).toBe(true)
        expect(execution.artifacts).toStrictEqual([])
        expect(execution.outputFile).toBeUndefined()
      })
    })

    it('mode edit でも成功し、view と同じ URL を返す', async () => {
      await explains('`drawio url` コマンドの `mode` のテストです。`mode` に `edit` を指定した場合に、成功し、`view` と同じ URL を返すことを確認します。')
      const fixture = givenStepSync('最小の図がある', () => MINIMAL_FIXTURE)
      const executions = await whenStep('同じ図を view と edit で実行する', async () => ({
        view: await executeDrawioUrl(fixture, { mode: 'view', png: true }, buildDependencies()),
        edit: await executeDrawioUrl(fixture, { mode: 'edit', png: true }, buildDependencies()),
      }))
      thenStepSync('edit の URL が view と一致する', () => {
        expect(executions.edit.url).toBe(executions.view.url)
      })
    })

    it('capturePng を呼ばない (PNG は output の兄弟ファイルなので抑止)', async () => {
      await explains('`drawio url` コマンドの PNG の撮影のテストです。出力先を指定せずに実行した場合は、PNG が出力先の兄弟のファイルになるため、`capturePng` を呼び出さないことを確認します。')
      const capturePng = givenStepSync('PNG の撮影のテストダブルがある', () => pngSpy())
      await whenStep('出力先を指定せず PNG ありで実行する', async () => {
        await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({ capturePng }))
      })
      thenStepSync('capturePng が呼ばれていない', () => {
        expect(capturePng).not.toHaveBeenCalled()
      })
    })
  })

  describe('失敗', () => {
    it('入力ファイル不存在は input-not-found の errorData になる', async () => {
      await explains('`drawio url` コマンドの入力ファイルの検証のテストです。存在しない入力ファイルを指定した場合に、エラーのイベントの理由が `input-not-found` になることを確認します。')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => ['/no/such/file.drawio', { mode: 'view', png: true }, buildDependencies()] satisfies Parameters<typeof executeDrawioUrl>)
      const failure = await whenStep('存在しない入力で実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(...input)))
      thenStepSync('エラーのイベントの理由が input-not-found になる', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'input-not-found' })
      })
    })

    it('文面の違反は text-violation と violations の全件を errorData に載せ、HTML を書かない', async () => {
      await explains('`drawio url` コマンドの文面の検証のテストです。文面の規則に違反する図の場合は、理由が `text-violation` のエラーのイベントへ違反をすべて含め、HTML を書き出さないことを確認します。')
      const directory = temporaryWorkDirectory()
      const input = path.join(directory, 'd.drawio')
      const output = path.join(directory, 'd.drawio.html')
      await givenStep('文面の規則に違反する図が置かれている', async () => {
        await fsWriteFile(input, violatingDrawio(), 'utf8')
      })

      const failure = await whenStep('違反する図を HTML に書き出して実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(input, { mode: 'view', png: false, output }, buildDependencies())))

      thenStepSync('エラーのイベントが text-violation の理由と違反の全件を返す', () => {
        const data = errorData(failure)
        expect(data).toMatchObject({ event: 'drawio.url.error', reason: 'text-violation' })
        expect(data['violations']).toMatchObject([{ item: 'mxCell id="n1"', ruleId: 'no-ai-hype-expressions', text: HYPE }])
        expect(String(data['detail'])).toContain('mxCell id="n1"')
        expect(String(data['detail'])).toContain('1 text violation(s)')
      })
      thenStepSync('HTML が書き出されていない', () => {
        expect(existsSync(output)).toBe(false)
      })
    })

    it('判定器が失敗したら text-lint-failed になり、HTML を書かない', async () => {
      await explains('`drawio url` コマンドの文面の検証の失敗のテストです。判定器が失敗した場合は、エラーのイベントの理由が `text-lint-failed` になり、HTML を書き出さないことを確認します。')
      const directory = temporaryWorkDirectory()
      const input = path.join(directory, 'd.drawio')
      const output = path.join(directory, 'd.drawio.html')
      await givenStep('文面の規則に違反する図が置かれている', async () => {
        await fsWriteFile(input, violatingDrawio(), 'utf8')
      })

      const failure = await whenStep('判定器が失敗する状態で HTML に書き出し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(input, { mode: 'view', png: false, output }, { ...buildDependencies(), lintText: failingLintText })))

      thenStepSync('エラーのイベントの理由が text-lint-failed で、HTML が無い', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'text-lint-failed' })
        expect(existsSync(output)).toBe(false)
      })
    })

    it('書き込み不能な path は output-write-failed になる', async () => {
      await explains('`drawio url` コマンドの出力先の検証のテストです。書き込みできないパスを `output` へ指定した場合は、エラーのイベントの理由が `output-write-failed` になることを確認します。')
      const badPath = path.join(temporaryWorkDirectory(), 'nonexistent-dir', 'out.drawio.html')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: false, output: badPath }, buildDependencies()] satisfies Parameters<typeof executeDrawioUrl>)
      const failure = await whenStep('書き込めないパスを output にして実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(...input)))
      thenStepSync('エラーのイベントの理由が output-write-failed になる', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'output-write-failed' })
      })
    })
  })

  describe('警告', () => {
    it('警告ありの XML は warningCount と data.warnings が 1 で、stderr に warning を出し、URL は返す', async () => {
      await explains('`drawio url` コマンドの警告のテストです。警告の対象になる XML の場合に、警告が 1 件になり、標準エラー出力へ `warning:` を表示し、URL は返すことを確認します。')
      const stderr = makeStream('stderr')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(WARN_XML) })] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('警告の対象になる XML で実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('警告は 1 件で、done のイベントにも 1 件と記録され、URL は返り、標準エラー出力に警告が出る', () => {
        expect(execution.warningCount).toBe(1)
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 1 })
        expect(execution.url.startsWith('https://app.diagrams.net/')).toBe(true)
        expect(stderr.chunks.join('')).toContain('warning:')
      })
    })

    it('警告ありの XML でも output にはファイルを書き出す', async () => {
      await explains('`drawio url` コマンドの警告と書き出しのテストです。警告の対象になる XML でも `output` を指定した場合に、ファイルを書き出し、警告が 1 件になることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const execution = await givenStep('警告の対象とする XML が output に書き出されている', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true, output: outPath },
        buildDependencies({ readFile: () => Promise.resolve(WARN_XML) }),
      ))
      const written = whenStepSync('書き出した HTML を読む', () => readOutput(outPath))
      thenStepSync('HTML の 2 か所に app.diagrams.net の URL が入り、警告が 1 件になる', () => {
        for (const url of extractUrls(written)) {
          expect(url.startsWith('https://app.diagrams.net/')).toBe(true)
        }
        expect(execution.warningCount).toBe(1)
      })
    })

    it('whiteSpace=wrap 抜け XML は warningCount が 1 で、stderr に whiteSpace=wrap の warning を出す', async () => {
      await explains('`drawio url` コマンドの `whiteSpace=wrap` の検証のテストです。`whiteSpace=wrap` が指定されていない XML の場合は、警告が 1 件になり、標準エラー出力へ該当の警告を表示することを確認します。')
      const stderr = makeStream('stderr')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(WRAP_MISSING_XML) })] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('whiteSpace=wrap の無い XML で実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('警告は 1 件で、標準エラー出力に whiteSpace=wrap の警告が出る', () => {
        expect(execution.warningCount).toBe(1)
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 1 })
        expect(stderr.chunks.join('')).toContain('warning:')
        expect(stderr.chunks.join('')).toContain('whiteSpace=wrap')
      })
    })

    it('警告無しでも warnings: 0 が data に常時含まれる', async () => {
      await explains('`drawio url` コマンドの警告の件数のテストです。警告がない場合でも、結果のイベントに `warnings: 0` が含まれることを確認します。')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('警告のない最小の図で実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('data の warnings と warningCount が 0 になる', () => {
        expect(execution.data['warnings']).toBe(0)
        expect(execution.warningCount).toBe(0)
      })
    })
  })

  describe('output', () => {
    it('指定時は data に {event,file} (url キーなし) を載せ、stdout は空、ファイルは表示用 HTML', async () => {
      await explains('`drawio url` コマンドの `output` のテストです。`output` を指定した場合に、結果のイベントへ `file` を含めて `url` は含めず、標準出力は空で、書き出したファイルが表示用の HTML になることを確認します。')
      const { outPath, stdout } = givenStepSync('出力先のパスと標準出力のスタブがある', () => ({
        outPath: path.join(temporaryWorkDirectory(), 'out.drawio.html'),
        stdout: makeStream('stdout'),
      }))
      const execution = await whenStep('output を指定して実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ stdout: asStream(stdout) })))
      thenStepSync('標準出力が空で、結果のイベントが file だけを持つ', () => {
        expect(stdout.chunks.join('')).toBe('')
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', file: outPath })
        expect(Object.hasOwn(execution.data, 'url')).toBe(false)
        expect(execution.outputFile).toBe(outPath)
      })
      thenStepSync('書き出した HTML が doctype で始まり、URL が view の URL で、末尾が改行 1 つで CR を含まない', () => {
        const written = readOutput(outPath)
        expect(written.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n')).toBe(true)
        for (const url of extractUrls(written)) {
          expect(url.startsWith('https://app.diagrams.net/?viewbox=')).toBe(true)
        }
        expect(written.endsWith('</html>\n')).toBe(true)
        expect(written).not.toContain('\r')
      })
    })

    it.each([
      { label: '.html でない拡張子', fileName: 'out.txt' },
      // 旧規約 (.url = InternetShortcut) の呼び出しが警告なしに通ると、中身が HTML の
      // ファイルに .url が付いたまま配布される。名指しで弾くことを pin する。
      { label: '旧規約の *.drawio.url', fileName: 'out.drawio.url' },
      { label: '拡張子なし', fileName: 'foo' },
    ])('output が $label なら invalid-output-extension で弾き、ファイルを書き出さない', async ({ fileName }) => {
      await explains('`drawio url` コマンドの出力先の拡張子の検証のテストです。`output` が `.html` 以外の場合は、`DrawioUrlUsageError` が発生し、理由が `invalid-output-extension` になり、ファイルは書き出さないことを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), fileName)
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies()] satisfies Parameters<typeof executeDrawioUrl>)
      const failure = await whenStep('.html でない output で実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(...input)))
      thenStepSync('DrawioUrlUsageError で、理由は invalid-output-extension、詳細は .html を案内し、ファイルは作られない', () => {
        expect(failure).toBeInstanceOf(DrawioUrlUsageError)
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'invalid-output-extension' })
        expect(String(errorData(failure)['detail'])).toContain('.html')
        expect(existsSync(outPath)).toBe(false)
      })
    })

    it('output の拡張子が .html なら警告は出ない', async () => {
      await explains('`drawio url` コマンドの出力先の拡張子のテストです。`output` の拡張子が `.html` の場合に、警告を表示せず、警告が 0 件であることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const stderr = makeStream('stderr')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies({ stderr: asStream(stderr) })] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('.html の output で実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('標準エラー出力に警告が無く warningCount が 0 になる', () => {
        expect(stderr.chunks.join('')).not.toContain('warning:')
        expect(execution.warningCount).toBe(0)
      })
    })

    it('8,000 文字を超える長い URL も、表示用の HTML の 2 か所へ欠けずに書き出す', async () => {
      await explains('`drawio url` コマンドの長い URL のテストです。URL が 8,000 文字を超える図を `-o` で書き出した場合に、HTML の 2 か所に書かれた URL が、どちらも生成した URL と一致することを確認します。')
      const outPath = givenStepSync('長い URL の図の出力先がある', () => path.join(temporaryWorkDirectory(), 'long-url.drawio.html'))

      await whenStep('長い図を HTML に書き出す', async () => {
        await executeDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies())
      })

      // 書き出し先ファイルと同じ生成ロジック (generateDrawioUrl) を通して URL 本体を取得する。
      await thenStep('URL が 8,000 文字を超え、HTML の 2 か所の URL が生成した URL と一致する', async () => {
        const summary = await runDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false }, buildDependencies())
        expect(summary.url.length).toBeGreaterThan(8000)
        // meta refresh と可視リンクの両方が生成 URL と byte 一致する（途中欠損が無い）ことを pin する。
        const [metaUrl, anchorUrl] = extractUrls(readOutput(outPath))
        expect(metaUrl).toBe(summary.url)
        expect(anchorUrl).toBe(summary.url)
        expect(metaUrl).toBe(anchorUrl)
      })
    })
  })

  describe('png / PNG 出力', () => {
    it('output + 既定 (png: true) で capturePng が <output 拡張子置換>.png 引数で呼ばれる', async (context) => {
      await verifies(context, 'PV-DRAWIO-CREATE-03')
      await explains('`drawio url` コマンドの PNG の撮影のテストです。`output` を指定して PNG を有効にした場合は、`capturePng` を 1 回呼び出し、拡張子を `.png` へ置き換えた出力先のパスを渡すことを確認します。')
      const { outPath, expectedPngPath, capturePng } = givenStepSync('出力先と PNG の撮影のテストダブルがある', () => {
        const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
        return { outPath, expectedPngPath: path.join(workDirectory, 'out.drawio.png'), capturePng: pngSpy() }
      })
      const execution = await whenStep('output を指定して PNG ありで実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng })))
      thenStepSync('capturePng が 1 回、PNG の出力先を渡して呼ばれる', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        const call = capturePng.mock.calls[0]
        // 第 1 引数は viewerUrl ではなく入力 XML 文字列 (embed.diagrams.net に post message で渡すため)
        expect(call?.[0]).toMatch(/<mxfile/)
        expect(call?.[1]).toBe(expectedPngPath)
      })
      thenStepSync('成果物が HTML と PNG になる', () => {
        expect(execution.artifacts).toStrictEqual([outPath, expectedPngPath])
      })
    })

    it('output diagram.drawio.html は diagram.drawio.png に拡張子置換される（最後の拡張子のみ置換）', async () => {
      await explains('`drawio url` コマンドの PNG の出力先のテストです。`output` が `diagram.drawio.html` の場合に、最後の拡張子だけを置き換えた `diagram.drawio.png` を `capturePng` に渡すことを確認します。')
      const { outPath, expectedPngPath, capturePng } = givenStepSync('diagram.drawio.html の出力先と PNG の撮影のテストダブルがある', () => {
        const outPath = path.join(temporaryWorkDirectory(), 'diagram.drawio.html')
        return { outPath, expectedPngPath: path.join(workDirectory, 'diagram.drawio.png'), capturePng: pngSpy() }
      })
      await whenStep('output を diagram.drawio.html にして PNG ありで実行する', async () => {
        await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng }))
      })
      thenStepSync('capturePng に拡張子だけ置換した PNG の出力先が渡される', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        expect(capturePng.mock.calls[0]?.[1]).toBe(expectedPngPath)
      })
    })

    it('output 指定時に capturePng へ渡る XML は icon:// が data URI に解決済 (リグレッションの防止)', async () => {
      await explains('`drawio url` コマンドの PNG の撮影のテストです。`icon://` を含む図で `output` を指定した場合に、`capturePng` に渡す XML の `icon://` が data URI に解決済みであることを確認します。')
      // embed.diagrams.net の editor は独自スキーム `icon://` を解決できず、fallback アイコンが出る。そのため capturePng の前に resolveIconsInStyle で data URI へ変換する。
      const { outPath, capturePng } = givenStepSync('出力先と PNG の撮影のテストダブルがある', () => ({
        outPath: path.join(temporaryWorkDirectory(), 'out.drawio.html'),
        capturePng: pngSpy(),
      }))
      await whenStep('icon:// を含む図を output に書き出して PNG ありで実行する', async () => {
        await executeDrawioUrl(ICON_INCLUDED_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng }))
      })
      thenStepSync('capturePng に渡された XML の icon:// が data URI に置き換わっている', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        const passedXml = capturePng.mock.calls[0]?.[0] ?? ''
        // 解決可能な icon (science/brain-circuit, weather/cloud) は data URI に置換されている
        expect(passedXml).toContain('data:image/svg+xml')
        // 解決済 icon の元参照は消えている
        expect(passedXml).not.toContain('icon://science/brain-circuit')
        expect(passedXml).not.toContain('icon://weather/cloud')
      })
    })

    it('拡張子ガードで弾かれた output では capturePng も呼ばれない', async () => {
      await explains('`drawio url` コマンドの PNG の撮影のテストです。拡張子の検証で弾かれた `output` の場合に、`DrawioUrlUsageError` が発生し、`capturePng` を呼び出さないことを確認します。')
      // PNG は表示用 HTML の兄弟ファイルなので、HTML を書かない実行では PNG も作らない。
      const outPath = path.join(temporaryWorkDirectory(), 'out.tar.gz')
      const capturePng = pngSpy()
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng })] satisfies Parameters<typeof executeDrawioUrl>)
      const failure = await whenStep('拡張子の合わない output で PNG ありで実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(...input)))
      thenStepSync('DrawioUrlUsageError で失敗し、capturePng は呼ばれない', () => {
        expect(failure).toBeInstanceOf(DrawioUrlUsageError)
        expect(capturePng).not.toHaveBeenCalled()
      })
    })

    it('output + png: false で capturePng が呼ばれず、data に png / pngFailed キーが無い', async (context) => {
      await verifies(context, 'PV-DRAWIO-CREATE-04')
      await explains('`drawio url` コマンドの PNG の無効化のテストです。`output` を指定して PNG を無効にした場合は、`capturePng` を呼び出さず、結果のイベントへ `png` と `pngFailed` を含めないことを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const capturePng = pngSpy()
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies({ capturePng })] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('output を指定して PNG なしで実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('capturePng が呼ばれず、結果に png のキーが無い', () => {
        expect(capturePng).not.toHaveBeenCalled()
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', file: outPath })
        expect(Object.hasOwn(execution.data, 'png')).toBe(false)
        expect(Object.hasOwn(execution.data, 'pngFailed')).toBe(false)
      })
    })

    it('capturePng reject 時は表示用 HTML を生成し、stderr に warning、data に pngFailed: true / png: null / warnings: 1', async () => {
      await explains('`drawio url` コマンドの PNG の撮影に失敗した場合のテストです。`capturePng` が失敗しても、表示用の HTML は書き出し、標準エラー出力へ警告を表示し、結果へ `pngFailed: true`・`png: null`・警告 1 件が含まれることを確認します。')
      const { outPath, stderr, capturePng } = givenStepSync('出力先と標準エラー出力と、失敗する PNG の撮影がある', () => ({
        outPath: path.join(temporaryWorkDirectory(), 'out.drawio.html'),
        stderr: makeStream('stderr'),
        capturePng: pngSpy(() => Promise.reject(new Error('chromium 未インストール'))),
      }))
      const execution = await whenStep('PNG の撮影が失敗する状態で output を指定して実行する', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true, output: outPath },
        buildDependencies({ stderr: asStream(stderr), capturePng }),
      ))
      thenStepSync('capturePng が 1 回呼ばれ、HTML に表示用の URL が書かれている', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        const written = readOutput(outPath)
        for (const url of extractUrls(written)) {
          expect(url.startsWith('https://app.diagrams.net/')).toBe(true)
        }
      })
      thenStepSync('標準エラー出力に PNG の失敗の警告と理由が出る', () => {
        expect(stderr.chunks.join('')).toContain('warning: PNG export failed')
        expect(stderr.chunks.join('')).toContain('chromium 未インストール')
      })
      thenStepSync('結果が png: null・pngFailed: true・警告 1 件で、成果物が HTML だけになる', () => {
        expect(execution.data).toMatchObject({
          event: 'drawio.url.done',
          file: outPath,
          // eslint-disable-next-line unicorn/no-null -- 結果のスキーマで PNG 失敗時に `png: null` を pin する
          png: null,
          pngFailed: true,
          warnings: 1,
        })
        expect(execution.artifacts).toStrictEqual([outPath])
      })
    })

    it('png 成功時は data に png:<拡張子置換後> + pngFailed:false を載せる', async (context) => {
      await verifies(context, 'PV-DRAWIO-CREATE-03')
      await explains('`drawio url` コマンドの PNG の撮影に成功した場合のテストです。`output` を指定して撮影が成功した場合は、結果のイベントへ拡張子を置き換えた PNG のパスと `pngFailed: false` が含まれることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const expectedPngPath = path.join(workDirectory, 'out.drawio.png')
      const input = givenStepSync('executeDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng: pngSpy() })] satisfies Parameters<typeof executeDrawioUrl>)
      const execution = await whenStep('PNG の撮影が成功する状態で output を指定して実行する', async () => await executeDrawioUrl(...input))
      thenStepSync('done のイベントが png のパスを持ち、pngFailed が false で、警告が 0 件になる', () => {
        expect(execution.data).toMatchObject({
          event: 'drawio.url.done',
          file: outPath,
          png: expectedPngPath,
          pngFailed: false,
          warnings: 0,
        })
      })
    })
  })
})

describe('drawioUrlDefaultDependencies', () => {
  it('pluginRoot をサーバ自身の置き場所から求める', async () => {
    await explains('`drawioUrlDefaultDependencies` の `pluginRoot` のテストです。既定の依存を作成した場合に、`pluginRoot` がサーバ自身の置き場所から求めた値になり、`now` が数値を返すことを確認します。')
    const serverRoot = givenStepSync('サーバ自身の置き場所がある', () => resolvePluginRoot())
    const dependencies = whenStepSync('既定の依存を作る', () => drawioUrlDefaultDependencies())
    thenStepSync('pluginRoot がサーバ自身の置き場所で、now が数値を返す', () => {
      expect(dependencies.pluginRoot).toBe(serverRoot)
      expect(typeof dependencies.now()).toBe('number')
    })
  })

  it('`readFile` は、実際のファイルを読める', async () => {
    await explains('`drawioUrlDefaultDependencies` の `readFile` のテストです。実際の `.drawio` のファイルを渡した場合に、その内容を読み取り、`<mxfile>` が含まれることを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => drawioUrlDefaultDependencies())
    const text = await whenStep('最小の図のファイルを読む', async () => await dependencies.readFile(MINIMAL_FIXTURE))
    thenStepSync('mxfile が含まれる', () => {
      expect(text).toContain('<mxfile>')
    })
  })
})

// 例外型がコンストラクタ経由で reason を保持することを pin
describe('error types', () => {
  it('`DrawioUrlUsageError` は、`reason` を保持する', async () => {
    await explains('`DrawioUrlUsageError` のテストです。メッセージと `invalid-mode` を渡して作った場合に、`reason` が `invalid-mode` で、`name` が `DrawioUrlUsageError` になることを確認します。')
    const message = givenStepSync('例外の message がある', () => 'm')
    const error = whenStepSync('invalid-mode を渡して DrawioUrlUsageError を作る', () => new DrawioUrlUsageError(message, 'invalid-mode'))
    thenStepSync('reason が invalid-mode で、name が DrawioUrlUsageError になる', () => {
      expect(error.reason).toBe('invalid-mode')
      expect(error.name).toBe('DrawioUrlUsageError')
    })
  })

  it('`DrawioUrlRuntimeError` は、`reason` を保持する', async () => {
    await explains('`DrawioUrlRuntimeError` のテストです。メッセージと `input-not-found` を渡した場合に、`reason` が `input-not-found`、`name` が `DrawioUrlRuntimeError` になることを確認します。')
    const message = givenStepSync('例外の message がある', () => 'm')
    const error = whenStepSync('input-not-found を渡して DrawioUrlRuntimeError を作る', () => new DrawioUrlRuntimeError(message, 'input-not-found'))
    thenStepSync('reason が input-not-found で、name が DrawioUrlRuntimeError になる', () => {
      expect(error.reason).toBe('input-not-found')
      expect(error.name).toBe('DrawioUrlRuntimeError')
    })
  })
})

// PECOTV_PLAYWRIGHT_AVAILABLE=1 環境でのみ動く、実 Chromium 経由の PNG smoke。
// devcontainer の通常 test 実行では skip し、`PECOTV_PLAYWRIGHT_AVAILABLE=1 pnpm ... test` で初めて評価される。
const IS_PLAYWRIGHT_AVAILABLE = process.env['PECOTV_PLAYWRIGHT_AVAILABLE'] === '1'
const playwrightOnlyDescribe = IS_PLAYWRIGHT_AVAILABLE ? describe : describe.skip

playwrightOnlyDescribe('capturePng smoke (実 embed.diagrams.net)', () => {
  it('日本語を含む `.drawio` から PNG を生成し、PNG に図の元データが埋め込まれる', async () => {
    await explains('`capturePng` の実際の `embed.diagrams.net` での生成のテストです。日本語を含む図を渡した場合に、PNG のシグネチャを持つ 10,000 バイトを超えるファイルを書き出し、図の元データが埋め込まれることを確認します。')
    const { capturePng } = await import('../../../src/infra/drawio/screenshot.js')
    const workDirectory = mkdtempSync(path.join(tmpdir(), 'drawio-png-smoke-'))
    try {
      const xml = readFileSync(LONG_URL_FIXTURE, 'utf8')
      const outPath = path.join(workDirectory, 'smoke.png')
      await givenStep('実際の embed.diagrams.net で PNG が撮影されている', async () => {
        await capturePng(xml, outPath, ['sans-serif'])
      })
      await attachFile('書き出した PNG', outPath)
      const png = whenStepSync('撮影した PNG を読む', () => readFileSync(outPath))
      thenStepSync('PNG が署名・大きさ・埋め込まれた図の元データを備える', () => {
        // PNG header 検証
        expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
        // 非白ピクセル比率は単純化する。IDAT 圧縮後の byte size が 10 KB を超えていれば、
        // 描画コンテンツが豊富という proxy 指標として扱う (真の pixel 解凍は重いため避ける)。
        expect(png.byteLength).toBeGreaterThan(10_000)
        // XML 埋め込み PNG (draw.io 公式 .drawio.png) を確かめる。
        // tEXt チャンク keyword `mxfile` に XML が埋め込まれ、draw.io で開くと再編集できることを pin する。
        expect(png.includes(Buffer.from('tEXtmxfile\0'))).toBe(true)
      })
    }
    finally {
      rmSync(workDirectory, { recursive: true, force: true })
    }
  }, 120_000)
})

function isDiagramsNet(url: Readonly<URL>): boolean {
  return url.hostname === 'app.diagrams.net'
}

playwrightOnlyDescribe('表示用 HTML の遷移 smoke (実 Chromium・file://)', () => {
  // app.diagrams.net へは出さず、遷移先 URL だけを見る（描画の妥当性は対象外）。
  // PECOTV_PLAYWRIGHT_AVAILABLE=1 は run-tests.sh・githooks が立てないため常用では skip され、実行はリリース前の手動確認に委ねる。
  const STUB_BODY = '<!doctype html><title>stub</title>'
  const NAVIGATION_TIMEOUT_MS = 15_000

  async function navigatedUrl(htmlPath: string, isJavaScriptEnabled: boolean): Promise<string> {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch()
    try {
      const context = await browser.newContext({ javaScriptEnabled: isJavaScriptEnabled })
      const page = await context.newPage()
      await page.route(isDiagramsNet, async (route) => {
        await route.fulfill({ status: 200, contentType: 'text/html', body: STUB_BODY })
      })
      await page.goto(pathToFileURL(htmlPath).href)
      await page.waitForURL(isDiagramsNet, { timeout: NAVIGATION_TIMEOUT_MS })
      return page.url()
    }
    finally {
      await browser.close()
    }
  }

  it.each([
    { label: 'JS 有効 (location.replace)', javaScriptEnabled: true },
    // MOTW 等で JS が止まる環境でも meta refresh のフォールバック層が働くことを見る。
    { label: 'JS 無効 (meta refresh)', javaScriptEnabled: false },
  ])('`$label` の場合に、生成した URL へバイト単位で一致したまま遷移する', async ({ javaScriptEnabled }) => {
    await explains('表示用の HTML の遷移のテストです。実際の Chromium で HTML を開いた場合に、JavaScript の有効と無効のどちらでも、遷移先の URL が生成した URL とバイト単位で一致することを確認します。')
    const smokeDirectory = mkdtempSync(path.join(tmpdir(), 'drawio-redirect-smoke-'))
    try {
      const outPath = path.join(smokeDirectory, 'smoke.drawio.html')
      const summary = await givenStep('長い図の URL 本体が求められている', async () => await runDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false }, buildDependencies()))
      await givenStep('長い図が HTML に書き出されている', async () => {
        await executeDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies())
      })

      const url = await whenStep('実際の Chromium で HTML を開いて遷移先の URL を取る', async () => await navigatedUrl(outPath, javaScriptEnabled))
      thenStepSync('遷移先の URL が生成した URL と一致する', () => {
        expect(url).toBe(summary.url)
      })
    }
    finally {
      rmSync(smokeDirectory, { recursive: true, force: true })
    }
  }, 120_000)
})

describe('talk-dir の外で --theme 無し（本体の既定値）', () => {
  const SWIMLANE_SAMPLE = path.resolve(HERE, '..', '..', '..', '..', 'skills', 'v-drawio', 'references', 'poster', 'swimlane-flow', 'samples', 'swimlane-flow.drawio')
  // poster 相当（52px の sans-serif）と aws の iconLabel（11px・書体指定なし）
  const OFF_STEPS_XML = `<mxfile><diagram><mxGraphModel><root>
    <mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="poster" vertex="1" parent="1" value="Title" style="text;html=1;fontFamily=sans-serif;fontSize=52;"><mxGeometry width="100" height="40" as="geometry"/></mxCell>
    <mxCell id="mono" vertex="1" parent="1" value="node" style="text;html=1;fontFamily='Noto Sans Mono', monospace;fontSize=14;"><mxGeometry width="100" height="40" as="geometry"/></mxCell>
  </root></mxGraphModel></diagram></mxfile>`

  it('既定の書体の `sans-serif` と等幅の並びは、52px や 14px でも警告を出さない', async () => {
    await explains('`runDrawioUrl` の talk-dir の外での既定の宣言のテストです。`sans-serif` の 52px と等幅の 14px を含む図の場合に、文字サイズは判定せず、警告が 0 件で、`theme` が既定の書体だけになることを確認します。')
    const stderr = makeStream('stderr')
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(OFF_STEPS_XML) })] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('52px の sans-serif と 14px の等幅を含む図を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('標準エラー出力が空で、警告が 0 件、theme が既定になる', () => {
      expect(stderr.chunks.join('')).toBe('')
      expect(summary.warningCount).toBe(0)
      expect(summary.theme).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
    })
  })

  it('書体の指定がない図は、既定の宣言でも警告する', async () => {
    await explains('`runDrawioUrl` の talk-dir の外での既定の宣言のテストです。書体を指定しないセルを含む図の場合に、draw.io の既定の `Helvetica` が既定の書体と異なるとして警告を 1 件出すことを確認します。')
    const stderr = makeStream('stderr')
    const xml = givenStepSync('書体の指定を外した図がある', () => OFF_STEPS_XML.replace('fontFamily=sans-serif;', ''))
    const summary = await whenStep('書体の指定が無いセルを含む図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(xml) }),
    ))
    thenStepSync('Helvetica の警告が 1 件になる', () => {
      expect(summary.warningCount).toBe(1)
      expect(stderr.chunks.join('')).toContain('Helvetica')
      expect(stderr.chunks.join('')).toContain('the default font')
    })
  })

  it('同梱の poster の `swimlane-flow` の見本は、警告を出さない', async () => {
    await explains('`runDrawioUrl` の同梱の見本のテストです。poster の `swimlane-flow` の見本を渡した場合に、標準エラー出力へ何も書かず、警告が 0 件になることを確認します。')
    const stderr = makeStream('stderr')
    const input = givenStepSync('runDrawioUrl に渡す入力がある', () => [SWIMLANE_SAMPLE, { mode: 'view', png: true }, buildDependencies({ stderr: asStream(stderr) })] satisfies Parameters<typeof runDrawioUrl>)
    const summary = await whenStep('同梱の swimlane-flow の見本を URL にする', async () => await runDrawioUrl(...input))
    thenStepSync('標準エラー出力が空で警告が 0 件になる', () => {
      expect(stderr.chunks.join('')).toBe('')
      expect(summary.warningCount).toBe(0)
    })
  })
})
