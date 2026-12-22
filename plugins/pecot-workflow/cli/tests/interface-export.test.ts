/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod の型は変えられない */
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは一時ファイルと定義書 */
// 定義書の書き出しの形と、--check / --write の動きを確かめる。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { authoredFileSchema } from '../../../../libs/interface-spec/src/domain/schema.js'
import { TOOLS } from '../src/commands/registry.js'
import { defineTool, type CommandIo, type ToolDefinition } from '../src/commands/registry.js'
import { compareText } from '../../../../libs/interface-spec/src/domain/utility.js'
import { collectVerifiedIds, missingIds } from './_helpers/behavior-ids.js'
import { makeTemporaryDirectory, writeTree } from '../../../../libs/workflow-core/tests/_helpers/temporary.js'
import vitestConfig from '../vitest.config.js'
import { exportEntries, exportNames, exportResources, main } from '../scripts/export-interface.js'
import { COMMAND_GROUPS, COMMAND_VERBS } from '@pecot/workflow-core/commands-shared/names.js'
import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const alpha = defineTool({
  name: 'alpha',
  title: 'Greet someone',
  writes: { destructive: true, idempotent: false },
  description: 'Greet someone',
  input: z.strictObject({
    name: z.string().describe('Name to greet.'),
    count: z.int().default(3).describe('How many times.'),
    json: z.boolean().default(false).describe('Print JSON.'),
    mode: z.enum(['fast', 'slow']).default('fast').describe('Mode.'),
    verbose: z.boolean().default(true).describe('Be loud.'),
  }),
  output: z.strictObject({}),
  run: () => Promise.resolve(0),
})

const strings = z.array(z.string())

const beta = defineTool({
  name: 'beta',
  title: 'Read files',
  writes: { destructive: true, idempotent: false },
  description: 'Read files.',
  input: z.strictObject({
    source: z.string().optional().describe('Optional source.'),
    files: strings.optional().describe('Files to read.'),
    label: strings.optional().describe('Labels.'),
    limit: z.int().min(1).max(10).default(5).describe('Upper limit.'),
  }),
  output: z.strictObject({}),
  run: () => Promise.resolve(0),
})

function capture(): { io: CommandIo, out: string[], error: string[] } {
  const out: string[] = []
  const error: string[] = []
  const io: CommandIo = {
    stdout: (text) => {
      out.push(text)
    },
    stderr: (text) => {
      error.push(text)
    },
  }
  return { io, out, error }
}

const samples = [alpha, beta]

const SAMPLE_NAMES = exportNames([{ name: 'alpha', meaning: '見本のグループ' }], [{ name: 'show', meaning: '見本の読む動詞', readOnly: true }, { name: 'add', meaning: '見本の書く動詞' }])

describe('exportNames', () => {
  it('区切りは _ で、語の位置はグループと動詞の 2 つ。後ろに自由な語を許さない', async () => {
    await explains('`exportNames` のテストです。語彙を書き出した場合に、区切りが `_` で、語の位置がグループと動詞の 2 つになり、後ろに自由な語を許さないことを確認します。')
    const groups = givenStepSync('登録済みのグループと動詞がある', () => ({ groups: COMMAND_GROUPS.map(group => group.name), verbs: COMMAND_VERBS.map(verb => verb.name) }))
    const names = whenStepSync('語彙を書き出す', () => exportNames())
    thenStepSync('区切りが _ で、語の位置がグループと動詞の 2 つで、後ろに自由な語を許さない', () => {
      expect(names.separator).toBe('_')
      expect(names.rest).toBe(false)
      expect(names.positions.map(words => words.map(item => item.word))).toStrictEqual([groups.groups, groups.verbs])
    })
  })

  it('読むだけの動詞（list・show・get・check・doctor・wait）にだけ read_only を付ける', async () => {
    await explains('`exportNames` のテストです。語彙を書き出した場合に、読むだけの動詞（`list`・`show`・`get`・`check`・`doctor`・`wait`）にだけ `read_only` を付けることを確認します。')
    const expected = givenStepSync('読むだけの動詞は list・show・get・check・doctor・wait になっている', () => ['list', 'show', 'get', 'check', 'doctor', 'wait'])
    const marked = whenStepSync('語彙を書き出し、読むだけの印を持つ語を集める', () => exportNames().positions.flat().filter(item => item.read_only === true).map(item => item.word))
    thenStepSync('印を持つ語は読むだけの動詞だけになっている', () => {
      expect(marked).toStrictEqual(expected)
    })
  })

  it('語と意味だけを書き、グループの help は書かない', async () => {
    await explains('`exportNames` のテストです。見本のグループと動詞を渡した場合に、語と意味だけを書き、グループの `help` は書かないことを確認します。')
    const names = givenStepSync('見本のグループと動詞を書き出した語彙がある', () => SAMPLE_NAMES)
    const positions = whenStepSync('語の位置を読む', () => names.positions)
    thenStepSync('語と意味だけがあり、グループの help が無い', () => {
      expect(positions).toStrictEqual([
        [{ word: 'alpha', meaning: '見本のグループ' }],
        [{ word: 'show', meaning: '見本の読む動詞', read_only: true }, { word: 'add', meaning: '見本の書く動詞' }],
      ])
    })
  })
})

describe('exportResources', () => {
  it('テンプレートの resource を、URI・名前・題・説明・MIME 型の形で、登録の順に返す', async () => {
    await explains('`exportResources` のテストです。テンプレートの resource を書き出した場合に、URI・名前・題・説明・MIME 型の形で、登録の順に 11 件を返すことを確認します。')
    const registered = givenStepSync('登録済みのテンプレートの resource がある', () => 11)
    const resources = whenStepSync('テンプレートの resource を書き出す', () => exportResources())
    thenStepSync('resource が登録の順に 11 件で、URI・名前・題・説明・MIME 型の形となっている', () => {
      expect(resources).toHaveLength(registered)
      expect(resources[0]).toStrictEqual({
        uri: 'pecot-template://comment/plan',
        name: 'comment/plan',
        title: 'Plan comment',
        description: 'Template of the plan comment posted on an Issue before implementation (issue_comment_check, then add_issue_comment or update_issue_comment)',
        mimeType: 'text/markdown',
      })
      expect(resources.map(resource => resource.uri).at(-1)).toBe('pecot-template://pr/create')
    })
  })
})

