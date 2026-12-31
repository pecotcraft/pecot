/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { drawioExportDefaultDependencies } from '../../../cli/src/commands/drawio/export.js'
import { drawioUrlDefaultDependencies } from '../../../cli/src/commands/drawio/url.js'
import { slideCreateDefaultDependencies } from '../../../cli/src/commands/slidev-project/create.js'
import type { SpawnResult } from '../../../cli/src/domain/_shared/spawn-result.js'
import { launchChromium, type BrowserChannel } from '../../../cli/src/infra/playwright/launch.js'
import type { ToolDefinition } from '../../../cli/src/mcp/server.js'
import type { ChromiumDependencies, RuntimeDependencies } from '../../../cli/src/mcp/tools/_shared.js'
import { drawioCreateTool, handleDrawioCreate } from '../../../cli/src/mcp/tools/drawio-create.js'
import { drawioExportTool, handleDrawioExport } from '../../../cli/src/mcp/tools/drawio-export.js'
import { slideCreateTool } from '../../../cli/src/mcp/tools/slide-create.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { assertPngFailed, warningsOf } from './drawio-html-png.js'
import { connectInProcess, inWork, localizeInput, placeDiagram } from './in-process-server.js'
import { noticesOf, resultOf, structuredOf, useCaller } from './tool-call.js'

const FIXTURE_THEME = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')
const THEME_URL = 'https://git.example.com/owner/theme.git'
const DOUBLED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1px" height="1px"/>'
const HEADLESS_SHELL = 'chromium-headless-shell'
const HOST_PACKAGE = 'libatk1.0-0t64'

type Browser = BrowserChannel | typeof HEADLESS_SHELL

export interface Software {
  readonly browsers: Set<Browser>
  readonly blocked: Set<Browser>
  readonly downloads: string[]
  readonly commands: (readonly string[])[]
  runtime: boolean
  missingLibrary: string | undefined
  // undefined なら、インストールに成功する
  browserFailure: string | undefined
  runtimeFailure: string | undefined
}

export const NPM_UNREACHABLE = 'npm error code ECONNREFUSED\nnpm error request to https://registry.npmjs.org/ failed'

const softwares = new WeakMap<AssertWorld, Software>()

/**
変更を指定しなければ、実行時依存だけがインストールされている状態
*/
export function createSoftware(change: Partial<Software> = {}): Software {
  return {
    browsers: new Set<Browser>(),
    blocked: new Set<Browser>(),
    downloads: [],
    commands: [],
    runtime: true,
    missingLibrary: undefined,
    browserFailure: undefined,
    runtimeFailure: undefined,
    ...change,
  }
}

function spawned(failure: string | undefined): SpawnResult {
  // eslint-disable-next-line unicorn/no-null -- シグナルで終了していないプロセスの signal は null
  return { exitCode: failure === undefined ? 0 : 1, signal: null, stdout: '', stderr: failure ?? '', timedOut: false }
}

// Playwright が返す、起動の失敗のエラーの文
function launchFailure(software: Software, browser: Browser): string | undefined {
  if (!software.browsers.has(browser)) {
    return browser === HEADLESS_SHELL
      ? `browserType.launch: Executable doesn't exist at /doubled/ms-playwright/${HEADLESS_SHELL}`
      : `browserType.launch: Chromium distribution '${browser}' is not found at /opt/doubled/${browser}`
  }
  if (software.blocked.has(browser)) return 'browserType.launch: Timeout exceeded.\n[err] DevTools remote debugging is disallowed by the system admin.'
  return software.missingLibrary === undefined
    ? undefined
    : `browserType.launch: Target page, context or browser has been closed\n[err] error while loading shared libraries: ${software.missingLibrary}: cannot open shared object file`
}

export function chromiumDoubles(software: Software): ChromiumDependencies {
  return {
    launch: (channel) => {
      const failure = launchFailure(software, channel ?? HEADLESS_SHELL)
      return failure === undefined ? Promise.resolve({ close: () => Promise.resolve() }) : Promise.reject(new Error(failure))
    },
    browsersRoot: () => '/doubled/ms-playwright',
    install: () => {
      software.downloads.push('chromium')
      if (software.browserFailure === undefined) software.browsers.add(HEADLESS_SHELL)
      return Promise.resolve(spawned(software.browserFailure))
    },
    host: {
      isRoot: false,
      nodePath: 'node',
      playwrightCli: () => '/doubled/playwright/cli.js',
      run: (command, commandArguments) => {
        software.commands.push([command, ...commandArguments])
        return Promise.resolve({ ...spawned(undefined), stdout: `Missing system dependencies (1):\n  ${HOST_PACKAGE}\n` })
      },
    },
  }
}

