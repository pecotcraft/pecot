// tools/list に載る 11 ツールのテスト。フックが呼ぶツールは、公開することだけを見る（応答は file-tools.test.ts）。
// annotations の期待結果は、定義書 (interface/authored.yaml) の effects と idempotent の転記。

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { z } from 'zod'

import type { Tool } from '@modelcontextprotocol/server'
import { createChromiumCacheDirectory, removeChromiumCacheDirectory } from '../../../tests/_helpers/chromium-cache.js'
import { allTools } from '../tools/index.js'
import { attachJson } from '../../../tests/_helpers/attach.js'
import { isRecord } from '../../../tests/_helpers/records.js'
import { verifies } from '../../../tests/_helpers/verifies.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { closeMcp, connectMcp, type ConnectedMcp } from './_client.js'
import { compareStrings } from '../../domain/_shared/compare-strings.js'
import { explains } from '../../../tests/_helpers/explains.js'

/**
JSON Schema の scalar 型 (期待する表の「型」列)。integer は z.number().int() が落ちる先。
*/
type ParameterType = 'string' | 'boolean' | 'number' | 'integer'

interface ToolContract {
  readonly name: string
  /**
  inputSchema のプロパティ全集合と型。期待する表の行と 1:1 で、CLI の --json は含めない。
  */
  readonly parameters: Readonly<Record<string, ParameterType>>
  /**
  必須パラメータ。
  */
  readonly required: readonly string[]
  /**
  絶対パス必須のパス型パラメータ (*_path / *_dir)。description に「絶対パス」を明記する。
  */
  readonly pathParameters: readonly string[]
  /**
  列挙値を持つパラメータ。zod は z.enum で表現する (JSON Schema の enum になる)。
  */
  readonly enums: Readonly<Record<string, readonly string[]>>
  /**
  既定値を持つパラメータと、その値。ここに無いパラメータは default を持ってはならない。
  */
  readonly defaults: Readonly<Record<string, string | boolean>>
  /**
  readOnlyHint の値。書き込むツールは false を明示する。
  */
  readonly readOnly: boolean
  /**
  destructiveHint: true を要求するか。読むだけのツールは destructiveHint を持たない。
  */
  readonly destructive: boolean
  /**
  idempotentHint の値。読むだけのツールは idempotentHint を持たない。
  */
  readonly idempotent: boolean | undefined
  /**
  ネットワーク到達の可能性があるか。false のツールは openWorldHint: false を明示する。
  */
  readonly openWorld: boolean
}

const TRANSITION_TYPES = ['fade', 'morph']
const MORPH_OPTIONS = ['byObject', 'byWord', 'byChar']

const generatedPath = path.resolve(import.meta.dirname, '../../../../interface/generated.json')

// ツール名に当たる定義書の項目の mcp.title を返す
function generatedTitleOf(tool: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(generatedPath, 'utf8'))
  const entries: unknown[] = isRecord(parsed) && Array.isArray(parsed['entries']) ? parsed['entries'] : []
  const entry = entries.find(item => isRecord(item) && isRecord(item['surfaces']) && isRecord(item['surfaces']['mcp']) && item['surfaces']['mcp']['tool'] === tool)
  return isRecord(entry) && isRecord(entry['mcp']) ? entry['mcp']['title'] : undefined
}