describe('exportEntries', () => {
  const entries = exportEntries([beta, alpha])

  it('見本の書き出し全体が node-sample.json と同じバイト列になる', async () => {
    await explains('`exportEntries` のテストです。見本のツールを書き出した場合に、全体が `node-sample.json` と同じバイト列になることを確認します。')
    const expected = givenStepSync('期待のファイル node-sample.json がある', () => readFileSync(path.resolve(import.meta.dirname, 'interface-export/node-sample.json'), 'utf8'))
    const file = whenStepSync('見本のツールを書き出す', () => ({ format: 1, plugin: 'pecot-workflow', prefix: 'PW', names: SAMPLE_NAMES, entries: exportEntries(samples) }))
    thenStepSync('全体が node-sample.json と同じバイト列になっている', () => {
      expect(`${JSON.stringify(file, undefined, 2)}\n`).toBe(expected)
    })
  })

  it('項目は id の順に並ぶ', async () => {
    await explains('`exportEntries` のテストです。順番が逆の 2 つのツールを渡した場合に、項目が `id` の順に並ぶことを確認します。')
    const written = givenStepSync('順番が逆の 2 つのツールを書き出した項目がある', () => entries)
    const ids = whenStepSync('項目の id を読む', () => written.map(entry => entry.id))
    thenStepSync('id が PW-ALPHA・PW-BETA の順になっている', () => {
      expect(ids).toStrictEqual(['PW-ALPHA', 'PW-BETA'])
    })
  })

  it('surfaces は mcp.tool だけを持つ', async () => {
    await explains('`exportEntries` のテストです。ツールを書き出した場合に、`surfaces` が `mcp.tool` だけを持つことを確認します。')
    const written = givenStepSync('ツールを書き出した項目がある', () => entries)
    const surfaces = whenStepSync('項目の surfaces を読む', () => written.map(entry => entry.surfaces))
    thenStepSync('surfaces が mcp.tool だけになっている', () => {
      expect(surfaces).toStrictEqual([
        { mcp: { tool: 'alpha' } },
        { mcp: { tool: 'beta' } },
      ])
    })
  })

  it('mcp は、ツールの定義の title を output より先に持ち、annotations を最後に持つ', async () => {
    await explains('`exportEntries` のテストです。ツールを書き出した場合に、`mcp` がツールの定義の `title` を `output` より先に持ち、`annotations` を最後に持つことを確認します。')
    const written = givenStepSync('ツールを書き出した項目がある', () => entries)
    const mcp = whenStepSync('項目の mcp を読む', () => ({ titles: written.map(entry => entry.mcp.title), keys: Object.keys(written[0]?.mcp ?? {}) }))
    thenStepSync('mcp が定義の title を output より先に持ち、annotations を最後に持つ', () => {
      expect(mcp.titles).toStrictEqual(['Greet someone', 'Read files'])
      expect(mcp.keys).toStrictEqual(['title', 'output', 'annotations'])
    })
  })

  it('mcp.annotations の readOnlyHint は、動詞が読むだけの印を持つときだけ true になる', async () => {
    await explains('`exportEntries` のテストです。読むだけの動詞を持つツールを書き出した場合に、その項目だけ `mcp.annotations` の `readOnlyHint` が `true` になることを確認します。')
    const show = givenStepSync('読むだけの動詞を持つツールと書き込むツールがある', () => defineTool({ name: 'alpha_show', title: 'Show alpha', description: 'Show alpha.', input: z.strictObject({}), output: z.strictObject({}), run: () => Promise.resolve(0) }))
    const annotations = whenStepSync('2 つのツールを書き出す', () => exportEntries([show, alpha]).map(entry => entry.mcp.annotations))
    thenStepSync('readOnlyHint が読むだけの動詞を持つ項目だけ true になっている', () => {
      expect(annotations).toStrictEqual([{ readOnlyHint: false, destructiveHint: true, idempotentHint: false }, { readOnlyHint: true }])
    })
  })

  it('mcp.annotations の destructiveHint と idempotentHint は、書き込むツールの writes の印の値になる', async () => {
    await explains('`exportEntries` のテストです。足すだけで呼び直せる印（`writes`）を持つツールを書き出した場合に、`mcp.annotations` の 2 つのヒントがその値になることを確認します。')
    const add = givenStepSync('足すだけで呼び直せる印を持つツールがある', () => defineTool({ name: 'alpha_add', title: 'Add alpha', description: 'Add alpha.', writes: { destructive: false, idempotent: true }, input: z.strictObject({}), output: z.strictObject({}), run: () => Promise.resolve(0) }))
    const annotations = whenStepSync('ツールを書き出す', () => exportEntries([add]).map(entry => entry.mcp.annotations))
    thenStepSync('2 つのヒントが writes の印の値になっている', () => {
      expect(annotations).toStrictEqual([{ readOnlyHint: false, destructiveHint: false, idempotentHint: true }])
    })
  })

  it('項目のキーは contracts の例の順', async () => {
    await explains('`exportEntries` のテストです。ツールを書き出した場合に、項目のキーが `contracts` の例と同じ順に並ぶことを確認します。')
    const written = givenStepSync('ツールを書き出した項目がある', () => entries)
    const keys = whenStepSync('項目のキーを読む', () => Object.keys(written[0] ?? {}))
    thenStepSync('項目のキーが contracts の例と同じ順になっている', () => {
      expect(keys).toStrictEqual(['id', 'name', 'description', 'surfaces', 'hidden', 'deprecated', 'input', 'mcp'])
    })
  })

  it('グローバルの repo は input に出さない', async () => {
    await explains('`exportEntries` のテストです。ツールを書き出した場合に、グローバルの `repo` を `input` に出さないことを確認します。')
    const written = givenStepSync('ツールを書き出した項目がある', () => entries)
    const properties = whenStepSync('input の properties のキーを読む', () => Object.keys(written[0]?.input.properties ?? {}))
    thenStepSync('input に repo が無い', () => {
      expect(properties).not.toContain('repo')
    })
  })

  it('自分の repo を持つツール（hasOwnRepo）は、repo を input に出し、required には入れない', async () => {
    await explains('`exportEntries` のテストです。自分の `repo` を持つツール（`hasOwnRepo`）を書き出した場合に、`repo` を `input` へ出し、`required` には入れないことを確認します。')
    const own = givenStepSync('自分の repo を持つツールがある', () => defineTool({
      name: 'own',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: 'Has its own repo.',
      input: z.strictObject({
        json: z.boolean().default(false).describe('Print JSON.'),
        repo: z.string().optional().describe('Target repository.'),
      }),
      hasOwnRepo: true,
      output: z.strictObject({}),
      run: () => Promise.resolve(0),
    }))
    const entry = whenStepSync('ツールを書き出す', () => exportEntries([own])[0])
    thenStepSync('repo が input に出て、required には入らない', () => {
      expect(entry?.input).toStrictEqual({
        type: 'object',
        properties: {
          json: { type: 'boolean', default: false, description: 'Print JSON.' },
          repo: { type: 'string', description: 'Target repository.' },
        },
        required: [],
        additionalProperties: false,
      })
    })
  })

  it('input.properties のキーは名前の順、引数の中のキーは決めた順', async () => {
    await explains('`exportEntries` のテストです。ツールを書き出した場合に、`input.properties` のキーが名前の順になり、引数の中のキーが決めた順になることを確認します。')
    const written = givenStepSync('ツールを書き出した項目がある', () => entries)
    const keys = whenStepSync('input のキーを読む', () => ({
      alpha: Object.keys(written[0]?.input.properties ?? {}),
      mode: Object.keys(written[0]?.input.properties['mode'] ?? {}),
      limit: Object.keys(written[1]?.input.properties['limit'] ?? {}),
      files: Object.keys(written[1]?.input.properties['files'] ?? {}),
    }))
    thenStepSync('properties のキーが名前の順で、引数の中のキーが決めた順になっている', () => {
      expect(keys.alpha).toStrictEqual(['count', 'json', 'mode', 'name', 'verbose'])
      expect(keys.mode).toStrictEqual(['type', 'enum', 'default', 'description'])
      expect(keys.limit).toStrictEqual(['type', 'minimum', 'maximum', 'default', 'description'])
      expect(keys.files).toStrictEqual(['type', 'items', 'description'])
    })
  })

  it('required が空でも [] を出し、additionalProperties: false を付け、$schema を外す', async () => {
    await explains('`exportEntries` のテストです。`required` が空のツールを書き出した場合に、`[]` を出し、`additionalProperties: false` を付け、`$schema` を外すことを確認します。')
    const written = givenStepSync('required が空のツールを書き出した項目がある', () => entries)
    const input = whenStepSync('項目の input を読む', () => written[1]?.input)
    thenStepSync('required が []、additionalProperties が false で、$schema が無い', () => {
      expect(input?.required).toStrictEqual([])
      expect(input?.additionalProperties).toBe(false)
      expect(Object.keys(input ?? {})).toStrictEqual(['type', 'properties', 'required', 'additionalProperties'])
    })
  })

  it('z.int() の安全な整数の端を、items の中も含めて外す', async () => {
    await explains('`exportEntries` のテストです。`z.int()` を持つ入力を書き出した場合に、安全な整数の端を `items` の中も含めて外し、`integer` だけにすることを確認します。')
    const gamma = givenStepSync('z.int() を持つツールがある', () => {
      const integers = z.array(z.int())
      return defineTool({
        name: 'gamma',
        title: 'Test tool',
        writes: { destructive: true, idempotent: false },
        description: 'Numbers.',
        input: z.strictObject({ one: z.int().optional(), many: integers.optional() }),
        output: z.strictObject({}),
        run: () => Promise.resolve(0),
      })
    })
    const entry = whenStepSync('ツールを書き出す', () => exportEntries([gamma])[0])
    thenStepSync('安全な整数の端が items の中も含めて外れ、integer だけになっている', () => {
      expect(entry?.input.properties).toStrictEqual({
        many: { type: 'array', items: { type: 'integer' } },
        one: { type: 'integer' },
      })
    })
  })

  it('空を断る配列は、minItems と、items の中の minLength を決めた順で出す', async () => {
    await explains('`exportEntries` のテストです。空を断る配列を書き出した場合に、`minItems` と `items` の中の `minLength` を決めた順で出すことを確認します。')
    const delta = givenStepSync('空を断る配列を持つツールがある', () => {
      const nonEmpty = z.string().min(1)
      const lanes = z.array(nonEmpty).min(1).optional().describe('Lanes.')
      return defineTool({
        name: 'delta',
        title: 'Test tool',
        writes: { destructive: true, idempotent: false },
        description: 'Lanes.',
        input: z.strictObject({ lanes }),
        output: z.strictObject({}),
        run: () => Promise.resolve(0),
      })
    })
    const entry = whenStepSync('ツールを書き出す', () => exportEntries([delta])[0])
    thenStepSync('minItems と items の中の minLength が決めた順で出る', () => {
      expect(entry?.input.properties['lanes']).toStrictEqual({ type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description: 'Lanes.' })
      expect(Object.keys(entry?.input.properties['lanes'] ?? {})).toStrictEqual(['type', 'items', 'minItems', 'description'])
    })
  })

  it('id は名前を大文字にし、_ を - にする', async () => {
    await explains('`exportEntries` のテストです。`_` を含む名前のツールを書き出した場合に、`id` は名前を大文字にして、`_` を `-` にすることを確認します。')
    const sub = givenStepSync('_ を含む名前のツールがある', () => defineTool({
      name: 'sub_add-to_x',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: 'Sub.',
      input: z.strictObject({}),
      output: z.strictObject({}),
      run: () => Promise.resolve(0),
    }))
    const entry = whenStepSync('ツールを書き出す', () => exportEntries([sub])[0])
    thenStepSync('id が名前を大文字にして _ を - にしたものとなっている', () => {
      expect(entry?.id).toBe('PW-SUB-ADD-TO-X')
      expect(entry?.name).toBe('sub_add-to_x')
    })
  })
})

