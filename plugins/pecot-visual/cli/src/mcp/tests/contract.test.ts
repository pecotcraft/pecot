/**
@module-tag component-integration
*/
// tools/list に載る ツールのテスト。フックが呼ぶツールは、公開することだけを見る（応答は tests/interface/ のツールごとのテスト）。
// ツールごとの期待結果は tool-cases/ にある。annotations の期待結果は、定義書 (interface/authored.yaml) の effects と idempotent の転記。

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { z } from 'zod'

import type { Tool } from '@modelcontextprotocol/server'
import { attachJson } from '../../../tests/_helpers/attach.js'
import { isRecord } from '../../../tests/_helpers/records.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { closeMcp, connectMcp, PUBLISHED_TOOLS, type ConnectedMcp } from './_client.js'
import { PUBLISHED_TOOL_CASES, TOOL_CASES } from './tool-cases/index.js'
import { MISSING_DIRECTORY, type PublishedToolCase } from './tool-cases/tool-case.js'
import { compareStrings } from '../../domain/_shared/compare-strings.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

testFeature('PV-MCP-COMMON')

const generatedPath = path.resolve(import.meta.dirname, '../../../../interface/generated.json')

// ツール名に当たる定義書の項目の mcp.title を返す
function generatedTitleOf(tool: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(generatedPath, 'utf8'))
  const entries: unknown[] = isRecord(parsed) && Array.isArray(parsed['entries']) ? parsed['entries'] : []
  const entry = entries.find(item => isRecord(item) && isRecord(item['surfaces']) && isRecord(item['surfaces']['mcp']) && item['surfaces']['mcp']['tool'] === tool)
  return isRecord(entry) && isRecord(entry['mcp']) ? entry['mcp']['title'] : undefined
}

const TOOL_CONTRACTS = PUBLISHED_TOOL_CASES.map(item => ({ name: item.name, ...item.contract }))

/**
フックが呼ぶツール。共通の 4 項目と相対パスの拒否を持たないので、TOOL_CONTRACTS に入れない。
*/
const HOOK_TOOL_NAMES = TOOL_CASES.filter(item => item.isForHook === true).map(item => item.name)

/**
全ツールの outputSchema が持つ共通の項目。ツールの項目はツールごとに宣言する。
*/
const COMMON_OUTPUT_ITEMS = ['detail', 'kind', 'log', 'warnings']

const RequiredBranchSchema = z.looseObject({ required: z.array(z.string()) })
const OutputBranchesSchema = z.looseObject({ anyOf: z.array(RequiredBranchSchema) })

/**
相対パスの確認を突く値。実処理まで進めば「入力不在」の失敗になる。
*/
const RELATIVE_PATH = 'no-such-dir-980/probe'
/**
相対パスの確認の対象外にしたいパス引数へ入れる値。
*/
const ABSOLUTE_PATH = path.join(MISSING_DIRECTORY, 'probe')

/**
即失敗テーブルの対象外にするツール。`slide_theme` は出力を捕捉しない。`drawio_search` は、入力エラーのほかに失敗しない。
*/
const NO_FAST_FAILURE = new Set(['slide_theme', 'drawio_search'])

const FAST_FAILURES = PUBLISHED_TOOL_CASES.flatMap(item => item.fastFailure === undefined ? [] : { name: item.name, arguments: item.fastFailure })

/**
Windows 形式の表記 2 種。どちらも `<mount root>/c/pecotv-1094/missing` に畳まれる（バックスラッシュ区切りとスラッシュ区切りのクライアントがある）。
*/
const WINDOWS_PATHS = [String.raw`C:\pecotv-1094\missing`, 'C:/pecotv-1094/missing']

/**
パス引数が 1 件のツール。変換後の値が下流の応答に現れることで観測する。
*/
const SINGLE_PATH_CONTRACTS = TOOL_CONTRACTS.filter(contract => contract.pathParameters.length === 1)

/**
パス引数が 2 件以上のツール。拒否結果の convertedPaths で観測する。
*/
const MULTI_PATH_CONTRACTS = TOOL_CONTRACTS.filter(contract => contract.pathParameters.length > 1)