const TOOL_CONTRACTS: readonly ToolContract[] = [
  {
    name: 'slide_create',
    parameters: {
      project_dir: 'string',
      theme: 'string',
      force: 'boolean',
    },
    required: ['project_dir', 'theme'],
    pathParameters: ['project_dir'],
    enums: {},
    defaults: { force: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    // git でテーマを取得するため、ネットワークに到達しうる。
    openWorld: true,
  },
  {
    name: 'slide_convert',
    parameters: {
      project_dir: 'string',
      out_path: 'string',
      theme: 'string',
      spacing_json_path: 'string',
      href_json_path: 'string',
      transition_type: 'string',
      transition_duration_ms: 'integer',
      morph_option: 'string',
      cache: 'boolean',
    },
    required: ['project_dir'],
    pathParameters: ['project_dir', 'out_path', 'spacing_json_path', 'href_json_path'],
    enums: { transition_type: TRANSITION_TYPES, morph_option: MORPH_OPTIONS },
    defaults: { cache: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  {
    name: 'slide_sync',
    parameters: {
      dir: 'string',
      theme: 'string',
      node_modules_only: 'boolean',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: { node_modules_only: false },
    readOnly: false,
    destructive: true,
    idempotent: true,
    // theme と node_modules_only は、テーマを git で取得しうる。
    openWorld: true,
  },
  {
    name: 'slide_lint',
    parameters: {
      dir: 'string',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: {},
    readOnly: true,
    destructive: false,
    idempotent: undefined,
    openWorld: false,
  },
  {
    // `--remote` で全インタフェースに LISTEN する dev サーバを起こすため、openWorldHint は
    // 明示しない (「ネットワークに到達しないことが確定する」ツールではない)。
    name: 'slide_dev',
    parameters: {
      dir: 'string',
      port: 'integer',
      stop: 'boolean',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: { stop: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    openWorld: true,
  },
  {
    name: 'slide_page',
    parameters: {
      layout: 'string',
      dir: 'string',
      file: 'string',
      force: 'boolean',
    },
    required: ['layout', 'dir', 'file'],
    pathParameters: ['dir'],
    enums: {},
    defaults: { force: false },
    readOnly: false,
    destructive: true,
    idempotent: false,
    openWorld: false,
  },
  {
    name: 'slide_theme',
    parameters: {
      dir: 'string',
    },
    required: ['dir'],
    pathParameters: ['dir'],
    enums: {},
    defaults: {},
    readOnly: true,
    destructive: false,
    idempotent: undefined,
    openWorld: false,
  },
  {
    name: 'drawio_create',
    parameters: {
      input_path: 'string',
      mode: 'string',
      out_path: 'string',
      png: 'boolean',
      theme: 'string',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'out_path'],
    enums: { mode: ['view', 'edit'] },
    defaults: { mode: 'view', png: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  {
    name: 'drawio_export',
    parameters: {
      input_path: 'string',
      icons_dir: 'string',
      out_path: 'string',
      print_hash: 'boolean',
      pdf: 'boolean',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'icons_dir', 'out_path'],
    enums: {},
    defaults: { print_hash: false, pdf: true },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
  {
    name: 'evidence_create',
    parameters: {
      input_path: 'string',
      out_path: 'string',
    },
    required: ['input_path'],
    pathParameters: ['input_path', 'out_path'],
    enums: {},
    defaults: {},
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: false,
  },
  {
    // 引数を取らない唯一のツール。Chromium を取得するので openWorld。
    name: 'runtime_setup',
    parameters: {},
    required: [],
    pathParameters: [],
    enums: {},
    defaults: {},
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
  },
]

/**
フックが呼ぶツール。共通の 4 項目と相対パスの拒否を持たないので、TOOL_CONTRACTS に入れない。
*/
const HOOK_TOOL_NAMES = ['file_lint', 'file_validate', 'file_brief']

/**
全ツールの outputSchema が持つ共通の項目。ツールの項目はツールごとに宣言する。
*/
const COMMON_OUTPUT_ITEMS = ['detail', 'kind', 'log', 'warnings']

const RequiredBranchSchema = z.looseObject({ required: z.array(z.string()) })
const OutputBranchesSchema = z.looseObject({ anyOf: z.array(RequiredBranchSchema) })

// src/mcp/tests → cli/。実在しないディレクトリを起点に、実処理が即失敗する入力を作る。
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const MISSING_DIRECTORY = path.join(CLI_ROOT, 'no-such-dir-980')

/**
相対パスの確認を突く値。実処理まで進めば「入力不在」の失敗になる。
*/
const RELATIVE_PATH = 'no-such-dir-980/probe'
/**
slide_create の theme に渡す値。タグが無いため、取得の前に usage error で止まる。
*/
const NO_TAG_THEME = 'git+https://example.invalid/org/theme.git'
/**
タグ付きの git の指定。生成先が既にあれば取得の前に止まる (ネットワークには出ない)。
*/
const TAGGED_THEME = 'git+https://example.invalid/org/theme.git#v1.0.0'
/**
相対パスの確認の対象外にしたいパス引数へ入れる値。
*/
const ABSOLUTE_PATH = path.join(MISSING_DIRECTORY, 'probe')

/**
即失敗テーブルの対象外にするツール。`runtime_setup` は入力起因の即失敗を作れず（応答は src/mcp/tools/tests/setup.test.ts が見る）、`slide_theme` は出力を捕捉しない。
*/
const NO_FAST_FAILURE = new Set(['runtime_setup', 'slide_theme'])

/**
実処理に入って即座に失敗する引数。失敗の結果の形を一律で見るために使う。
成功時の呼び出しは実 build / LibreOffice を起こし、e2e 相当の重さになる。
*/
const FAST_FAILURES: readonly { readonly name: string, readonly arguments: Readonly<Record<string, unknown>> }[] = [
  // タグの無いテーマの指定は、取得と生成先のどちらよりも先に弾かれる。
  { name: 'slide_create', arguments: { project_dir: path.join(MISSING_DIRECTORY, 'deck'), theme: NO_TAG_THEME } },
  {
    name: 'slide_convert',
    arguments: {
      project_dir: path.join(MISSING_DIRECTORY, 'deck'),
      out_path: path.join(MISSING_DIRECTORY, 'deck.pptx'),
    },
  },
  { name: 'slide_sync', arguments: { dir: path.join(MISSING_DIRECTORY, 'talk') } },
  { name: 'slide_lint', arguments: { dir: path.join(MISSING_DIRECTORY, 'talk') } },
  // 実在しない talk-dir は spawn する前に弾かれる (dev サーバの ready 待ちには入らない)。
  { name: 'slide_dev', arguments: { dir: path.join(MISSING_DIRECTORY, 'talk') } },
  // 実在しない talk-dir はテーマを引く前に弾かれる (参照 yaml も開かない)。
  {
    name: 'slide_page',
    arguments: { layout: 'two-column', dir: path.join(MISSING_DIRECTORY, 'talk'), file: 'probe' },
  },
  { name: 'drawio_create', arguments: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio') } },
  {
    name: 'drawio_export',
    arguments: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio'), icons_dir: MISSING_DIRECTORY },
  },
  { name: 'evidence_create', arguments: { input_path: path.join(MISSING_DIRECTORY, 'spec.json') } },
]

/**
Windows 形式の表記 2 種。どちらも `<mount root>/c/pecotv-1094/missing` に畳まれる（バックスラッシュ区切りとスラッシュ区切りのクライアントがある）。
*/
const WINDOWS_PATHS = [String.raw`C:\pecotv-1094\missing`, 'C:/pecotv-1094/missing']

/**
Windows 形式の変換を観測するための、ツールごとの基本の引数。FAST_FAILURES と分けているのは、変換後のパスが応答に現れるところまで見たいため。
*/
const WINDOWS_BASE_ARGUMENTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  slide_create: { project_dir: path.join(MISSING_DIRECTORY, 'deck'), theme: TAGGED_THEME },
  slide_convert: { project_dir: path.join(MISSING_DIRECTORY, 'deck') },
  slide_sync: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  slide_lint: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  slide_dev: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  slide_page: { layout: 'two-column', dir: path.join(MISSING_DIRECTORY, 'talk'), file: 'probe' },
  slide_theme: { dir: path.join(MISSING_DIRECTORY, 'talk') },
  drawio_create: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio') },
  drawio_export: { input_path: path.join(MISSING_DIRECTORY, 'diagram.drawio'), print_hash: true },
  evidence_create: { input_path: path.join(MISSING_DIRECTORY, 'spec.json') },
  runtime_setup: {},
}

/**
パス引数が 1 件のツール。変換後の値が下流の応答に現れることで観測する。
*/
const SINGLE_PATH_CONTRACTS = TOOL_CONTRACTS.filter(contract => contract.pathParameters.length === 1)

/**
SINGLE_PATH_CONTRACTS の各ツールが、変換後のパス (実在する空ディレクトリ) を受け取って実処理へ進み、即座に失敗する reason (#1094 F-15)。
空ディレクトリを受理する方向へ挙動が変わると、このテーブルとの不一致で落ちる。気付かないと、実 scaffold / dev サーバ起動を伴う重いテストへ静かに変わる。
*/
const SINGLE_PATH_IMMEDIATE_FAILURE: Readonly<Record<string, string>> = {
  slide_create: 'dest-exists',
  slide_sync: 'not-talk-dir',
  slide_lint: 'not-talk-dir',
  slide_dev: 'slides-md-not-found',
  slide_page: 'theme-none',
  slide_theme: 'theme-none',
}

/**
パス引数が 2 件以上のツール。拒否結果の convertedPaths で観測する。
*/
const MULTI_PATH_CONTRACTS = TOOL_CONTRACTS.filter(contract => contract.pathParameters.length > 1)

function windowsBaseArgumentsOf(name: string): Readonly<Record<string, unknown>> {
  // eslint-disable-next-line security/detect-object-injection -- name は本ファイルの期待結果テーブル由来
  const base = WINDOWS_BASE_ARGUMENTS[name]
  if (base === undefined) throw new Error(`${name} の基盤引数が未定義です`)
  return base
}

function sorted(values: readonly string[]): readonly string[] {
  return values.toSorted(compareStrings)
}

/**
tools/call の structuredContent を Record として取り出す。
*/
function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

/**
JSON Schema のプロパティ 1 件を Record として取り出す。
*/
function propertyOf(schema: Readonly<Record<string, unknown>> | undefined, name: string): Record<string, unknown> {
  // eslint-disable-next-line security/detect-object-injection -- name は本ファイルの期待結果テーブル由来の定数
  const property = schema?.[name]
  if (!isRecord(property)) throw new Error(`JSON Schema に ${name} がありません`)
  return property
}

describe('MCP ツール (tools/list)', () => {
  let listedResult: unknown
  let listed: readonly Tool[] = []
  let connected: ConnectedMcp | undefined
  // 即失敗テーブルは chromium 依存ツールも実処理へ入れ、出力捕捉を観測する。
  // そのため、取得済みに固定する
  // （未取得だと実行時ガードが捕捉前に返す。ガード自体は tools/tests/chromium-guard.test.ts が見る）。
  let chromiumCacheDirectory = ''
  // Windows 形式の変換先。実行ホストが WSL でも `C:\` 実体へ書かないよう mount root を差し替える。
  let mountRoot = ''
  let convertedPath = ''

  beforeAll(async () => {
    chromiumCacheDirectory = createChromiumCacheDirectory(true)
    mountRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-1094-mount-'))
    convertedPath = path.join(mountRoot, 'c', 'pecotv-1094', 'missing')
    // 実体を置くのは、変換後のパスが下流の応答に現れる失敗 (既存ディレクトリ / talk-dir でない) まで進ませるため。
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp で作った tmp 配下の固定名
    mkdirSync(convertedPath, { recursive: true })
    connected = await connectMcp(allTools())
    const result = await connected.client.listTools()
    listedResult = result
    listed = result.tools
  })

  beforeEach(() => {
    vi.stubEnv('PLAYWRIGHT_BROWSERS_PATH', chromiumCacheDirectory)
    vi.stubEnv('PECOTV_WSL_MOUNT_ROOT', mountRoot)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    if (connected !== undefined) await closeMcp(connected)
    removeChromiumCacheDirectory(chromiumCacheDirectory)
    rmSync(mountRoot, { recursive: true, force: true })
  })

  function client(): ConnectedMcp['client'] {
    if (connected === undefined) throw new Error('サーバへ接続できていません')
    return connected.client
  }

  // 全体を見るテストは tools/list の全体を、1 つのツールを見るテストはその項目だけを添付する。
  function allListed(): readonly Tool[] {
    attachJson('tools/list の結果', listedResult)
    return listed
  }

  function toolOf(name: string): Tool {
    const found = listed.find(tool => tool.name === name)
    if (found === undefined) throw new Error(`tools/list に ${name} が載っていません`)
    attachJson(`${name} の tools/list の項目`, found)
    return found
  }

  it('表どおりの 11 件と、フックが呼ぶ 3 件のツールを公開する', async () => {
    await explains('MCP サーバーが公開するツールの一覧（`tools/list`）のテストです。期待する表に定めた 11 件と、フックが呼ぶ 3 件のツールが過不足なく公開されることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果がある', () => listed)
    const all = whenStepSync('tools/list の全体を取り出す', () => allListed())

    thenStepSync('ツールの件数と名前が、表の 11 件とフックが呼ぶ 3 件に一致する', () => {
      expect(all).toHaveLength(TOOL_CONTRACTS.length + HOOK_TOOL_NAMES.length)
      expect(sorted(all.map(tool => tool.name))).toEqual(sorted([...TOOL_CONTRACTS.map(contract => contract.name), ...HOOK_TOOL_NAMES]))
    })
  })

  it.each(TOOL_CONTRACTS)('$name の inputSchema が期待する表と一致する', async (contract) => {
    await explains('ツールの入力スキーマ（`inputSchema`）のテストです。パラメーターの名前、型、必須かどうか、選択肢が期待する表と一致し、すべてのパラメーターに説明があることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const tool = whenStepSync('tools/list からツールの項目を取り出す', () => toolOf(contract.name))
    const properties = tool.inputSchema.properties

    thenStepSync('パラメーターの名前と必須の集合が表と一致する', () => {
      expect(sorted(Object.keys(properties ?? {}))).toEqual(sorted(Object.keys(contract.parameters)))
      expect(sorted(tool.inputSchema.required ?? [])).toEqual(sorted(contract.required))
    })

    thenStepSync('パラメーターの型が表と一致し、すべてに説明がある', () => {
      for (const [name, type] of Object.entries(contract.parameters)) {
        const property = propertyOf(properties, name)
        expect(property['type']).toBe(type)
        // description はエージェントが引数を決める唯一の手掛かりなので全パラメータに要る。
        expect(typeof property['description']).toBe('string')
        expect(property['description']).not.toBe('')
      }
    })

    thenStepSync('列挙値の選択肢が表と一致する', () => {
      for (const [name, values] of Object.entries(contract.enums)) {
        expect(propertyOf(properties, name)['enum']).toEqual(values)
      }
    })
  })

  it.each(TOOL_CONTRACTS)('$name の inputSchema が期待する表どおりの既定値を持つ', async (contract) => {
    await explains('ツールの入力スキーマ（`inputSchema`）の既定値のテストです。既定値を持つパラメーターの名前と値が、期待する表と一致することを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const properties = whenStepSync('tools/list から入力スキーマのパラメーターを取り出す', () => toolOf(contract.name).inputSchema.properties ?? {})

    thenStepSync('既定値を持つパラメーターの集合と値が表と一致する', () => {
      // 期待する表に無いパラメータが既定値を持ってしまう退行も見たいので、集合として比べる。
      const withDefault = Object.entries(properties)
        .filter(([, property]) => isRecord(property) && 'default' in property)
        .map(([name]) => name)
      expect(sorted(withDefault)).toEqual(sorted(Object.keys(contract.defaults)))

      for (const [name, value] of Object.entries(contract.defaults)) {
        expect(propertyOf(properties, name)['default']).toEqual(value)
      }
    })
  })

  it.each(TOOL_CONTRACTS)('$name のパスを指定するパラメータの description に、絶対パスが必要であることと Windows 形式も使えることが書いてある', async (contract) => {
    await explains('パスを指定するパラメーターの説明文のテストです。説明文に、絶対パスが必要であることと、Windows 形式のパスも指定できることが書かれていることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const properties = whenStepSync('tools/list からパスのパラメーターを取り出す', () => toolOf(contract.name).inputSchema.properties)

    thenStepSync('説明文に Absolute path と Windows の記述がある', () => {
      for (const name of contract.pathParameters) {
        expect(propertyOf(properties, name)['description']).toContain('Absolute path')
        // 受理する形は description が唯一の手掛かりなので、Windows 形式も同じ行に書く (#1094)。
        expect(propertyOf(properties, name)['description']).toContain('Windows')
      }
    })
  })

  it.for(TOOL_CONTRACTS)('$name のパスを指定するパラメータに相対パスを渡すと、実際の処理の前に invalid-path で失敗する', async (contract, context) => {
    await verifies(context, 'PV-COMMON-03')
    // 必須パラメータは絶対パスで埋め、対象の 1 件だけを相対パスにする。
    // 実処理まで進めば結果は「入力不在」の失敗なので、invalid-path を返すこと自体が実行前の拒否の証拠になる。
    await explains('パスを指定するパラメーターに相対パスを渡した場合のテストです。実際の処理へ進む前に、`invalid-path` の失敗となり、対象のパラメーター名と絶対パスの必要性を示すメッセージが返ることを確認します。')
    const absoluteRequired = givenStepSync('必須のパラメーターを絶対パスで埋めた引数がある', () => Object.fromEntries(contract.required.map(name => [name, ABSOLUTE_PATH])))

    const calls = await whenStep('パス引数を 1 件ずつ相対パスにして呼ぶ', async () => {
      const results: { readonly name: string, readonly called: Awaited<ReturnType<ConnectedMcp['client']['callTool']>> }[] = []
      for (const name of contract.pathParameters) {
        results.push({
          name,
          called: await client().callTool({
            name: contract.name,
            arguments: { ...absoluteRequired, [name]: RELATIVE_PATH },
          }),
        })
      }
      return results
    })

    thenStepSync('invalid-path の失敗になり、detail が絶対パスの必要性を示す', () => {
      for (const { name, called } of calls) {
        const { detail, ...structured } = structuredOf(called)

        expect(called.isError, `${contract.name}.${name}`).toBe(true)
        expect(structured, `${contract.name}.${name}`).toStrictEqual({
          invalidPaths: [`${name}=${RELATIVE_PATH}`],
          kind: 'invalid-path',
        })
        expect(String(detail)).toContain('must be an absolute path')
      }
    })
  })

  it('Windows 形式のパスのテストは、パスを指定するパラメータを持つすべてのツールを対象にしている', async () => {
    await explains('Windows 形式のパスを検証する対象のテストです。検証の対象が、パスを指定するパラメーターを持つすべてのツールと一致することを確認します。')
    givenStepSync('Windows 形式のパスの検証の対象と、ツールの期待結果の表がある', () => TOOL_CONTRACTS)
    const [covered, expected] = whenStepSync('検証の対象と、パス引数を持つツールの名前を並べる', () => [
      sorted([...SINGLE_PATH_CONTRACTS, ...MULTI_PATH_CONTRACTS].map(contract => contract.name)),
      sorted(TOOL_CONTRACTS
        .filter(contract => contract.pathParameters.length > 0)
        .map(contract => contract.name)),
    ])

    thenStepSync('ツール名の並びが一致する', () => {
      expect(covered).toEqual(expected)
    })
  })

  it.for(SINGLE_PATH_CONTRACTS)('$name は Windows 形式のパスを変換して下流へ渡す', async (contract, context) => {
    await verifies(context, 'PV-COMMON-04')
    // パス引数が 1 件のツールは、変換後の値がそのまま下流へ渡るので応答 (detail やツールの項目) に現れる。
    await explains('パスを 1 つだけ指定するツールに、Windows 形式のパスを渡した場合のテストです。パスが変換されて処理に渡され、応答に変換後のパスが含まれることと、`invalid-path` にならないことを確認します。')
    // パス引数が 1 件のツールは、変換後の値がそのまま下流へ渡るので応答 (detail やツールの項目) に現れる。
    const base = givenStepSync('ツールごとの基本の引数と、変換先の空ディレクトリがある', () => windowsBaseArgumentsOf(contract.name))

    const responses = await whenStep('パス引数に Windows 形式のパスを 1 つずつ渡して呼ぶ', async () => {
      const results: { readonly label: string, readonly response: Awaited<ReturnType<ConnectedMcp['client']['callTool']>> }[] = []
      for (const windowsPath of WINDOWS_PATHS) {
        for (const name of contract.pathParameters) {
          results.push({
            label: `${contract.name}.${name} (${windowsPath})`,
            response: await client().callTool({
              name: contract.name,
              arguments: { ...base, [name]: windowsPath },
            }),
          })
        }
      }
      return results
    })
    const structuredList = whenStepSync('応答から structuredContent を取り出す', () => responses.map(({ label, response }) => ({ label, structured: structuredOf(response) })))

    thenStepSync('応答に変換後のパスが含まれ、即時の失敗の kind が表と一致する', () => {
      for (const { label, structured } of structuredList) {
        // 変換に失敗していれば最初のガードで弾かれ、ここに invalidPaths が載る。
        expect(structured, `対象: ${label}`).not.toHaveProperty('invalidPaths')
        expect(JSON.stringify(structured), `対象: ${label}`).toContain(convertedPath)

        // 変換後のパス (実在する空ディレクトリ) を受けて実処理へ進み即座に失敗している前提を pin する (#1094 F-15)。
        // 空ディレクトリを受理する方向へ変わると、実 scaffold / dev サーバ起動を伴う重いテストへ静かに変わる。
        const expectedReason = SINGLE_PATH_IMMEDIATE_FAILURE[contract.name]
        if (expectedReason === undefined) throw new Error(`${contract.name} の即失敗 reason が SINGLE_PATH_IMMEDIATE_FAILURE に未定義です`)
        expect(structured['kind'], `対象: ${label}`).toBe(expectedReason)
      }
    })
  })

  it.for(MULTI_PATH_CONTRACTS)('$name は Windows 形式のパスを変換して受理する', async (contract, context) => {
    await verifies(context, 'PV-COMMON-04')
    // パス引数が 2 件以上のツールは、下流が out_path 等を応答に載せない場合があるため、引数ごとに 2 点で変換を観測する。
    // 1 点目は受理されること (invalidPaths が無い)、2 点目は別のパス引数を相対パスにして拒否させたときの convertedPaths (元値 → 変換後)。
    await explains('パスを複数指定するツールに、Windows 形式のパスを渡した場合のテストです。パスが受理されることと、別のパスを相対パスにして拒否させたときに、変換前後のパスが応答に含まれることを確認します。')
    // パス引数が 2 件以上のツールは、下流が out_path 等を応答に載せない場合があるため、引数ごとに 2 点で変換を観測する。
    // 1 点目は受理されること (invalidPaths が無い)、2 点目は別のパス引数を相対パスにして拒否させたときの convertedPaths (元値 → 変換後)。
    const base = givenStepSync('ツールごとの基本の引数と、変換先の空ディレクトリがある', () => windowsBaseArgumentsOf(contract.name))

    const responses = await whenStep('パス引数に Windows 形式のパスを渡した呼び出しと、相方を相対パスにした呼び出しをする', async () => {
      const results: {
        readonly label: string
        readonly name: string
        readonly windowsPath: string
        readonly companion: string
        readonly accepted: Awaited<ReturnType<ConnectedMcp['client']['callTool']>>
        readonly rejected: Awaited<ReturnType<ConnectedMcp['client']['callTool']>>
      }[] = []
      for (const windowsPath of WINDOWS_PATHS) {
        for (const name of contract.pathParameters) {
          const accepted = await client().callTool({
            name: contract.name,
            arguments: { ...base, [name]: windowsPath },
          })
          const companion = contract.pathParameters.find(other => other !== name)
          if (companion === undefined) throw new Error(`${contract.name}.${name} に相方のパス引数がありません`)
          const rejected = await client().callTool({
            name: contract.name,
            arguments: { ...base, [name]: windowsPath, [companion]: RELATIVE_PATH },
          })
          results.push({ label: `${contract.name}.${name} (${windowsPath})`, name, windowsPath, companion, accepted, rejected })
        }
      }
      return results
    })

    thenStepSync('受理され、拒否の応答の convertedPaths に変換前後のパスが入る', () => {
      for (const { label, name, windowsPath, companion, accepted, rejected } of responses) {
        expect(structuredOf(accepted), `対象: ${label}`).not.toHaveProperty('invalidPaths')

        const { detail, ...rest } = structuredOf(rejected)
        expect(rest, `対象: ${label}`).toStrictEqual({
          invalidPaths: [`${companion}=${RELATIVE_PATH}`],
          convertedPaths: { [name]: { from: windowsPath, to: convertedPath } },
          kind: 'invalid-path',
        })
        expect(String(detail)).toContain('must be an absolute path')
      }
    })
  })

  it('drawio_create の out_path に Windows 形式のパスを指定すると、変換後のパスに出力し、file に変換後のパスを返す', async () => {
    // 直前の 2 テストは受理 (invalidPaths 無し) までしか見ず、out_path が下流で使われることは evidence_create の E2E だけが見ていた。
    // 対象は drawio_create / drawio_export / slide_convert の out_path。
    // Chromium が要らない設定 (png: false) の drawio_create を 1 件足す。
    await explains('`drawio_create` の出力先（`out_path`）に Windows 形式のパスを指定した場合のテストです。変換後のパスの配下に出力され、応答の `file` に変換後のパスが含まれることを確認します。')
    // 直前の 2 テストは受理 (invalidPaths 無し) までしか見ず、out_path が下流で使われることは evidence_create の E2E だけが見ていた。
    // 対象は drawio_create / drawio_export / slide_convert の out_path。
    // Chromium が要らない設定 (png: false) の drawio_create を 1 件足す。
    const { inputPath, windowsOutPath, expectedOutPath } = givenStepSync('変換元の図と、Windows 形式の出力先と、変換後の出力先がある', () => ({
      inputPath: path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio'),
      windowsOutPath: String.raw`C:\pecotv-1094\missing\diagram.drawio.html`,
      expectedOutPath: path.join(convertedPath, 'diagram.drawio.html'),
    }))

    const response = await whenStep('out_path に Windows 形式のパスを指定して drawio_create を呼ぶ', async () => client().callTool({
      name: 'drawio_create',
      arguments: { input_path: inputPath, out_path: windowsOutPath, png: false },
    }))
    const structured = whenStepSync('応答から structuredContent を取り出す', () => structuredOf(response))

    thenStepSync('失敗の kind が無く、file が変換後のパスになる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(structured['file']).toBe(expectedOutPath)
    })
  })

  it.each(TOOL_CONTRACTS)('$name の outputSchema は、宣言した項目だけを許す object で、共通の 4 項目を持ち、成功の必須項目か kind と detail のどちらかを求める', async (contract) => {
    await explains('ツールの出力スキーマ（`outputSchema`）の構造のテストです。宣言していない項目を許さない `object` であり、共通の 4 項目を持ち、`anyOf` で成功時の必須項目か `kind` と `detail` のいずれかを求めることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const outputSchema = whenStepSync('tools/list から出力スキーマを取り出す', () => toolOf(contract.name).outputSchema)
    const { names, success, failure, anyOf } = whenStepSync('出力スキーマの項目名と anyOf の 2 分岐を取り出す', () => {
      const properties = outputSchema?.['properties']
      const parsed = OutputBranchesSchema.parse(outputSchema)
      const [first, second] = parsed.anyOf
      return { names: Object.keys(isRecord(properties) ? properties : {}), success: first, failure: second, anyOf: parsed.anyOf }
    })

    thenStepSync('出力スキーマが宣言した項目だけを許し、成功の必須項目か kind と detail を求める', () => {
      expect(outputSchema?.['type']).toBe('object')
      expect(names).toEqual(expect.arrayContaining(COMMON_OUTPUT_ITEMS))
      expect(outputSchema?.['additionalProperties']).toBe(false)
      expect(outputSchema).not.toHaveProperty('required')
      expect(anyOf).toHaveLength(2)
      expect(success?.required.length).toBeGreaterThan(0)
      expect(names).toEqual(expect.arrayContaining(success?.required ?? []))
      expect(success?.required).not.toEqual(expect.arrayContaining(['kind']))
      expect(failure).toEqual({ required: ['kind', 'detail'] })
      // JSON Schema の boolean スキーマ（true）を出さない。
      expect(JSON.stringify(outputSchema)).not.toMatch(/:true[,\}]/v)
    })
  })

  it.each(TOOL_CONTRACTS)('$name の outputSchema は、共通の 4 項目を省略可の型で持つ', async (contract) => {
    await explains('ツールの出力スキーマ（`outputSchema`）の共通項目のテストです。`warnings`、`kind`、`detail`、`log` の 4 項目が、それぞれ決まった型で定義されていることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const properties = whenStepSync('tools/list から出力スキーマの項目を取り出す', () => toolOf(contract.name).outputSchema?.['properties'])

    thenStepSync('共通の 4 項目が決まった型で定義されている', () => {
      expect(properties).toMatchObject({
        warnings: { type: 'array', items: { type: 'string' } },
        kind: { type: 'string' },
        detail: { type: 'string' },
        log: { type: 'string' },
      })
    })
  })

  it.each(TOOL_CONTRACTS)('$name の annotations が実行判断のヒントを持つ', async (contract) => {
    await explains('ツールの `annotations` のテストです。`readOnlyHint`・`destructiveHint`・`idempotentHint`・`openWorldHint` が、期待する表に定めた値と一致することを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const annotations = whenStepSync('tools/list から annotations を取り出す', () => toolOf(contract.name).annotations ?? {})

    thenStepSync('4 つのヒントが期待する表の値と一致する', () => {
      expect(annotations.readOnlyHint === contract.readOnly).toBe(true)
      expect(annotations.destructiveHint).toBe(contract.destructive ? true : undefined)
      expect(annotations.idempotentHint).toBe(contract.idempotent)
      expect(annotations.openWorldHint === false).toBe(!contract.openWorld)
    })
  })

  it.each(TOOL_CONTRACTS)('$name が定義書の mcp.title と同じ最上位の title と description を持つ', async (contract) => {
    await explains('ツールの題名と説明のテストです。最上位の `title` が、インタフェース定義書の `mcp.title` と同じ値で、`description` が空でないことを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果と表のツールの期待結果がある', () => contract)
    const tool = whenStepSync('tools/list からツールの項目を取り出す', () => toolOf(contract.name))
    const title = whenStepSync('定義書から mcp.title を読む', () => generatedTitleOf(contract.name))

    thenStepSync('title が定義書の mcp.title と同じで、description が空でない', () => {
      expect(title).toEqual(expect.stringMatching(/\S/))
      expect(tool.title).toBe(title)
      expect(tool.annotations?.title).toBeUndefined()
      expect(typeof tool.description).toBe('string')
      expect(tool.description).not.toBe('')
    })
  })

  it.each(['drawio_create', 'evidence_create'])('%s の description に、生成の前に文言を文章規則で確認し、違反があれば何も生成しないと書いてある', async (name) => {
    // 違反で生成されないことを、呼び出す側が description から読み取れるようにする。
    await explains('`drawio_create` と `evidence_create` の説明文のテストです。生成の前に文章規則で確認し、違反があれば何も生成しないことが、説明文に書かれていることを確認します。')
    // 違反で生成されないことを、呼び出す側が description から読み取れるようにする。
    givenStepSync('MCP サーバが接続済みで、tools/list の結果がある', () => listed)
    const tool = whenStepSync('tools/list からツールの項目を取り出す', () => toolOf(name))

    thenStepSync('説明文に文章規則の確認と、違反時に何も生成しない記述がある', () => {
      expect(tool.description).toContain('against the text rules and generates nothing if there is a violation')
    })
  })

  it('すぐに失敗するケースの表は、runtime_setup 以外のすべてのツールを対象にしている', async () => {
    await explains('すぐに失敗するケースの表のテストです。表の対象が、`runtime_setup` を除くすべてのツールと一致することを確認します。')
    givenStepSync('すぐに失敗するケースの表と、ツールの期待結果の表がある', () => FAST_FAILURES)
    const [covered, expected] = whenStepSync('表のツール名と、runtime_setup 以外のツール名を並べる', () => [
      sorted(FAST_FAILURES.map(entry => entry.name)),
      sorted(TOOL_CONTRACTS
        .map(contract => contract.name)
        .filter(name => !NO_FAST_FAILURE.has(name))),
    ])

    thenStepSync('ツール名の並びが一致する', () => {
      expect(covered).toEqual(expected)
    })
  })

  it('runtime_setup が引数を取らず、破壊的かつ外部到達として宣言されている', async () => {
    // Claude Code は annotations から自動承認の可否を組み立てるため、Chromium を
    // ダウンロードする本ツールが読み取り専用や非破壊に見えてはいけない。
    await explains('`runtime_setup` ツールの宣言のテストです。引数を持たず、`destructiveHint` と `openWorldHint` が `true` で、説明文にダウンロードの量（`120MB` と `600MB`）が書かれていることを確認します。')
    // Claude Code は annotations から自動承認の可否を組み立てるため、Chromium を
    // ダウンロードする本ツールが読み取り専用や非破壊に見えてはいけない。
    givenStepSync('MCP サーバが接続済みで、tools/list の結果がある', () => listed)
    const tool = whenStepSync('tools/list から runtime_setup の項目を取り出す', () => toolOf('runtime_setup'))

    thenStepSync('引数が無く、annotations が破壊的かつ外部到達で、説明文にダウンロード量がある', () => {
      expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([])
      expect(tool.annotations?.readOnlyHint).toBe(false)
      expect(tool.annotations?.destructiveHint).toBe(true)
      expect(tool.annotations?.openWorldHint).toBe(true)
      // 何度呼んでも状態は変わらない (取得済みなら Playwright 側が skip する)。
      expect(tool.annotations?.idempotentHint).toBe(true)
      // 利用者が許可判断できるよう、いつ呼ぶかとダウンロード量を description に書く。
      // 取得対象は 2 系統 (実行時依存の永続層 / Chromium) なので両方の量を出す。
      expect(tool.description).toContain('120MB')
      expect(tool.description).toContain('600MB')
    })
  })

  it.each(FAST_FAILURES)('$name は失敗した場合に、ok や stdout などの項目を含めず、kind と detail だけを返す', async (failure) => {
    // 相対パス拒否は実処理の前に返るので、実処理へ入る引数 (絶対パスだが実在しない入力) を使う。
    await explains('実際の処理に進んで失敗した場合の応答のテストです。`ok`、`stdout`、`stderr`、`reason` などの項目を含まず、文字列の `kind` と `detail` を返すことを確認します。')
    // 相対パス拒否は実処理の前に返るので、実処理へ入る引数 (絶対パスだが実在しない入力) を使う。
    givenStepSync('実在しない絶対パスの入力がある', () => failure.arguments)
    const response = await whenStep('実在しない絶対パスの入力で呼ぶ', async () => client().callTool({
      name: failure.name,
      arguments: { ...failure.arguments },
    }))
    const structured = whenStepSync('応答から structuredContent を取り出す', () => structuredOf(response))

    thenStepSync('失敗の応答が kind と detail だけを持ち、ok や stdout などを含まない', () => {
      expect(structured, `${failure.name} が実処理へ入っていない`).not.toHaveProperty('invalidPaths')
      for (const key of ['ok', 'exitCode', 'artifacts', 'data', 'message', 'stdout', 'stderr', 'reason']) {
        expect(structured, `${failure.name}.${key}`).not.toHaveProperty(key)
      }
      expect(typeof structured['kind']).toBe('string')
      expect(typeof structured['detail']).toBe('string')
    })
  })
})