describe('exportEntries の失敗と refine', () => {
  function commandOf(shape: Readonly<Record<string, z.ZodType>>): ReturnType<typeof defineTool> {
    return defineTool({ name: 'bad_cmd', writes: { destructive: true, idempotent: false }, title: 'Test tool', description: 'Bad.', input: z.strictObject(shape), output: z.strictObject({}), run: () => Promise.resolve(0) })
  }

  it('全体の refine を持つ input でも書き出せ、repo を出さない', async () => {
    await explains('`exportEntries` のテストです。全体の `refine` を持つ入力のツールを書き出した場合に、書き出しに成功し、`repo` を出さないことを確認します。')
    const refined = givenStepSync('全体の refine を持つ入力のツールがある', () => defineTool({
      name: 'refined',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: 'Refined.',
      input: z.strictObject({ a: z.string().optional(), b: z.string().optional() }).refine(value => value.a !== undefined || value.b !== undefined),
      output: z.strictObject({}),
      run: () => Promise.resolve(0),
    }))
    const entry = whenStepSync('ツールを書き出す', () => exportEntries([refined])[0])
    thenStepSync('書き出しに成功し、repo を出さない', () => {
      expect(Object.keys(entry?.input.properties ?? {})).toStrictEqual(['a', 'b'])
      expect(entry?.input.required).toStrictEqual([])
    })
  })

  it.each([
    ['exclusiveMinimum', z.number().int().gt(0), 'bad_cmd: n: unsupported JSON Schema key exclusiveMinimum'],
    ['maxLength', z.string().max(5), 'bad_cmd: n: unsupported JSON Schema key maxLength'],
    ['pattern', z.string().regex(/^a$/), 'bad_cmd: n: unsupported JSON Schema key pattern'],
    ['format', z.email(), 'bad_cmd: n: unsupported JSON Schema key format'],
    ['anyOf の枝の中の maxLength', z.union([z.string().max(5), strings]), 'bad_cmd: n: unsupported JSON Schema key maxLength'],
    ['items の中の maxLength', z.array(z.string().max(5)), 'bad_cmd: n: unsupported JSON Schema key maxLength'],
  ])('表に無い %s は、ツールと引数の名前を付けて止める', async (_label, schema, message) => {
    await explains(`\`exportEntries\` のテストです。表に無い \`${_label}\` を持つ入力を書き出した場合に、ツールと引数の名前を付けたエラーで止めることを確認します。`)
    const tool = givenStepSync(`表に無い ${_label} を持つ入力のツールがある`, () => commandOf({ n: schema }))
    const error = whenStepSync('ツールを書き出す', () => {
      try {
        exportEntries([tool])
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('ツールと引数の名前を付けたエラーで止まる', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringContaining(message))
    })
  })
})

const IncludeSchema = z.object({ include: z.array(z.string()) })
const ProjectSchema = z.object({ test: IncludeSchema })
const ConfigSchema = z.object({ test: z.object({ projects: z.array(ProjectSchema) }) })

const generated = path.resolve(import.meta.dirname, '../../interface/generated.json')
const WRITE_COMMAND = 'pnpm --dir plugins/pecot-workflow/cli exec tsx scripts/export-interface.ts --write'

function fileOf(commands: Parameters<typeof exportEntries>[0]): Record<string, unknown> {
  return { format: 1, plugin: 'pecot-workflow', prefix: 'PW', names: exportNames(), entries: exportEntries(commands), resources: exportResources() }
}

const EntriesSchema = z.array(z.custom<Record<string, unknown>>(value => typeof value === 'object' && value !== null))

function entryOf(file: Readonly<Record<string, unknown>>, id: string): Record<string, unknown> {
  const entries = EntriesSchema.parse(file['entries'])
  const entry = entries.find(candidate => candidate['id'] === id)
  if (entry === undefined) throw new TypeError(`定義書に ${id} が無い`)
  return entry
}

function temporaryTarget(text?: string): string {
  const target = path.join(makeTemporaryDirectory(), 'generated.json')
  if (text !== undefined) writeFileSync(target, text)
  return target
}

function run(mode: string, target: string, commands: Parameters<typeof exportEntries>[0] = samples): { code: number, out: string[], error: string[] } {
  const { io, out, error } = capture()
  return { code: main([mode], io, commands, { target }), out, error }
}

describe('main の --write', () => {
  it('挿入順のまま、字下げ 2・末尾に改行 1 つで書き、wrote の行を出して 0 を返す', async () => {
    await explains('`main` の `--write` のテストです。書き込みを実行した場合に、挿入順のまま、字下げ 2 と末尾の改行 1 つで書き、`wrote` の行を出して 0 を返すことを確認します。')
    const target = givenStepSync('書き込み先の一時のファイルがある', () => temporaryTarget())
    const result = whenStepSync('--write を実行する', () => run('--write', target))
    thenStepSync('終了コードが 0 で、wrote の行を出し、ファイルが挿入順・字下げ 2・末尾の改行 1 つになっている', () => {
      expect(result.code).toBe(0)
      expect(result.out).toStrictEqual([`wrote: ${target}\n`])
      expect(result.error).toStrictEqual([])
      expect(readFileSync(target, 'utf8')).toBe(`${JSON.stringify(fileOf(samples), undefined, 2)}\n`)
    })
  })

  it('書いたファイルは --check が 0 を返す', async () => {
    await explains('`main` の `--write` のテストです。書き込んだファイルを `--check` で調べた場合に、終了コード 0 を返し、何も出力しないことを確認します。')
    const target = givenStepSync('書き込み済みの定義書がある', () => {
      const target = temporaryTarget()
      run('--write', target)
      return target
    })
    const result = whenStepSync('--check を実行する', () => run('--check', target))
    thenStepSync('終了コードが 0 で、何も出力しない', () => {
      expect(result).toStrictEqual({ code: 0, out: [], error: [] })
    })
  })

  it('古い定義書を書き換える', async () => {
    await explains('`main` の `--write` のテストです。中身が古い定義書に書き込みを実行した場合に、書き換えて、`--check` が 0 を返すことを確認します。')
    const target = givenStepSync('中身の古い定義書がある', () => temporaryTarget('{}'))
    const codes = whenStepSync('--write の後に --check を実行する', () => ({ write: run('--write', target).code, check: run('--check', target).code }))
    thenStepSync('どちらの終了コードも 0 になっている', () => {
      expect(codes).toStrictEqual({ write: 0, check: 0 })
    })
  })

  it('書けなければ、cannot write の行を出して 1 を返す', async () => {
    await explains('`main` の `--write` のテストです。書き込めない場所を指定した場合に、`cannot write` の行を出して 1 を返すことを確認します。')
    const target = givenStepSync('書き込めない場所がある', () => path.join(makeTemporaryDirectory(), 'missing', 'generated.json'))
    const result = whenStepSync('--write を実行する', () => run('--write', target))
    thenStepSync('終了コードが 1 で、cannot write の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toHaveLength(1)
      expect(result.error[0]).toMatch(/^error: cannot write \S+generated\.json: ENOENT/v)
    })
  })

  it('登録が 0 件でも、空の項目で書く', async () => {
    await explains('`main` の `--write` のテストです。登録されたツールが 0 件の場合に、空の項目でファイルを書くことを確認します。')
    const target = givenStepSync('書き込み先の一時のファイルがある', () => temporaryTarget())
    const code = whenStepSync('登録されたツールが 0 件で --write を実行する', () => run('--write', target, []).code)
    thenStepSync('終了コードが 0 で、空の項目でファイルを書く', () => {
      expect(code).toBe(0)
      expect(readFileSync(target, 'utf8')).toBe(`${JSON.stringify({ format: 1, plugin: 'pecot-workflow', prefix: 'PW', names: exportNames(), entries: [], resources: exportResources() }, undefined, 2)}\n`)
    })
  })

  it('モードの指定が無い・不正なら 2 を返す', async () => {
    await explains('`main` の `--write` のテストです。モードの指定が無い場合と、`--check` と `--write` を同時に指定した場合に、使い方の誤りとして 2 を返すことを確認します。')
    const captured = givenStepSync('出力を集める入出力がある', () => capture())
    const codes = whenStepSync('モードの指定が無い場合と --check・--write を同時に指定した場合で main を呼ぶ', () => ({ none: main([], captured.io), both: main(['--check', '--write'], captured.io) }))
    thenStepSync('どちらも終了コードが 2 で、エラーの行が error: で始まる', () => {
      expect(codes).toStrictEqual({ none: 2, both: 2 })
      expect(captured.error.every(line => line.startsWith('error: '))).toBe(true)
    })
  })
})

