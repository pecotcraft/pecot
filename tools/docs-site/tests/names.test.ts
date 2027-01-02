/**
@module-tag component-integration
*/
// generated.json の names（項目の名前の語彙）の検証。
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateDefinitions } from '../src/domain/validate.js'
import type { FileState, PluginInput } from '../src/domain/validate.js'
import { validateRepository } from '../src/validate-repository.js'
import { loadJson, loadYaml } from '../src/infra/load.js'
import { materialize } from './helpers/repository.js'
import { givenStep, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'valid', 'plugins', 'pecot-workflow', 'interface')
const PLUGINS = path.join(import.meta.dirname, '..', '..', '..', 'plugins')
const GENERATED = 'plugins/pecot-workflow/interface/generated.json'
const AUTHORED = 'plugins/pecot-workflow/interface/authored.yaml'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('record expected')
  return value
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new TypeError('array expected')
  return value
}

function okData(state: FileState): Record<string, unknown> {
  if (state.kind !== 'ok') throw new Error('fixture must load')
  return record(structuredClone(state.data))
}

async function pluginOf(name: string, directory: string): Promise<PluginInput> {
  return {
    name,
    root: `plugins/${name}`,
    dirExists: true,
    mode: 'partial',
    generated: await loadJson(path.join(directory, 'generated.json')),
    authored: await loadYaml(path.join(directory, 'authored.yaml')),
    sources: [],
  }
}

function lines(plugin: PluginInput, generated: Record<string, unknown>): string[] {
  return validateDefinitions([{ ...plugin, generated: { kind: 'ok', data: generated } }])
    .map(finding => `${finding.file}|${finding.scope ?? ''}|${finding.field ?? ''}|${finding.reason}`)
}

interface Definition {
  readonly plugin: PluginInput
  readonly data: Record<string, unknown>
}

async function definitionWith(change?: (data: Record<string, unknown>) => void): Promise<Definition> {
  const plugin = await pluginOf('pecot-workflow', FIXTURE)
  const data = okData(plugin.generated)
  change?.(data)
  return { plugin, data }
}

function entryNamed(data: Record<string, unknown>, id: string): Record<string, unknown> {
  const found = list(data['entries']).map(item => record(item)).find(item => item['id'] === id)
  if (found === undefined) throw new Error(`${id} is missing`)
  return found
}

function positions(data: Record<string, unknown>): unknown[][] {
  return list(record(data['names'])['positions']).map(item => list(item))
}

function verbIn(data: Record<string, unknown>, word: string): Record<string, unknown> {
  const found = (positions(data)[1] ?? []).map(item => record(item)).find(item => item['word'] === word)
  if (found === undefined) throw new Error(`${word} is missing`)
  return found
}