export function runtimeDoubles(software: Software): RuntimeDependencies {
  return {
    isInstalled: () => software.runtime,
    root: () => '/doubled/mcp-dist',
    install: () => {
      software.downloads.push('runtime')
      software.runtime = software.runtimeFailure === undefined
      return Promise.resolve(spawned(software.runtimeFailure))
    },
  }
}

/**
描画の前のブラウザの起動。起動できるブラウザが無いと失敗する
*/
export async function startBrowser(software: Software): Promise<void> {
  const browser = await launchChromium(chromiumDoubles(software).launch)
  await browser.close()
}

// 描画のテストダブル。起動できるブラウザがあるときだけ、ファイルを作成する
async function draw(software: Software, outputPath: string, content: string): Promise<void> {
  await startBrowser(software)
  await writeFile(outputPath, content)
}

function toolsWith(world: AssertWorld, software: Software): readonly ToolDefinition[] {
  const chromium = chromiumDoubles(software)
  return [
    {
      ...drawioCreateTool,
      handler: (input, call, context) => handleDrawioCreate(input, call, context, {
        chromium,
        url: { ...drawioUrlDefaultDependencies(), capturePng: async (_xml, outputPath) => {
          await draw(software, outputPath, 'png')
          return []
        } },
      }),
    },
    {
      ...drawioExportTool,
      handler: (input, call, context) => handleDrawioExport(input, call, context, {
        chromium,
        export: {
          ...drawioExportDefaultDependencies(),
          exportSvg: () => Promise.resolve(DOUBLED_SVG),
          exportPdf: (_svg, outputPath) => draw(software, outputPath, 'pdf'),
        },
      }),
    },
    slideCreateTool(() => ({
      ...slideCreateDefaultDependencies(),
      themeStoreRoot: () => path.join(world.runDirectory, 'themes'),
      fetchTheme: () => {
        const directory = path.join(world.runDirectory, 'fetched-theme')
        cpSync(FIXTURE_THEME, directory, { recursive: true })
        return Promise.resolve({ name: 'slidev-theme-pecotv-test-declared', directory, reused: false })
      },
    }), () => runtimeDoubles(software)),
  ]
}

/**
ソフトウェアの状態を変更し、その状態のテストダブルを使うツールを呼び出せるようにする
*/
function arrange(world: AssertWorld, change: (software: Software) => void): void {
  const software = softwares.get(world) ?? createSoftware()
  softwares.set(world, software)
  change(software)
  mkdirSync(world.childCwd, { recursive: true })
  useCaller(world, async (name, input) => {
    const client = await connectInProcess(world, toolsWith(world, software))
    const theme = input['theme']
    return await client.callTool({
      name,
      arguments: localizeInput(world, { ...input, ...(typeof theme === 'string' && { theme: theme.replace('<リポジトリの URL>', () => THEME_URL) }) }),
    })
  })
}

function softwareOf(world: AssertWorld): Software {
  const software = softwares.get(world)
  if (software === undefined) throw new Error('先に Given でソフトウェアの状態を用意してください')
  return software
}

Given('実行時依存がインストールされていない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.runtime = false
  })
})

Given('実行時依存がインストールされておらず、npm のレジストリに接続できない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.runtime = false
    software.runtimeFailure = NPM_UNREACHABLE
  })
})

Given(/^`\/work\/flow\.drawio` に図が保存されていて、ブラウザがインストールされていない$/, function (this: AssertWorld) {
  placeDiagram(this)
  arrange(this, (software) => {
    software.browsers.clear()
  })
})

Given('利用者の環境に、ブラウザがインストールされていない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.browsers.clear()
  })
})

Given('Chromium のダウンロード元に接続できない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.browserFailure = 'Error: getaddrinfo ENOTFOUND cdn.playwright.dev'
  })
})

Given('プロキシが TLS の通信を復号し、プロキシの認証局の証明書は `NODE_EXTRA_CA_CERTS` に指定されていない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.browserFailure = 'Error: self signed certificate in certificate chain'
  })
})

Given('Edge がインストールされていて、Chrome と Playwright の Chromium はインストールされていない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.browsers.add('msedge')
  })
})

Given('Chrome がインストールされているが、組織のポリシーのために、ツールから起動できない', function (this: AssertWorld) {
  arrange(this, (software) => {
    software.browsers.add('chrome')
    software.blocked.add('chrome')
  })
})