function textOf(file: Readonly<Record<string, unknown>>): string {
  return `${JSON.stringify(file, undefined, 2)}\n`
}

function checkOf(file: Readonly<Record<string, unknown>>): ReturnType<typeof run> {
  return run('--check', temporaryTarget(textOf(file)))
}

describe('main の --check', () => {
  it('実物の generated.json は、登録済みのツールと一致して 0 を返す', async () => {
    await explains('`main` の `--check` のテストです。実物の `generated.json` を調べた場合に、登録済みのツールと一致して 0 を返し、何も出力しないことを確認します。')
    const captured = givenStepSync('出力を集める入出力がある', () => capture())
    const code = whenStepSync('実物の定義書を --check で調べる', () => main(['--check'], captured.io))
    thenStepSync('終了コードが 0 で、何も出力しない', () => {
      expect(code).toBe(0)
      expect({ out: captured.out, error: captured.error }).toStrictEqual({ out: [], error: [] })
    })
  })

  it('実物の generated.json を書き換えない', async () => {
    await explains('`main` の `--check` のテストです。実物の `generated.json` を調べ、別の場所へ書き込みを実行した場合に、実物の内容が変わらないことを確認します。')
    const before = givenStepSync('実物の generated.json の中身がある', () => readFileSync(generated))
    const after = whenStepSync('実物を --check で調べ、別の場所へ --write を実行する', () => {
      run('--check', generated)
      run('--write', temporaryTarget())
      return readFileSync(generated)
    })
    thenStepSync('実物の中身が変わらない', () => {
      expect(after.equals(before)).toBe(true)
    })
  })

  it('書式が違っても中身が同じなら、差の行は出さずに stale の行だけで 1 を返す', async () => {
    await explains('`main` の `--check` のテストです。書式が違っても中身が同じ定義書を調べた場合に、差の行は出さず、`stale` の行だけで 1 を返すことを確認します。')
    const compact = givenStepSync('中身は同じで書式だけ違う定義書がある', () => temporaryTarget(JSON.stringify(fileOf(samples))))
    const result = whenStepSync('--check を実行する', () => run('--check', compact))
    thenStepSync('終了コードが 1 で、差の行は出さず stale の行だけを出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toStrictEqual([
        expect.stringMatching(/^error: \S+generated\.json is stale\n$/v),
        `  run: ${WRITE_COMMAND}\n`,
      ])
    })
  })

  it('欄の値の差は 1 を返し、前と後の値と直すコマンドを formatStale の形で出す', async () => {
    await explains('`main` の `--check` のテストです。欄の値が違う定義書を調べた場合に、1 を返し、前と後の値と直すコマンドを `formatStale` の形で出すことを確認します。')
    const file = givenStepSync('欄の値を変えた定義書がある', () => {
      const file = fileOf(samples)
      entryOf(file, 'PW-ALPHA')['description'] = 'Changed'
      return file
    })
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('終了コードが 1 で、前と後の値と直すコマンドを formatStale の形で出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toStrictEqual([
        expect.stringMatching(/^error: \S+generated\.json is stale\n$/v),
        '  PW-ALPHA: description: "Changed" -> "Greet someone"\n',
        `  run: ${WRITE_COMMAND}\n`,
      ])
    })
  })

  it('surfaces.mcp の差も 1 を返す', async () => {
    await explains('`main` の `--check` のテストです。`surfaces.mcp` の値が違う定義書を調べた場合に、1 を返し、差の行を出すことを確認します。')
    const file = givenStepSync('surfaces.mcp を変えた定義書がある', () => {
      const file = fileOf(samples)
      entryOf(file, 'PW-ALPHA')['surfaces'] = { mcp: { tool: 'renamed' } }
      return file
    })
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('終了コードが 1 で、surfaces.mcp の差の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toContain('  PW-ALPHA: surfaces.mcp.tool: "renamed" -> "alpha"\n')
    })
  })

  it('語彙の差も 1 を返し、names の欄のパスを出す', async () => {
    await explains('`main` の `--check` のテストです。語彙が違う定義書を調べた場合に、1 を返し、`names` の欄のパスを差の行へ出すことを確認します。')
    const file = givenStepSync('語彙を変えた定義書がある', () => {
      const file = fileOf(samples)
      file['names'] = { ...exportNames(), rest: true }
      return file
    })
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('終了コードが 1 で、names の欄のパスを差の行へ出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toContain('  file: names.rest: true -> false\n')
    })
  })

  it('Node にあって定義書に無い ID は 1 を返し、entry: added の行を出す', async () => {
    await explains('`main` の `--check` のテストです。Node にあって定義書に無い ID を調べた場合に、1 を返し、`entry: added` の行を出すことを確認します。')
    const file = givenStepSync('項目の足りない定義書がある', () => fileOf([alpha]))
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('終了コードが 1 で、entry: added の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toContain('  PW-BETA: entry: added\n')
    })
  })

  it('定義書にあって Node に無い ID も 1 を返し、entry: removed の行を出す', async () => {
    await explains('`main` の `--check` のテストです。定義書にあって Node に無い ID を調べた場合に、1 を返し、`entry: removed` の行を出すことを確認します。')
    const target = givenStepSync('登録されたツールより項目の多い定義書がある', () => temporaryTarget(textOf(fileOf(samples))))
    const result = whenStepSync('ツールが足りない状態で --check を実行する', () => run('--check', target, [alpha]))
    thenStepSync('終了コードが 1 で、entry: removed の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.error).toContain('  PW-BETA: entry: removed\n')
    })
  })

  it('Node にだけある欄のキーは 1 を返し、added の行を出す', async () => {
    await explains('`main` の `--check` のテストです。Node にだけある欄のキーを調べた場合に、1 を返し、`added` の行を出すことを確認します。')
    const file = givenStepSync('欄のキーの足りない定義書がある', () => {
      const file = fileOf(samples)
      Reflect.deleteProperty(entryOf(file, 'PW-BETA'), 'mcp')
      return file
    })
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('差の行に added の行がある', () => {
      expect(result.error).toContain('  PW-BETA: mcp: added\n')
    })
  })

  it('定義書にだけある欄のキーは 1 を返し、removed の行を出す', async () => {
    await explains('`main` の `--check` のテストです。定義書にだけある欄のキーを調べた場合に、1 を返し、`removed` の行を出すことを確認します。')
    const file = givenStepSync('余分な欄のキーを持つ定義書がある', () => {
      const file = fileOf(samples)
      entryOf(file, 'PW-BETA')['input'] = { ...exportEntries([beta])[0]?.input, only: { dry_run: { type: 'boolean' } } }
      return file
    })
    const result = whenStepSync('--check を実行する', () => checkOf(file))
    thenStepSync('差の行に removed の行がある', () => {
      expect(result.error).toContain('  PW-BETA: input.only: removed\n')
    })
  })

  describe('定義書を読めないとき', () => {
    it('ファイルが無ければ、cannot read と直すコマンドを出して 1 を返す', async () => {
      await explains('`main` の `--check` のテストです。定義書のファイルが存在しない場合に、`cannot read` と直すコマンドを出して 1 を返すことを確認します。')
      const target = givenStepSync('存在しない定義書のパスがある', () => temporaryTarget())
      const result = whenStepSync('--check を実行する', () => run('--check', target))
      thenStepSync('終了コードが 1 で、cannot read と直すコマンドを出す', () => {
        expect(result.code).toBe(1)
        expect(result.error).toHaveLength(1)
        expect(result.error[0]).toMatch(/^error: cannot read \S+generated\.json: ENOENT.*\n {2}run: pnpm /v)
      })
    })

    it('JSON でなければ、cannot read の行を出して 1 を返す', async () => {
      await explains('`main` の `--check` のテストです。定義書が JSON でない場合に、`cannot read` の行を出して 1 を返すことを確認します。')
      const target = givenStepSync('JSON でない定義書がある', () => temporaryTarget('{'))
      const result = whenStepSync('--check を実行する', () => run('--check', target))
      thenStepSync('終了コードが 1 で、cannot read の行を出す', () => {
        expect(result.code).toBe(1)
        expect(result.error[0]).toMatch(/^error: cannot read \S+generated\.json: .*JSON/v)
      })
    })

    it('スキーマに合わなければ、cannot read の行を出して 1 を返す', async () => {
      await explains('`main` の `--check` のテストです。定義書がスキーマと合わない場合は、`cannot read` の行を出して 1 を返すことを確認します。')
      const target = givenStepSync('スキーマに合わない定義書がある', () => temporaryTarget('{"a":1}'))
      const result = whenStepSync('--check を実行する', () => run('--check', target))
      thenStepSync('終了コードが 1 で、cannot read の行を出す', () => {
        expect(result.code).toBe(1)
        expect(result.error[0]).toMatch(/^error: cannot read \S+generated\.json: /v)
      })
    })
  })

  describe('Node の側の項目が不正なとき', () => {
    const broken = defineTool({
      name: 'broken',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: 'Has no description',
      input: z.strictObject({}),
      output: z.strictObject({}),
      run: () => Promise.resolve(0),
    })

    it('項目がスキーマに合わなければ、invalid entries の行を出して 1 を返し、ファイルを書かない', async () => {
      await explains('`main` の `--write` のテストです。Node の側の項目がスキーマと合わない場合は、`invalid entries` の行を出して 1 を返し、ファイルを書かないことを確認します。')
      const target = givenStepSync('書き込み先の一時のファイルがある', () => temporaryTarget())
      const { result, readError } = whenStepSync('スキーマに合わない項目で --write を実行し、ファイルを読む', () => {
        // eslint-disable-next-line no-restricted-syntax -- スキーマに合わない定義を渡すため、型を外す
        const result = run('--write', target, [{ ...broken, description: undefined } as unknown as ToolDefinition])
        try {
          readFileSync(target)
        }
        catch (error: unknown) {
          return { result, readError: error }
        }
        return { result, readError: undefined }
      })
      thenStepSync('終了コードが 1 で、invalid entries の行を出し、ファイルを書かない', () => {
        expect(result.code).toBe(1)
        expect(result.error).toHaveLength(1)
        expect(result.error[0]).toMatch(/^error: invalid entries: /v)
        expect(readError).toBeInstanceOf(Error)
        expect(readError).toHaveProperty('message', expect.stringContaining('ENOENT'))
      })
    })

    it('同じ ID のツールが 2 つあれば、重複した ID を示す error の行を出して 1 を返す', async () => {
      await explains('`main` の `--check` のテストです。同じ ID のツールが 2 つある場合に、重複した ID を示す `error` の行を出して 1 を返すことを確認します。')
      const target = givenStepSync('存在しない定義書のパスがある', () => temporaryTarget())
      const result = whenStepSync('同じ ID のツールを 2 つ渡して --check を実行する', () => run('--check', target, [alpha, alpha, beta]))
      thenStepSync('終了コードが 1 で、重複した ID を示す error の行を出す', () => {
        expect(result.code).toBe(1)
        expect(result.error).toStrictEqual(['error: duplicate ids: PW-ALPHA\n'])
      })
    })
  })
})