describe('names の形', () => {
  it('generated.json に names が存在しないと、names の形の誤りとして検証エラーにする', async () => {
    await explains('generated.json の `names`（項目の名前の語彙）を検証するテストです。`names` を削除した場合に、`names` に関する検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('names を消した定義書がある', () => definitionWith((data) => {
      Reflect.deleteProperty(data, 'names')
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('names の形の検証エラーを返す', () => {
      expect(result.some(line => line.startsWith(`${GENERATED}||names|`))).toBe(true)
    })
  })

  it.for([
    { label: '区切りが空白と _ のどちらでもない', change: (names: Record<string, unknown>) => { names['separator'] = '-' } },
    { label: '語の位置が空', change: (names: Record<string, unknown>) => { names['positions'] = [] } },
    { label: '語に大文字がある', change: (names: Record<string, unknown>) => { names['positions'] = [[{ word: 'Issue', meaning: 'x' }]] } },
    { label: 'read_only が false', change: (names: Record<string, unknown>) => { names['positions'] = [[{ word: 'issue', meaning: 'x', read_only: false }]] } },
  ])('names が不正な形（$label）だと、検証エラーにする', async ({ label, change }) => {
    await explains(`generated.json の \`names\`（項目の名前の語彙）を検証するテストです。「${label}」の誤りを含む \`names\` を渡した場合に、\`names\` に関する検証エラーが返ることを確認します。`)
    const { plugin, data } = await givenStep('names を不正な形に書き換えた定義書がある', () => definitionWith((data) => {
      change(record(data['names']))
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('names に関する検証エラーを返す', () => {
      expect(result.some(line => line.startsWith(`${GENERATED}||names`))).toBe(true)
    })
  })

  it('names の同じ位置に同じ語が 2 回含まれていると、検証エラーにする', async () => {
    await explains('generated.json の `names`（項目の名前の語彙）を検証するテストです。動詞の位置に `create` を重複して含めた場合に、`is listed more than once` の検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('動詞の位置に create を 2 回書いた定義書がある', () => definitionWith((data) => {
      positions(data)[1]?.push({ word: 'create', meaning: 'again' })
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('語の重複の検証エラーを返す', () => {
      expect(result).toContain(`${GENERATED}||names.positions[1]|"create" is listed more than once`)
    })
  })
})

describe('項目の名前と names', () => {
  it('すべての項目の名前が names の語彙に合っていると、検証エラーを返さない', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。すべての項目の名前が語彙に合っている場合に、検証エラーが 0 件であることを確認します。')
    const { plugin, data } = await givenStep('すべての項目の名前が語彙に合った定義書がある', () => definitionWith())
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('検証エラーを返さない', () => {
      expect(result).toEqual([])
    })
  })

  it('項目の名前に names の語彙にない語があると、語の位置を含む検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`issue fast` のように語彙にない語を含む名前の場合に、何番目の語かを示す検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('語彙にない語を名前に含む項目のある定義書がある', () => definitionWith((data) => {
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue fast'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('何番目の語かを示す検証エラーを返す', () => {
      expect(result).toEqual([`${GENERATED}|PW-ISSUE-QUICK|name|word 2 "fast" is not in names.positions[1]`])
    })
  })

  it('区切りが違う名前は、語の数の不一致と語彙にない語の 2 件で検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`issue_quick` のように区切りが `_` の名前の場合に、語の数が合わないことと語彙にない語があることの、2 件の検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('区切りが _ の名前の項目のある定義書がある', () => definitionWith((data) => {
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue_quick'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('語の数の不一致と語彙にない語の 2 件の検証エラーを返す', () => {
      expect(result).toEqual([
        `${GENERATED}|PW-ISSUE-QUICK|name|"issue_quick" has 1 word(s) but names expects 2`,
        `${GENERATED}|PW-ISSUE-QUICK|name|word 1 "issue_quick" is not in names.positions[0]`,
      ])
    })
  })

  it('位置の語が区切りでつないだ 2 語のとき、長い語を先に 1 つの位置に当て、続く語を次の位置に当てる', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。対象の位置に `issue` と `issue dependency` の両方がある場合に、`issue dependency quick` が長い語と動詞に当たり、検証エラーにならないことを確認します。')
    const { plugin, data } = await givenStep('位置に 2 語の語を足し、その語と動詞をつないだ名前の項目のある定義書がある', () => definitionWith((data) => {
      positions(data)[0]?.push({ word: 'issue dependency', meaning: 'blocked by' })
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue dependency quick'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('検証エラーを返さない', () => {
      expect(result).toEqual([])
    })
  })

  it('位置の語が区切りでつないだ 2 語のとき、その 2 語だけの名前は、語の数の検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。対象の位置に `issue dependency` がある場合に、`issue dependency` は 2 語で 1 つの位置に当たり、動詞が無いので、語の数の検証エラーになることを確認します。')
    const { plugin, data } = await givenStep('位置に 2 語の語を足し、その 2 語だけの名前の項目のある定義書がある', () => definitionWith((data) => {
      positions(data)[0]?.push({ word: 'issue dependency', meaning: 'blocked by' })
      entryNamed(data, 'PW-ISSUE-CREATE')['name'] = 'issue dependency'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('動詞の無い名前を語の数の検証エラーにする', () => {
      expect(result).toEqual([`${GENERATED}|PW-ISSUE-CREATE|name|"issue dependency" has 2 word(s) but names expects 3`])
    })
  })

  it('rest が false で語が多いと、語の数の不一致として検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`rest` が `false` の語彙に対して、`issue quick now` のように語が多い名前の場合に、語の数の不一致を示す検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('rest が false の語彙より語の多い名前の項目のある定義書がある', () => definitionWith((data) => {
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue quick now'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('語の数の不一致の検証エラーを返す', () => {
      expect(result).toEqual([`${GENERATED}|PW-ISSUE-QUICK|name|"issue quick now" has 3 word(s) but names expects 2`])
    })
  })

  it('rest が true だと、後ろに自由な語のある名前を検証エラーにしない', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`rest` が `true` の場合に、`issue quick now` と `issue create now` のように後ろに自由な語のある名前が、検証エラーにならないことを確認します。')
    const { plugin, data } = await givenStep('rest を true にし、どの項目の名前にも後ろに自由な語のある定義書がある', () => definitionWith((data) => {
      record(data['names'])['rest'] = true
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue quick now'
      entryNamed(data, 'PW-ISSUE-CREATE')['name'] = 'issue create now'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('検証エラーを返さない', () => {
      expect(result).toEqual([])
    })
  })

  it('rest が true だと、自由な語のない名前を、語の数の検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`rest` が `true` の場合に、自由な語を持たない `issue create` が、語の数の検証エラーになることを確認します。')
    const { plugin, data } = await givenStep('rest を true にし、自由な語の有る名前と無い名前の項目のある定義書がある', () => definitionWith((data) => {
      record(data['names'])['rest'] = true
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue quick now'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('自由な語の無い名前だけを検証エラーにする', () => {
      expect(result).toEqual([`${GENERATED}|PW-ISSUE-CREATE|name|"issue create" has 2 word(s) but names expects 3 or more`])
    })
  })

  it('rest の自由な語が英小文字と数字でないと、検証エラーにする', async () => {
    await explains('項目の `name` と `names` の整合を検証するテストです。`rest` が `true` の場合に、自由な語が `Now` のように大文字を含む場合や空の場合に、英小文字と数字だけを求める検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('rest を true にし、自由な語が大文字や空の名前の項目のある定義書がある', () => definitionWith((data) => {
      record(data['names'])['rest'] = true
      entryNamed(data, 'PW-ISSUE-CREATE')['name'] = 'issue create Now'
      entryNamed(data, 'PW-ISSUE-QUICK')['name'] = 'issue quick  x'
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('英小文字と数字だけを求める検証エラーを返す', () => {
      expect(result).toEqual([
        `${GENERATED}|PW-ISSUE-CREATE|name|word 3 "Now" must be lower-case letters and digits`,
        `${GENERATED}|PW-ISSUE-QUICK|name|word 3 "" must be lower-case letters and digits`,
      ])
    })
  })
})