Given('Edge と Playwright の Chromium はインストールされていない', function (this: AssertWorld) {
  const { browsers } = softwareOf(this)
  assert.deepEqual([browsers.has('msedge'), browsers.has(HEADLESS_SHELL)], [false, false])
})

Given('利用者は、apt でパッケージを管理する Linux を使用し、パスワード無しで `sudo` を使用できる', function (this: AssertWorld) {
  // run のテストダブルは、sudo を含むすべてのコマンドに成功を返す
  arrange(this, (software) => {
    software.commands.length = 0
  })
})

Given('Chrome と Edge がインストールされておらず、Chromium の起動に必要な OS のライブラリ `{word}` もインストールされていない', function (this: AssertWorld, library: string) {
  arrange(this, (software) => {
    software.missingLibrary = library
  })
})

function assertCreated(world: AssertWorld, files: readonly string[]): void {
  assert.deepEqual(
    { isError: resultOf(world)['isError'] === true, created: files.filter(file => existsSync(inWork(world, file))) },
    { isError: false, created: files },
    JSON.stringify(resultOf(world)),
  )
}

Then(/^結果はエラーにならず、`(\/work\/[^`]+)` が作成される$/, function (this: AssertWorld, file: string) {
  assertCreated(this, [file])
})

Then(/^(?:結果はエラーにならず、)?`(\/work\/[^`]+)` と `(\/work\/[^`]+)` が作成される$/, function (this: AssertWorld, first: string, second: string) {
  assertCreated(this, [first, second])
})

Then('Playwright の Chromium はダウンロードされない', function (this: AssertWorld) {
  assert.deepEqual(softwareOf(this).downloads, [])
})

Then(/^Playwright の Chromium がダウンロードされ、`(\/work\/[^`]+)` が作成される$/, function (this: AssertWorld, file: string) {
  assert.deepEqual({ downloads: softwareOf(this).downloads, created: existsSync(inWork(this, file)) }, { downloads: ['chromium'], created: true }, JSON.stringify(resultOf(this)))
})

function assertDetail(world: AssertWorld, ...patterns: readonly RegExp[]): void {
  const detail = String(structuredOf(world)['detail'])
  assert.deepEqual(patterns.filter(pattern => !pattern.test(detail)), [], detail)
}

Then('結果の `detail` に、`{word}` と、`apt-get install` を含むコマンドが記載される', function (this: AssertWorld, library: string) {
  const detail = String(structuredOf(this)['detail'])
  const [, command = ''] = detail.split('sudo apt-get install', 2)
  assert.deepEqual([detail.includes(library), command.includes(HOST_PACKAGE)], [true, true], detail)
})

Then('OS に新しいパッケージはインストールされない', function (this: AssertWorld) {
  // 実行してよいのは、不足するパッケージの名前を調べる --dry-run だけ
  assert.deepEqual(softwareOf(this).commands.filter(command => !command.includes('--dry-run') || command.includes('sudo')), [])
})

Then('結果の `detail` に、`npm install` の失敗と、ネットワークとプロキシの設定の確認が記載される', function (this: AssertWorld) {
  assertDetail(this, /npm install/, /check network reachability/, /proxy settings/)
})

Then('結果の `detail` に、ネットワークとプロキシの設定の確認が記載される', function (this: AssertWorld) {
  assertDetail(this, /check network reachability/, /proxy settings/)
})

Then('インストールしているソフトウェアの名前を記載した進捗の通知が届く', function (this: AssertWorld) {
  const notices = noticesOf(this)
  assert.deepEqual([/installing runtime dependencies \(@slidev\/cli/, /downloading Chromium/].filter(pattern => notices.every(notice => !pattern.test(notice))), [], notices.join('\n'))
})

Then('結果の `detail` に、`NODE_EXTRA_CA_CERTS` に認証局の証明書を指定する案内が記載される', function (this: AssertWorld) {
  assertDetail(this, /set NODE_EXTRA_CA_CERTS to the path of a PEM file that contains the proxy's CA/)
})

function downloadWarnings(world: AssertWorld): readonly string[] {
  return warningsOf(world).map(String).filter(warning => warning.includes('download'))
}

Then('ブラウザのダウンロードの失敗が、警告に記載される', function (this: AssertWorld) {
  assertPngFailed(this)
  assert.equal(downloadWarnings(this).length, 1, JSON.stringify(warningsOf(this)))
})

Then('ネットワークとプロキシの設定の確認が、警告で案内される', function (this: AssertWorld) {
  const guides = downloadWarnings(this).filter(warning => /check network reachability[\s\S]*proxy settings/.test(warning))
  assert.equal(guides.length, 1, JSON.stringify(warningsOf(this)))
})