// 見本の ID は、定義書の ID の形をそのまま書かないよう連結で作る
const PREFIX = 'PW'
const SUFFIX = '01'
const CALL = ['verifies', '('].join('')
const idOf = (name: string): string => `${PREFIX}-${name}-${SUFFIX}`
const callOf = (name: string): string => `await ${CALL}context, '${idOf(name)}')`

describe('振る舞いの項目のつなぎ', () => {
  const root = path.resolve(import.meta.dirname, '..')
  const { projects } = ConfigSchema.parse(vitestConfig).test
  const include = projects.flatMap(project => project.test.include)

  const authoredText = readFileSync(path.resolve(root, '../interface/authored.yaml'), 'utf8')
  const authored = authoredFileSchema.parse(parseYaml(authoredText))

  function expectedIds(commands: Parameters<typeof exportEntries>[0]): string[] {
    return exportEntries(commands).flatMap((entry) => {
      const found = authored.entries[entry.id]
      if (found === undefined) throw new Error(`authored.yaml に ${entry.id} が無い`)
      return found.behaviors.map(behavior => behavior.id)
    })
  }

  describe('collectVerifiedIds', () => {
    const files = {
      'tests/interface/a.test.ts': `${callOf('A')}\n// ${callOf('B')}\n/* ${callOf('C')} */\n`,
      'tests/interface/rows.test.ts': `it.for([{ id: '${idOf('D')}' }])('x', async (row, context) => {\n  await ${CALL}context, row.id)\n})\n// '${idOf('E')}'\n`,
      'tests/parity/p.test.ts': callOf('F'),
      'tests/other/o.test.ts': callOf('G'),
      'src/commands/tests/s.test.ts': callOf('H'),
    }

    it('verifies の引数の ID を集め、コメントの中の ID を数えない', async () => {
      await explains('`collectVerifiedIds` のテストです。ファイルを走査した場合に、`verifies` の引数の ID を集め、コメントの中の ID を数えないことを確認します。')
      const directory = givenStepSync('verifies とコメントの中の ID を含むファイルの木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, files)
        return directory
      })
      const ids = whenStepSync('ファイルを走査して、verifies の ID を集める', () => collectVerifiedIds(directory, ['tests/interface/**/*.test.ts', 'src/**/tests/**/*.test.ts']))
      thenStepSync('verifies の引数の ID だけを集め、コメントの中の ID を数えない', () => {
        expect([...ids].toSorted(compareText)).toStrictEqual([idOf('A'), idOf('D'), idOf('H')])
      })
    })

    it('引数がリテラルでない verifies を持つファイルでは、行の ID を数える', async () => {
      await explains('`collectVerifiedIds` のテストです。引数がリテラルでない `verifies` を持つファイルを走査した場合に、行の ID を数えることを確認します。')
      const directory = givenStepSync('引数がリテラルでない verifies を持つファイルの木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, files)
        return directory
      })
      const ids = whenStepSync('そのファイルを走査する', () => collectVerifiedIds(directory, ['tests/interface/rows.test.ts']))
      thenStepSync('行の ID を数える', () => {
        expect(ids).toStrictEqual(new Set([idOf('D')]))
      })
    })

    it('リテラルだけのファイルでは、verifies の外にある ID のリテラルを数えない', async () => {
      await explains('`collectVerifiedIds` のテストです。リテラルだけのファイルを走査した場合に、`verifies` の外にある ID のリテラルを数えないことを確認します。')
      const directory = givenStepSync('リテラルだけの verifies を持つファイルの木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, { 'tests/interface/lit.test.ts': `const x = '${idOf('X')}'\n${callOf('Y')}\n` })
        return directory
      })
      const ids = whenStepSync('そのファイルを走査する', () => collectVerifiedIds(directory, ['tests/**/*.test.ts']))
      thenStepSync('verifies の外にある ID のリテラルを数えない', () => {
        expect(ids).toStrictEqual(new Set([idOf('Y')]))
      })
    })

    it('桁が続く ID は、前の桁までの ID として数えない', async () => {
      await explains('`collectVerifiedIds` のテストです。桁が続く ID を含むファイルを走査した場合に、前の桁までの ID として数えないことを確認します。')
      const directory = givenStepSync('桁が続く ID を含むファイルの木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, { 'tests/interface/long.test.ts': `${CALL}context, row.id)\nconst x = '${idOf('L')}1'\n` })
        return directory
      })
      const ids = whenStepSync('そのファイルを走査する', () => collectVerifiedIds(directory, ['tests/**/*.test.ts']))
      thenStepSync('前の桁までの ID として数えない', () => {
        expect(ids).toStrictEqual(new Set())
      })
    })

    it('文字列の中の // をコメントとして扱わない', async () => {
      await explains('`collectVerifiedIds` のテストです。文字列の中に `//` や `/*` を含むファイルを走査した場合に、それをコメントとして扱わないことを確認します。')
      const directory = givenStepSync('文字列の中に // と /* を含むファイルの木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, { 'tests/interface/str.test.ts': `const a = 'a // b'; ${callOf('S')}\nconst b = "/* c"; ${callOf('T')} */\n` })
        return directory
      })
      const ids = whenStepSync('そのファイルを走査する', () => collectVerifiedIds(directory, ['tests/**/*.test.ts']))
      thenStepSync('文字列の中の // と /* をコメントとして扱わない', () => {
        expect(ids).toStrictEqual(new Set([idOf('S'), idOf('T')]))
      })
    })

    it('include に当たらないファイルと tests/parity の ID を数えない', async () => {
      await explains('`collectVerifiedIds` のテストです。`include` に当たらないファイルと `tests/parity` のファイルを走査した場合に、それらの ID を数えないことを確認します。')
      const directory = givenStepSync('tests/parity と include に当たらないファイルを含む木がある', () => {
        const directory = makeTemporaryDirectory()
        writeTree(directory, files)
        return directory
      })
      const ids = whenStepSync('ファイルを走査する', () => collectVerifiedIds(directory, ['tests/**/*.test.ts']))
      thenStepSync('include に当たらないファイルと tests/parity の ID を数えない', () => {
        expect(ids.has(idOf('F'))).toBe(false)
        expect(ids.has(idOf('H'))).toBe(false)
        expect(ids.has(idOf('G'))).toBe(true)
      })
    })

    it('無い ID を、並べて返す', async () => {
      await explains('`missingIds` のテストです。期待する ID の一覧と集めた ID を比較した場合に、存在しない ID を重複なく並べて返すことを確認します。')
      const expected = givenStepSync('期待する ID に重複があり、集めた ID に無いものを含む', () => ({ expected: [idOf('Z'), idOf('A'), idOf('A')], collected: new Set([idOf('B')]) }))
      const missing = whenStepSync('無い ID を求める', () => missingIds(expected.expected, expected.collected))
      thenStepSync('無い ID が重複なく並んでいる', () => {
        expect(missing).toStrictEqual([idOf('A'), idOf('Z')])
      })
    })
  })

  it('登録済みのツールの項目の ID が、すべて vitest の verifies につながる', async () => {
    await explains('振る舞いの項目のつなぎのテストです。登録済みのツールの項目の ID を調べた場合に、すべてが vitest の `verifies` につながっていることを確認します。')
    const expected = givenStepSync('登録済みのツールの項目の ID がある', () => expectedIds(TOOLS))
    const missing = whenStepSync('vitest の verifies に無い ID を求める', () => missingIds(expected, collectVerifiedIds(root, include)))
    thenStepSync('無い ID が無い', () => {
      expect(missing).toStrictEqual([])
    })
  })

  it('共通の項目の ID が、すべて vitest の verifies につながる', async () => {
    await explains('振る舞いの項目のつなぎのテストです。共通の項目の ID（32 件）を調べた場合に、すべてが vitest の `verifies` につながっていることを確認します。')
    const common = givenStepSync('共通の項目の ID がある', () => authored.common_behaviors.map(behavior => behavior.id))
    const missing = whenStepSync('vitest の verifies に無い ID を求める', () => missingIds(common, collectVerifiedIds(root, include)))
    thenStepSync('ID が 32 件で、無い ID が無い', () => {
      expect(common).toHaveLength(32)
      expect(missing).toStrictEqual([])
    })
  })
})