describe('読むだけの動詞と effects', () => {
  it('read_only の語を含む名前の項目に write の effects があると、authored.yaml の検証エラーにする', async () => {
    await explains('名前の語彙の `read_only` と、定義書の `effects` の整合を検証するテストです。`create` を読み取り専用の語にした場合、`write` の `effects` を持つ項目で、`authored.yaml` の検証エラーが返ることを確認します。')
    const { plugin, data } = await givenStep('create を読み取り専用の語にした定義書がある', () => definitionWith((data) => {
      verbIn(data, 'create')['read_only'] = true
    }))
    const result = await whenStep('定義書を検証する', () => lines(plugin, data))
    thenStepSync('write の effects を持つ項目で authored.yaml の検証エラーを返す', () => {
      expect(result).toEqual([`${AUTHORED}|PW-ISSUE-CREATE|effects[0]|has kind "write" but "create" is a read-only word in names`])
    })
  })

  it('名前が read_only の語を含んでいても、effects が read だけなら、検証エラーにしない', async () => {
    await explains('名前の語彙の `read_only` と、定義書の `effects` の整合を検証するテストです。名前に読み取り専用の語を含む項目でも、`effects` が `read` だけの場合に、検証エラーが 0 件であることを確認します。')
    const input = await givenStep('読み取り専用の語の名前で、effects が read だけの項目のある定義書がある', async () => {
      const plugin = await pluginOf('pecot-workflow', FIXTURE)
      if (plugin.authored.kind !== 'ok') throw new Error('fixture must load')
      const authored = okData(plugin.authored)
      record(record(authored['entries'])['PW-ISSUE-QUICK'])['effects'] = [{ target: 'git', kind: 'read', what: 'Reads the current branch.' }]
      const generated = okData(plugin.generated)
      verbIn(generated, 'quick')['read_only'] = true
      return { ...plugin, generated: { kind: 'ok' as const, data: generated }, authored: { kind: 'ok' as const, data: authored } }
    })
    const result = await whenStep('定義書を検証する', () => validateDefinitions([input]))
    thenStepSync('検証エラーを返さない', () => {
      expect(result).toEqual([])
    })
  })
})