function windowsOf(name: string): NonNullable<PublishedToolCase['windows']> {
  const windows = PUBLISHED_TOOL_CASES.find(item => item.name === name)?.windows
  if (windows === undefined) throw new Error(`${name} の windows の項目が未定義です`)
  return windows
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
  // Windows 形式の変換先。実行ホストが WSL でも `C:\` 実体へ書かないよう mount root を差し替える。
  let mountRoot = ''
  let convertedPath = ''

  beforeAll(async () => {
    mountRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-1094-mount-'))
    convertedPath = path.join(mountRoot, 'c', 'pecotv-1094', 'missing')
    // 実体を置くのは、変換後のパスが下流の応答に現れる失敗 (既存ディレクトリ / Slidev のプロジェクトでない) まで進ませるため。
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp で作った tmp 配下の固定名
    mkdirSync(convertedPath, { recursive: true })
    connected = await connectMcp(PUBLISHED_TOOLS)
    const result = await connected.client.listTools()
    listedResult = result
    listed = result.tools
  })

  beforeEach(() => {
    vi.stubEnv('PECOTV_WSL_MOUNT_ROOT', mountRoot)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    if (connected !== undefined) await closeMcp(connected)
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

  it('表のツールと、フックが呼ぶツールを公開する', async () => {
    await explains('MCP サーバーが公開するツールの一覧（`tools/list`）のテストです。公開されるツールの名前が、期待する表と、フックから呼ばれるツールの一覧に一致することを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果がある', () => listed)
    const all = whenStepSync('tools/list の全体を取り出す', () => allListed())

    thenStepSync('ツールの件数と名前が、表のツールとフックが呼ぶツールに一致する', () => {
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

  it.for(TOOL_CONTRACTS)('$name のパスを指定するパラメータに相対パスを渡すと、実際の処理の前に invalid-path で失敗する', async (contract) => {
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

  it.for(SINGLE_PATH_CONTRACTS)('$name は Windows 形式のパスを変換して下流へ渡す', async (contract) => {
    // パス引数が 1 件のツールは、変換後の値がそのまま下流へ渡るので応答 (detail やツールの項目) に現れる。
    await explains('パスを 1 つだけ指定するツールに、Windows 形式のパスを渡した場合のテストです。パスが変換されて処理に渡され、応答に変換後のパスが含まれることと、`invalid-path` にならないことを確認します。')
    const base = givenStepSync('ツールごとの基本の引数と、変換先の空ディレクトリがある', () => windowsOf(contract.name).baseArguments)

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

        // 空ディレクトリを受理する方向へ変わると、実 scaffold / dev サーバ起動を伴う重いテストになるので、即座の失敗を固定する (#1094 F-15)。
        const expectedReason = windowsOf(contract.name).immediateFailure
        if (expectedReason === undefined) throw new Error(`${contract.name} の windows.immediateFailure が未定義です`)
        expect(structured['kind'], `対象: ${label}`).toBe(expectedReason)
      }
    })
  })

  it.for(MULTI_PATH_CONTRACTS)('$name は Windows 形式のパスを変換して受理する', async (contract) => {
    // パス引数が 2 件以上のツールは、下流が out_path 等を応答に載せない場合があるため、引数ごとに 2 点で変換を観測する。
    // 1 点目は受理されること (invalidPaths が無い)、2 点目は別のパス引数を相対パスにして拒否させたときの convertedPaths (元値 → 変換後)。
    await explains('パスを複数指定するツールに、Windows 形式のパスを渡した場合のテストです。パスが受理されることと、別のパスを相対パスにして拒否させたときに、変換前後のパスが応答に含まれることを確認します。')
    const base = givenStepSync('ツールごとの基本の引数と、変換先の空ディレクトリがある', () => windowsOf(contract.name).baseArguments)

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

  it.each(PUBLISHED_TOOL_CASES.filter(item => item.checksText === true).map(item => item.name))('%s の description に、生成の前に文言を文章規則で確認し、違反があれば何も生成しないと書いてある', async (name) => {
    // 違反で生成されないことを、呼び出す側が description から読み取れるようにする。
    await explains('`drawio_create` と `evidence_create` の説明文のテストです。生成の前に文章規則で確認し、違反があれば何も生成しないことが、説明文に書かれていることを確認します。')
    givenStepSync('MCP サーバが接続済みで、tools/list の結果がある', () => listed)
    const tool = whenStepSync('tools/list からツールの項目を取り出す', () => toolOf(name))

    thenStepSync('説明文に文章規則の確認と、違反時に何も生成しない記述がある', () => {
      expect(tool.description).toContain('against the text rules and generates nothing if there is a violation')
    })
  })

  it('すぐに失敗するケースの表は、slide_theme と drawio_search 以外のすべてのツールを対象にしている', async () => {
    await explains('すぐに失敗するケースの表のテストです。表の対象が、`slide_theme` と `drawio_search` を除くすべてのツールと一致することを確認します。')
    givenStepSync('すぐに失敗するケースの表と、ツールの期待結果の表がある', () => FAST_FAILURES)
    const [covered, expected] = whenStepSync('表のツール名と、対象外の 2 つを除いたツール名を並べる', () => [
      sorted(FAST_FAILURES.map(entry => entry.name)),
      sorted(TOOL_CONTRACTS
        .map(contract => contract.name)
        .filter(name => !NO_FAST_FAILURE.has(name))),
    ])

    thenStepSync('ツール名の並びが一致する', () => {
      expect(covered).toEqual(expected)
    })
  })

  it.each(FAST_FAILURES)('$name は失敗した場合に、ok や stdout などの項目を含めず、kind と detail だけを返す', async (failure) => {
    // 相対パス拒否は実処理の前に返るので、実処理へ入る引数 (絶対パスだが実在しない入力) を使う。
    await explains('実際の処理に進んで失敗した場合の応答のテストです。`ok`、`stdout`、`stderr`、`reason` などの項目を含まず、文字列の `kind` と `detail` を返すことを確認します。')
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
