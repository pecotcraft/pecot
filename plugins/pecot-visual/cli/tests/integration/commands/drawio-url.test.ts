// commands/drawio/url.ts の integration test。
// DI override で readFile をスタブし、view/edit、output の有無、エラー時の出力を網羅する。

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
import { step, stepSync } from '../../_helpers/step.js'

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
    const summary = await step('最小の図を view で URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies(),
    ))
    stepSync('URL の先頭・#R・mode・入力ファイルを比べる', () => {
      expect(summary.url.startsWith('https://app.diagrams.net/?viewbox=')).toBe(true)
      expect(summary.url).toContain('#R')
      expect(summary.mode).toBe('view')
      expect(summary.inputFile).toBe(MINIMAL_FIXTURE)
    })
  })

  it('`mode` が `view` でも `edit` でも、同じ URL を返す', async () => {
    await explains('`runDrawioUrl` の `mode` のテストです。同じ図を `view` と `edit` で渡した場合に、どちらも同じ URL を返すことを確認します。')
    const urls = await step('同じ図を view と edit で URL にする', async () => ({
      view: await runDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()),
      edit: await runDrawioUrl(MINIMAL_FIXTURE, { mode: 'edit', png: true }, buildDependencies()),
    }))
    stepSync('2 つの URL が同じか比べる', () => {
      expect(urls.view.url).toBe(urls.edit.url)
    })
  })

  it('入力ファイルが存在しなければ、`input-not-found` の `DrawioUrlRuntimeError` を投げる', async () => {
    await explains('`runDrawioUrl` の入力の検証のテストです。存在しない入力ファイルを渡した場合に、`DrawioUrlRuntimeError` の例外が発生することを確認します。')
    await step('存在しない入力を URL にして、DrawioUrlRuntimeError の失敗を比べる', async () => {
      await expect(runDrawioUrl(
        '/nonexistent/path/file.drawio',
        { mode: 'view', png: true },
        buildDependencies(),
      )).rejects.toThrow(DrawioUrlRuntimeError)
    })
  })

  it('HTML の警告は標準エラー出力へ出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の HTML の警告のテストです。対応しない `<font>` の属性を含む図を渡した場合に、標準エラー出力へ警告を表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await step('対応しない font の属性を含む図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({
        stderr: asStream(stderr),
        // 警告を発生させる XML をスタブ経由で渡す
        readFile: () => Promise.resolve(`<root><mxCell id="x" style="fontFamily=sans-serif;" value="&lt;font weight=&quot;bold&quot;&gt;X&lt;/font&gt;"/></root>`),
      }),
    ))
    stepSync('標準エラー出力の警告と warningCount を比べる', () => {
      expect(stderr.chunks.join('')).toContain('unsupported <font> attribute')
      expect(summary.warningCount).toBe(1)
    })
  })

  it('`whiteSpace=wrap` がない図は、標準エラー出力へ警告を出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の折り返しの警告のテストです。`whiteSpace=wrap` を持たないセルを含む図の場合に、標準エラー出力へそのセルの `id` を含む警告を表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const wrapMissingXml = `<root><mxCell id="cellA" vertex="1" style="rounded=1;fillColor=#fff;fontFamily=sans-serif;" value="日本語テキスト"/></root>`
    const summary = await step('whiteSpace=wrap の無いセルを含む図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({
        stderr: asStream(stderr),
        readFile: () => Promise.resolve(wrapMissingXml),
      }),
    ))
    stepSync('警告の文言とセルの id と warningCount を比べる', () => {
      expect(stderr.chunks.join('')).toContain('whiteSpace=wrap')
      expect(stderr.chunks.join('')).toContain('mxCell id=cellA')
      expect(summary.warningCount).toBe(1)
    })
  })

  it('`whiteSpace=wrap` がある図は、折り返しの警告を出さない', async () => {
    await explains('`runDrawioUrl` の折り返しの警告のテストです。`whiteSpace=wrap` を持つセルだけの図の場合に、標準エラー出力へ警告を表示せず、`warningCount` が 0 になることを確認します。')
    const stderr = makeStream('stderr')
    const wrapPresentXml = `<root><mxCell id="cellA" vertex="1" style="rounded=1;whiteSpace=wrap;fillColor=#fff;fontFamily=sans-serif;" value="日本語テキスト"/></root>`
    const summary = await step('whiteSpace=wrap を持つセルだけの図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({
        stderr: asStream(stderr),
        readFile: () => Promise.resolve(wrapPresentXml),
      }),
    ))
    stepSync('折り返しの警告が無く warningCount が 0 か比べる', () => {
      expect(stderr.chunks.join('')).not.toContain('whiteSpace=wrap')
      expect(summary.warningCount).toBe(0)
    })
  })

  it('`icon` が見つからない場合は、標準エラー出力へ警告を出し、`warningCount` に数える', async () => {
    await explains('`runDrawioUrl` の `icon://` の警告のテストです。見つからない `icon://` を含む図の場合に、標準エラー出力へ `icon not found` の警告を 1 件表示し、`warningCount` が 1 になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await step('見つからない icon:// を含む図を URL にする', async () => await runDrawioUrl(
      ICON_INCLUDED_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    stepSync('icon not found の警告が 1 件で warningCount が 1 か比べる', () => {
      const stderrText = stderr.chunks.join('')
      expect(stderrText.match(/icon not found/g)).toHaveLength(1)
      expect(summary.warningCount).toBe(1)
    })
  })

  it('解決できない `icon` の警告は、アイコン 1 種類につき 1 件にまとめる', async () => {
    await explains('`runDrawioUrl` の `icon://` の警告のテストです。解決できない `icon://` を複数含む図の場合に、同じ種類は 1 件にまとめ、警告が 2 件で `warningCount` も 2 になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await step('解決できない icon:// を複数含む図を URL にする', async () => await runDrawioUrl(
      ICON_UNRESOLVED_MULTI_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    stepSync('警告が種類ごとに 2 件で warningCount が 2 か比べる', () => {
      const stderrText = stderr.chunks.join('')
      expect(stderrText.match(/icon not found/g)).toHaveLength(2)
      expect(summary.warningCount).toBe(2)
    })
  })

  it('警告がない場合は、`warningCount` が 0 になる', async () => {
    await explains('`runDrawioUrl` の警告の件数のテストです。警告のない最小の図の場合に、`warningCount` が 0 になることを確認します。')
    const summary = await step('警告のない最小の図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies(),
    ))
    stepSync('warningCount が 0 か比べる', () => {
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
      const execution = await step('出力先を指定せず最小の図の URL を求める', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()))
      stepSync('done のイベントと URL・成果物・出力先を比べる', () => {
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 0 })
        expect(execution.data['url']).toBe(execution.url)
        expect(execution.url.startsWith('https://app.diagrams.net/')).toBe(true)
        expect(execution.artifacts).toStrictEqual([])
        expect(execution.outputFile).toBeUndefined()
      })
    })

    it('mode edit でも成功し、view と同じ URL を返す', async () => {
      await explains('`drawio url` コマンドの `mode` のテストです。`mode` に `edit` を指定した場合に、成功し、`view` と同じ URL を返すことを確認します。')
      const executions = await step('同じ図を view と edit で実行する', async () => ({
        view: await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()),
        edit: await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'edit', png: true }, buildDependencies()),
      }))
      stepSync('edit の URL が view と同じか比べる', () => {
        expect(executions.edit.url).toBe(executions.view.url)
      })
    })

    it('capturePng を呼ばない (PNG は output の兄弟ファイルなので抑止)', async () => {
      await explains('`drawio url` コマンドの PNG の撮影のテストです。出力先を指定せずに実行した場合は、PNG が出力先の兄弟のファイルになるため、`capturePng` を呼び出さないことを確認します。')
      const capturePng = pngSpy()
      await step('出力先を指定せず PNG ありで実行する', async () => {
        await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies({ capturePng }))
      })
      stepSync('capturePng が呼ばれていないか比べる', () => {
        expect(capturePng).not.toHaveBeenCalled()
      })
    })
  })

  describe('失敗', () => {
    it('入力ファイル不存在は input-not-found の errorData になる', async () => {
      await explains('`drawio url` コマンドの入力ファイルの検証のテストです。存在しない入力ファイルを指定した場合に、エラーのイベントの理由が `input-not-found` になることを確認します。')
      const failure = await step('存在しない入力で実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl('/no/such/file.drawio', { mode: 'view', png: true }, buildDependencies())))
      stepSync('エラーのイベントの理由が input-not-found か比べる', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'input-not-found' })
      })
    })

    it('文面の違反は text-violation と violations の全件を errorData に載せ、HTML を書かない', async () => {
      await explains('`drawio url` コマンドの文面の検証のテストです。文面の規則に違反する図の場合は、理由が `text-violation` のエラーのイベントへ違反をすべて含め、HTML を書き出さないことを確認します。')
      const directory = temporaryWorkDirectory()
      const input = path.join(directory, 'd.drawio')
      const output = path.join(directory, 'd.drawio.html')
      await step('文面の規則に違反する図を置く', async () => {
        await fsWriteFile(input, violatingDrawio(), 'utf8')
      })

      const failure = await step('違反する図を HTML に書き出して実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(input, { mode: 'view', png: false, output }, buildDependencies())))

      stepSync('エラーのイベントの理由と違反の全件を比べる', () => {
        const data = errorData(failure)
        expect(data).toMatchObject({ event: 'drawio.url.error', reason: 'text-violation' })
        expect(data['violations']).toMatchObject([{ item: 'mxCell id="n1"', ruleId: 'no-ai-hype-expressions', text: HYPE }])
        expect(String(data['detail'])).toContain('mxCell id="n1"')
        expect(String(data['detail'])).toContain('1 text violation(s)')
      })
      stepSync('HTML が書き出されていないか比べる', () => {
        expect(existsSync(output)).toBe(false)
      })
    })

    it('判定器が失敗したら text-lint-failed になり、HTML を書かない', async () => {
      await explains('`drawio url` コマンドの文面の検証の失敗のテストです。判定器が失敗した場合は、エラーのイベントの理由が `text-lint-failed` になり、HTML を書き出さないことを確認します。')
      const directory = temporaryWorkDirectory()
      const input = path.join(directory, 'd.drawio')
      const output = path.join(directory, 'd.drawio.html')
      await step('文面の規則に違反する図を置く', async () => {
        await fsWriteFile(input, violatingDrawio(), 'utf8')
      })

      const failure = await step('判定器が失敗する状態で HTML に書き出し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(input, { mode: 'view', png: false, output }, { ...buildDependencies(), lintText: failingLintText })))

      stepSync('エラーのイベントの理由が text-lint-failed で、HTML が無いか比べる', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'text-lint-failed' })
        expect(existsSync(output)).toBe(false)
      })
    })

    it('書き込み不能な path は output-write-failed になる', async () => {
      await explains('`drawio url` コマンドの出力先の検証のテストです。書き込みできないパスを `output` へ指定した場合は、エラーのイベントの理由が `output-write-failed` になることを確認します。')
      const badPath = path.join(temporaryWorkDirectory(), 'nonexistent-dir', 'out.drawio.html')
      const failure = await step('書き込めないパスを output にして実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: false, output: badPath }, buildDependencies())))
      stepSync('エラーのイベントの理由が output-write-failed か比べる', () => {
        expect(errorData(failure)).toMatchObject({ event: 'drawio.url.error', reason: 'output-write-failed' })
      })
    })
  })

  describe('警告', () => {
    it('警告ありの XML は warningCount と data.warnings が 1 で、stderr に warning を出し、URL は返す', async () => {
      await explains('`drawio url` コマンドの警告のテストです。警告の対象になる XML の場合に、警告が 1 件になり、標準エラー出力へ `warning:` を表示し、URL は返すことを確認します。')
      const stderr = makeStream('stderr')
      const execution = await step('警告の対象になる XML で実行する', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true },
        buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(WARN_XML) }),
      ))
      stepSync('警告の件数・URL・標準エラー出力を比べる', () => {
        expect(execution.warningCount).toBe(1)
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 1 })
        expect(execution.url.startsWith('https://app.diagrams.net/')).toBe(true)
        expect(stderr.chunks.join('')).toContain('warning:')
      })
    })

    it('警告ありの XML でも output にはファイルを書き出す', async () => {
      await explains('`drawio url` コマンドの警告と書き出しのテストです。警告の対象になる XML でも `output` を指定した場合に、ファイルを書き出し、警告が 1 件になることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const execution = await step('警告の対象になる XML を output に書き出して実行する', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true, output: outPath },
        buildDependencies({ readFile: () => Promise.resolve(WARN_XML) }),
      ))
      const written = stepSync('書き出した HTML を読む', () => readOutput(outPath))
      stepSync('HTML の 2 か所の URL と警告の件数を比べる', () => {
        for (const url of extractUrls(written)) {
          expect(url.startsWith('https://app.diagrams.net/')).toBe(true)
        }
        expect(execution.warningCount).toBe(1)
      })
    })

    it('whiteSpace=wrap 抜け XML は warningCount が 1 で、stderr に whiteSpace=wrap の warning を出す', async () => {
      await explains('`drawio url` コマンドの `whiteSpace=wrap` の検証のテストです。`whiteSpace=wrap` が指定されていない XML の場合は、警告が 1 件になり、標準エラー出力へ該当の警告を表示することを確認します。')
      const stderr = makeStream('stderr')
      const execution = await step('whiteSpace=wrap の無い XML で実行する', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true },
        buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(WRAP_MISSING_XML) }),
      ))
      stepSync('警告の件数と標準エラー出力の文言を比べる', () => {
        expect(execution.warningCount).toBe(1)
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', warnings: 1 })
        expect(stderr.chunks.join('')).toContain('warning:')
        expect(stderr.chunks.join('')).toContain('whiteSpace=wrap')
      })
    })

    it('警告無しでも warnings: 0 が data に常時含まれる', async () => {
      await explains('`drawio url` コマンドの警告の件数のテストです。警告がない場合でも、結果のイベントに `warnings: 0` が含まれることを確認します。')
      const execution = await step('警告のない最小の図で実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true }, buildDependencies()))
      stepSync('data の warnings と warningCount が 0 か比べる', () => {
        expect(execution.data['warnings']).toBe(0)
        expect(execution.warningCount).toBe(0)
      })
    })
  })

  describe('output', () => {
    it('指定時は data に {event,file} (url キーなし) を載せ、stdout は空、ファイルは表示用 HTML', async () => {
      await explains('`drawio url` コマンドの `output` のテストです。`output` を指定した場合に、結果のイベントへ `file` を含めて `url` は含めず、標準出力は空で、書き出したファイルが表示用の HTML になることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const stdout = makeStream('stdout')
      const execution = await step('output を指定して実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ stdout: asStream(stdout) })))
      stepSync('標準出力が空で、結果のイベントが file だけを持つか比べる', () => {
        expect(stdout.chunks.join('')).toBe('')
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', file: outPath })
        expect(Object.hasOwn(execution.data, 'url')).toBe(false)
        expect(execution.outputFile).toBe(outPath)
      })
      const written = stepSync('書き出した HTML を読む', () => readOutput(outPath))
      stepSync('HTML の先頭・URL・末尾・改行を比べる', () => {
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
      const failure = await step('.html でない output で実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies())))
      stepSync('エラーの型・理由・案内する拡張子と、ファイルの有無を比べる', () => {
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
      const execution = await step('.html の output で実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies({ stderr: asStream(stderr) })))
      stepSync('標準エラー出力に警告が無く warningCount が 0 か比べる', () => {
        expect(stderr.chunks.join('')).not.toContain('warning:')
        expect(execution.warningCount).toBe(0)
      })
    })

    it('8,000 文字を超える長い URL も、表示用の HTML の 2 か所へ欠けずに書き出す', async () => {
      await explains('`drawio url` コマンドの長い URL のテストです。URL が 8,000 文字を超える図を `-o` で書き出した場合に、HTML の 2 か所に書かれた URL が、どちらも生成した URL と一致することを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'long-url.drawio.html')

      // 書き出し先ファイルと同じ生成ロジック (generateDrawioUrl) を通して URL 本体を取得する。
      const summary = await step('長い図の URL 本体を求める', async () => await runDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false }, buildDependencies()))
      stepSync('URL が 8,000 文字を超えるか比べる', () => {
        expect(summary.url.length).toBeGreaterThan(8000)
      })

      await step('長い図を HTML に書き出す', async () => {
        await executeDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies())
      })

      const written = stepSync('書き出した HTML を読む', () => readOutput(outPath))
      // meta refresh と可視リンクの両方が生成 URL と byte 一致する（途中欠損が無い）ことを pin する。
      const [metaUrl, anchorUrl] = stepSync('HTML の 2 か所から URL を取り出す', () => extractUrls(written))
      stepSync('2 か所の URL が生成した URL と一致するか比べる', () => {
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
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const expectedPngPath = path.join(workDirectory, 'out.drawio.png')
      const capturePng = pngSpy()
      const execution = await step('output を指定して PNG ありで実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng })))
      stepSync('capturePng が 1 回、PNG の出力先を渡して呼ばれたか比べる', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        const call = capturePng.mock.calls[0]
        // 第 1 引数は viewerUrl ではなく入力 XML 文字列 (embed.diagrams.net に post message で渡すため)
        expect(call?.[0]).toMatch(/<mxfile/)
        expect(call?.[1]).toBe(expectedPngPath)
      })
      stepSync('成果物が HTML と PNG か比べる', () => {
        expect(execution.artifacts).toStrictEqual([outPath, expectedPngPath])
      })
    })

    it('output diagram.drawio.html は diagram.drawio.png に拡張子置換される（最後の拡張子のみ置換）', async () => {
      await explains('`drawio url` コマンドの PNG の出力先のテストです。`output` が `diagram.drawio.html` の場合に、最後の拡張子だけを置き換えた `diagram.drawio.png` を `capturePng` に渡すことを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'diagram.drawio.html')
      const expectedPngPath = path.join(workDirectory, 'diagram.drawio.png')
      const capturePng = pngSpy()
      await step('output を diagram.drawio.html にして PNG ありで実行する', async () => {
        await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng }))
      })
      stepSync('capturePng に渡された PNG の出力先を比べる', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        expect(capturePng.mock.calls[0]?.[1]).toBe(expectedPngPath)
      })
    })

    it('output 指定時に capturePng へ渡る XML は icon:// が data URI に解決済 (回帰防止)', async () => {
      await explains('`drawio url` コマンドの PNG の撮影のテストです。`icon://` を含む図で `output` を指定した場合に、`capturePng` に渡す XML の `icon://` が data URI に解決済みであることを確認します。')
      // embed.diagrams.net editor は pecotv 独自スキーム `icon://` を解決できない。
      // このため capturePng へ渡す前の段階で、resolveIconsInStyle が data URI に変換する必要がある。
      // 変換し忘れると、editor 側で fallback アイコン (緑の画像破損マーク) が出る。
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const capturePng = pngSpy()
      await step('icon:// を含む図を output に書き出して PNG ありで実行する', async () => {
        await executeDrawioUrl(ICON_INCLUDED_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng }))
      })
      const passedXml = stepSync('capturePng に渡された XML を取り出す', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        return capturePng.mock.calls[0]?.[0] ?? ''
      })
      stepSync('icon:// が data URI に置き換わっているか比べる', () => {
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
      const failure = await step('拡張子の合わない output で PNG ありで実行し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng }))))
      stepSync('エラーの型と、capturePng の未呼び出しを比べる', () => {
        expect(failure).toBeInstanceOf(DrawioUrlUsageError)
        expect(capturePng).not.toHaveBeenCalled()
      })
    })

    it('output + png: false で capturePng が呼ばれず、data に png / pngFailed キーが無い', async (context) => {
      await verifies(context, 'PV-DRAWIO-CREATE-04')
      await explains('`drawio url` コマンドの PNG の無効化のテストです。`output` を指定して PNG を無効にした場合は、`capturePng` を呼び出さず、結果のイベントへ `png` と `pngFailed` を含めないことを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const capturePng = pngSpy()
      const execution = await step('output を指定して PNG なしで実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies({ capturePng })))
      stepSync('capturePng が呼ばれず、結果に png のキーが無いか比べる', () => {
        expect(capturePng).not.toHaveBeenCalled()
        expect(execution.data).toMatchObject({ event: 'drawio.url.done', file: outPath })
        expect(Object.hasOwn(execution.data, 'png')).toBe(false)
        expect(Object.hasOwn(execution.data, 'pngFailed')).toBe(false)
      })
    })

    it('capturePng reject 時は表示用 HTML を生成し、stderr に warning、data に pngFailed: true / png: null / warnings: 1', async () => {
      await explains('`drawio url` コマンドの PNG の撮影に失敗した場合のテストです。`capturePng` が失敗しても、表示用の HTML は書き出し、標準エラー出力へ警告を表示し、結果へ `pngFailed: true`・`png: null`・警告 1 件が含まれることを確認します。')
      const outPath = path.join(temporaryWorkDirectory(), 'out.drawio.html')
      const stderr = makeStream('stderr')
      const capturePng = pngSpy(() => Promise.reject(new Error('chromium 未インストール')))
      const execution = await step('PNG の撮影が失敗する状態で output を指定して実行する', async () => await executeDrawioUrl(
        MINIMAL_FIXTURE,
        { mode: 'view', png: true, output: outPath },
        buildDependencies({ stderr: asStream(stderr), capturePng }),
      ))
      stepSync('capturePng が 1 回呼ばれ、HTML の URL が書かれているか比べる', () => {
        expect(capturePng).toHaveBeenCalledTimes(1)
        const written = readOutput(outPath)
        for (const url of extractUrls(written)) {
          expect(url.startsWith('https://app.diagrams.net/')).toBe(true)
        }
      })
      stepSync('標準エラー出力の警告と失敗の理由を比べる', () => {
        expect(stderr.chunks.join('')).toContain('warning: PNG export failed')
        expect(stderr.chunks.join('')).toContain('chromium 未インストール')
      })
      stepSync('結果の png・pngFailed・警告と成果物を比べる', () => {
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
      const execution = await step('PNG の撮影が成功する状態で output を指定して実行する', async () => await executeDrawioUrl(MINIMAL_FIXTURE, { mode: 'view', png: true, output: outPath }, buildDependencies({ capturePng: pngSpy() })))
      stepSync('結果の png のパス・pngFailed・警告を比べる', () => {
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
    const dependencies = stepSync('既定の依存を作る', () => drawioUrlDefaultDependencies())
    stepSync('pluginRoot と now の戻り値の型を比べる', () => {
      expect(dependencies.pluginRoot).toBe(resolvePluginRoot())
      expect(typeof dependencies.now()).toBe('number')
    })
  })

  it('`readFile` は、実際のファイルを読める', async () => {
    await explains('`drawioUrlDefaultDependencies` の `readFile` のテストです。実際の `.drawio` のファイルを渡した場合に、その内容を読み取り、`<mxfile>` が含まれることを確認します。')
    const dependencies = stepSync('既定の依存を作る', () => drawioUrlDefaultDependencies())
    const text = await step('最小の図のファイルを読む', async () => await dependencies.readFile(MINIMAL_FIXTURE))
    stepSync('mxfile が含まれるか比べる', () => {
      expect(text).toContain('<mxfile>')
    })
  })
})

// 例外型がコンストラクタ経由で reason を保持することを pin
describe('error types', () => {
  it('`DrawioUrlUsageError` は、`reason` を保持する', async () => {
    await explains('`DrawioUrlUsageError` のテストです。メッセージと `invalid-mode` を渡して作った場合に、`reason` が `invalid-mode` で、`name` が `DrawioUrlUsageError` になることを確認します。')
    const error = stepSync('invalid-mode を渡して DrawioUrlUsageError を作る', () => new DrawioUrlUsageError('m', 'invalid-mode'))
    stepSync('reason と name を比べる', () => {
      expect(error.reason).toBe('invalid-mode')
      expect(error.name).toBe('DrawioUrlUsageError')
    })
  })

  it('`DrawioUrlRuntimeError` は、`reason` を保持する', async () => {
    await explains('`DrawioUrlRuntimeError` のテストです。メッセージと `input-not-found` を渡した場合に、`reason` が `input-not-found`、`name` が `DrawioUrlRuntimeError` になることを確認します。')
    const error = stepSync('input-not-found を渡して DrawioUrlRuntimeError を作る', () => new DrawioUrlRuntimeError('m', 'input-not-found'))
    stepSync('reason と name を比べる', () => {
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
      await step('実際の embed.diagrams.net で PNG を撮影する', async () => {
        await capturePng(xml, outPath, ['sans-serif'])
      })
      await attachFile('書き出した PNG', outPath)
      const png = stepSync('撮影した PNG を読む', () => readFileSync(outPath))
      stepSync('PNG の署名・大きさ・埋め込まれた図の元データを比べる', () => {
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
  // app.diagrams.net へは出さず、ナビゲーション要求を stub で fulfill して遷移先 URL だけを見る。
  // 見るのは「file:// から開いて生成 URL へそのまま届くか」までで、描画の妥当性は対象外。
  // PECOTV_PLAYWRIGHT_AVAILABLE=1 を立てる処理は run-tests.sh と githooks に無い。
  // そのため常用の pre-push と scripts/ci/run-tests.sh では skip される。
  // 上の capturePng smoke と同じ扱いで受け入れ、実行はリリース前の手動確認に委ねる。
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
      const summary = await step('長い図の URL 本体を求める', async () => await runDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false }, buildDependencies()))
      await step('長い図を HTML に書き出す', async () => {
        await executeDrawioUrl(LONG_URL_FIXTURE, { mode: 'view', png: false, output: outPath }, buildDependencies())
      })

      const url = await step('実際の Chromium で HTML を開いて遷移先の URL を取る', async () => await navigatedUrl(outPath, javaScriptEnabled))
      stepSync('遷移先の URL が生成した URL と一致するか比べる', () => {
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
    const summary = await step('52px の sans-serif と 14px の等幅を含む図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(OFF_STEPS_XML) }),
    ))
    stepSync('標準エラー出力が空で、警告が 0 件、theme が既定か比べる', () => {
      expect(stderr.chunks.join('')).toBe('')
      expect(summary.warningCount).toBe(0)
      expect(summary.theme).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
    })
  })

  it('書体の指定がない図は、既定の宣言でも警告する', async () => {
    await explains('`runDrawioUrl` の talk-dir の外での既定の宣言のテストです。書体を指定しないセルを含む図の場合に、draw.io の既定の `Helvetica` が既定の書体と異なるとして警告を 1 件出すことを確認します。')
    const stderr = makeStream('stderr')
    const xml = stepSync('書体の指定を外した図を用意する', () => OFF_STEPS_XML.replace('fontFamily=sans-serif;', ''))
    const summary = await step('書体の指定が無いセルを含む図を URL にする', async () => await runDrawioUrl(
      MINIMAL_FIXTURE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr), readFile: () => Promise.resolve(xml) }),
    ))
    stepSync('Helvetica の警告が 1 件か比べる', () => {
      expect(summary.warningCount).toBe(1)
      expect(stderr.chunks.join('')).toContain('Helvetica')
      expect(stderr.chunks.join('')).toContain('the default font')
    })
  })

  it('同梱の poster の `swimlane-flow` の見本は、警告を出さない', async () => {
    await explains('`runDrawioUrl` の同梱の見本のテストです。poster の `swimlane-flow` の見本を渡した場合に、標準エラー出力へ何も書かず、警告が 0 件になることを確認します。')
    const stderr = makeStream('stderr')
    const summary = await step('同梱の swimlane-flow の見本を URL にする', async () => await runDrawioUrl(
      SWIMLANE_SAMPLE,
      { mode: 'view', png: true },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    stepSync('標準エラー出力が空で警告が 0 件か比べる', () => {
      expect(stderr.chunks.join('')).toBe('')
      expect(summary.warningCount).toBe(0)
    })
  })
})