describe('fixture の names', () => {
  it('名前が語彙に合わない項目と、読み取り専用の語で書き込む項目を、validate が 1 件ごとに 1 行で報告する', async () => {
    await explains('`interface-spec validate` が `names` の検証エラーを出力するテストです。名前の誤りが 4 件と、読み取り専用の語で書き込む項目が 1 件ある場合に、1 件ごとに 1 行で出力することを確認します。')
    const root = await givenStep('名前の誤りと読み取り専用の語で書き込む項目のあるリポジトリがある', () => materialize('names'))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('1 件ごとに 1 行で報告する', () => {
      expect(result).toEqual([
        'error: plugins/pecot-tools/interface/generated.json: PT-AWS-S3-CP: name: "aws_s3" has 2 word(s) but names expects 3 or more',
        'error: plugins/pecot-tools/interface/generated.json: PT-AWS-S3-LS: name: word 2 "s4" is not in names.positions[1]',
        'error: plugins/pecot-workflow/interface/authored.yaml: PW-ISSUE-CREATE: effects[0]: has kind "write" but "create" is a read-only word in names',
        'error: plugins/pecot-workflow/interface/generated.json: PW-ISSUE-QUICK: name: "issue_quick" has 1 word(s) but names expects 2',
        'error: plugins/pecot-workflow/interface/generated.json: PW-ISSUE-QUICK: name: word 1 "issue_quick" is not in names.positions[0]',
      ])
    })
  })
})

describe('実物の定義書の names', () => {
  it.for([
    { plugin: 'pecot-visual', name: 'visual_create', id: 'PV-VISUAL-CREATE', expected: ['word 1 "visual" is not in names.positions[0]'] },
    { plugin: 'pecot-visual', name: 'setup', id: 'PV-SETUP', expected: ['"setup" has 1 word(s) but names expects 2', 'word 1 "setup" is not in names.positions[0]'] },
    { plugin: 'pecot-tools', name: 'aws_iam_list_roles', id: 'PT-AWS-IAM-LIST-ROLES', expected: ['word 2 "iam" is not in names.positions[1]'] },
  ])('$plugin の定義書へ、語彙に合わない名前 $name の項目を追加すると、検証エラーにする', async ({ plugin, name, id, expected }) => {
    await explains(`実際の定義書の \`names\` を検証するテストです。${plugin} の定義書に名前 \`${name}\` の項目を追加した場合に、語彙に合わない語を示す検証エラーが返ることを確認します。`)
    const { input, data } = await givenStep('実物の定義書に、語彙に合わない名前の項目を足したものがある', async () => {
      const loaded = await pluginOf(plugin, path.join(PLUGINS, plugin, 'interface'))
      const generated = okData(loaded.generated)
      const entries = list(generated['entries'])
      entries.push({ ...record(entries[0]), id, name, surfaces: { mcp: { tool: name } } })
      return { input: loaded, data: generated }
    })
    const result = await whenStep('定義書を検証する', () => lines(input, data))
    thenStepSync('語彙に合わない語を示す検証エラーを返す', () => {
      expect(result).toEqual(expected.map(reason => `plugins/${plugin}/interface/generated.json|${id}|name|${reason}`))
    })
  })

  it.for(['pecot-visual', 'pecot-tools'])('%s の定義書は、項目を追加する前は names の語彙に合っている', async (plugin) => {
    await explains(`実際の定義書の \`names\` を検証するテストです。${plugin} の定義書をそのまま検証した場合に、検証エラーが 0 件であることを確認します。`)
    const input = await givenStep('実物の定義書がある', () => pluginOf(plugin, path.join(PLUGINS, plugin, 'interface')))
    const result = await whenStep('定義書を検証する', () => lines(input, okData(input.generated)))
    thenStepSync('検証エラーを返さない', () => {
      expect(result).toEqual([])
    })
  })
})
