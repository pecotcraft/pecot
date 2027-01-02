/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { generatedFileSchema } from '../src/domain/schema.js'
import { validateRepository } from '../src/validate-repository.js'
import { materialize } from './helpers/repository.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.js'
import { replayAsync, settledOf } from '../../living-docs/src/vitest/outcome.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const PW = 'plugins/pecot-workflow/interface'
const PT = 'plugins/pecot-tools/interface'

// 失敗の行の文字列は contracts/definition-format.md の「形式の検証が出す失敗」と同じ形。
const CASES: readonly (readonly [string, readonly string[]])[] = [
  ['valid', []],
  ['entry-missing', [`error: ${PW}/authored.yaml: PW-ISSUE-QUICK: entry is missing (present in generated.json)`]],
  ['entry-missing-partial', []],
  ['partial-empty', []],
  ['entry-extra-partial', [`error: ${PW}/authored.yaml: PW-ISSUE-OLD: entry is not in generated.json (remove it)`]],
  ['entry-extra', [`error: ${PW}/authored.yaml: PW-ISSUE-OLD: entry is not in generated.json (remove it)`]],
  ['field-missing', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: field is missing (write "default" if nothing remains)`]],
  ['field-null', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: expected string but got null`]],
  ['field-empty', [
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: is empty (write "default" if nothing remains)`,
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: prerequisites[0]: is empty`,
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE-02: statement: is empty`,
  ]],
  ['unknown-field', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: owner: unknown field`]],
  ['constraint-name', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: constraints[0].conflicts: unknown input name "mesage"`]],
  ['language', [
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: prerequisites[0]: contains Japanese text (write English)`,
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE-01: statement: has no Japanese text (write Japanese)`,
  ]],
  ['pattern-mismatch', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE-01: statement does not match pattern "unwanted"`]],
  ['annotations', [`error: ${PT}/authored.yaml: PT-AWS-S3-CP: effects has kind "write" but annotations.readOnlyHint is true`]],
  ['behavior-id', [
    `error: ${PT}/authored.yaml: common_behaviors[0].id: "PW-COMMON-01" must be "PT-COMMON-NN" (NN is 2 or more digits)`,
    `error: ${PW}/authored.yaml: PW-COMMON-01: id: is also defined in ${PT}/authored.yaml`,
    `error: ${PW}/authored.yaml: PW-ISSUE-CREATE-01: id: is defined more than once`,
    `error: ${PW}/authored.yaml: PW-ISSUE-QUICK: behaviors[0].id: "PW-ISSUE-QUICK-1" must be "PW-ISSUE-QUICK-NN" (NN is 2 or more digits)`,
  ]],
  ['behavior-id-reverse', [
    `error: ${PW}/authored.yaml: common_behaviors[0].id: "PT-COMMON-01" must be "PW-COMMON-NN" (NN is 2 or more digits)`,
    `error: ${PW}/authored.yaml: PT-COMMON-01: id: is also defined in ${PT}/authored.yaml`,
  ]],
  ['format-unknown', [`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: output.format: unknown value "bogus" (expected one of "text", "json", "none")`]],
  ['file-format', [`error: ${PW}/authored.yaml: format: unknown value 2 (expected 1)`]],
  ['unknown-issue', [`error: tools/docs-site/targets.json: pecot-workflow: root: unknown validation issue (invalid_format): Invalid string: must match pattern /^[a-z0-9][a-z0-9/-]*$/u`]],
  ['resources', []],
  ['resource-missing', [`error: ${PW}/authored.yaml: pecot-template://pr/default: resource is missing (present in generated.json)`]],
  ['resource-extra', [`error: ${PW}/authored.yaml: pecot-template://issue/old: resource is not in generated.json (remove it)`]],
  ['resources-unlisted', [`error: ${PW}/authored.yaml: resources: is only for plugins with resources in generated.json (remove it)`]],
  ['resource-duplicate', [`error: ${PW}/generated.json: pecot-template://issue/task: uri: is defined more than once`]],
  ['yaml-duplicate-key', [`error: ${PW}/authored.yaml:14: map keys must be unique`]],
  ['invalid-json', [`error: ${PW}/generated.json:1: is not valid JSON`]],
  ['interface-missing', [`error: ${PW}: directory is missing (listed in tools/docs-site/targets.json)`]],
  ['targets-invalid', [
    'error: tools/docs-site/targets.json: pecot-workflow: entries: unknown value "all" (expected one of "complete", "partial")',
    'error: tools/docs-site/targets.json: pecot-workflow: coverage: field is missing',
    'error: tools/docs-site/targets.json: pecot-workflow: extra: unknown field',
  ]],
]

// valid の fixture の authored.yaml を書き換える
async function withCommon(plugin: string, replace: (text: string) => string): Promise<string> {
  const root = await materialize('valid')
  const file = path.join(root, plugin, 'authored.yaml')
  await writeFile(file, replace(await readFile(file, 'utf8')))
  return root
}

const SKILL_FEATURE = 'plugins/pecot-workflow/features/pw-skill-sample.feature'

// valid にスキル w-sample を追加し、git に追跡させる
async function withSkill(skill: string, description: string): Promise<string> {
  const root = await materialize('valid')
  const directory = path.join(root, 'plugins/pecot-workflow/skills/w-sample')
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'SKILL.md'), skill)
  await writeFile(path.join(root, SKILL_FEATURE), `Feature: w-sample\n${description}`)
  execFileSync('git', ['add', '--all'], { cwd: root })
  return root
}

// valid の PT-AWS-S3-LS の欄の 1 行を書き換える。書き換えた位置も返し、Then で確かめる
async function withEntryLine(from: string, to: string): Promise<{ root: string, at: number }> {
  const root = await materialize('valid')
  const file = path.join(root, PT, 'authored.yaml')
  const original = await readFile(file, 'utf8')
  const at = original.indexOf(from, original.indexOf('  PT-AWS-S3-LS:\n'))
  await writeFile(file, `${original.slice(0, at)}${to}${original.slice(at + from.length)}`)
  return { root, at }
}

// pecot-workflow の authored.yaml を書き換える。書き換えの前後の文字列も返し、Then で確かめる
async function withRewrite(fixture: string, replace: (text: string) => string): Promise<{ root: string, text: string, original: string }> {
  const root = await materialize(fixture)
  const file = path.join(root, PW, 'authored.yaml')
  const original = await readFile(file, 'utf8')
  const text = replace(original)
  await writeFile(file, text)
  return { root, text, original }
}

describe('validateRepository', () => {
  it.each(CASES)('見本のリポジトリ %s を検証すると、検証エラーの行を過不足なく決まった順で返す', async (name, expected) => {
    await explains(`リポジトリ全体の定義書を検証する \`validateRepository\` のテストです。見本のリポジトリ \`${name}\` を検証した場合に、期待する検証エラーの行だけを、決まった順で返すことを確認します。`)
    const root = await givenStep('見本のリポジトリがある', () => materialize(name))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('見本に応じた検証エラーの行を決まった順で返す', () => {
      expect(result).toEqual(expected)
    })
  })

  const FEATURE = 'plugins/pecot-workflow/features/pw-mcp-issue-create.feature'
  const DESCRIPTION_CASES: readonly (readonly [string, string, string])[] = [
    ['説明文が日本語', 'Feature: issue create\n\n  Issue を作成するツールです。\n', `error: ${FEATURE}: description: contains Japanese text (write English)`],
    ['説明文が無い', 'Feature: issue create\n', `error: ${FEATURE}: Feature 'issue create' has no description`],
    ['別の名前の Feature', 'Feature: issue\n\n  Creates an issue.\n', `error: ${FEATURE}: Feature 'issue create' has no description`],
  ]

  it.each(DESCRIPTION_CASES)('%s の `.feature` があると、その `.feature` のパスを含む検証エラーを返す', async (_name, text, expected) => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。英語の定義書で、項目の `.feature` の説明文が誤っていると、そのファイルの検証エラーを返すことを確認します。')
    const root = await givenStep('誤った説明文の `.feature` を持つ定義書がある', async () => {
      const created = await materialize('valid')
      await writeFile(path.join(created, FEATURE), text)
      return created
    })
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('その `.feature` の検証エラーを返す', () => {
      expect(result).toEqual([expected])
    })
  })

  const REPEATED = `error: ${SKILL_FEATURE}: Feature 'w-sample' repeats a sentence of the SKILL.md description`
  const SKILL_CASES: readonly (readonly [string, string, string, readonly string[]])[] = [
    ['説明文が無い', '`a。b` を作成します。Use when sampling.', '', [`error: ${SKILL_FEATURE}: Feature 'w-sample' has no description`]],
    ['SKILL.md と同じ文が、途中で改行されている', '`a。b` を作成します。Use when sampling.', '\n  見本です。`a。b` を\n  作成します。\n', [REPEATED]],
    ['SKILL.md と同じ文が 2 文目にある', '`a。b` を作成します。Use when sampling.', '\n  見本です。`a。b` を作成します。\n', [REPEATED]],
    ['SKILL.md と違う文だけがある', '`a。b` を作成します。Use when sampling.', '\n  `a。b` を作成するスキルです。\n', []],
  ]

  it.each(SKILL_CASES)('スキルの `.feature` に%sと、その状態に応じた検証エラーを返す', async (_name, description, text, expected) => {
    await explains('スキルの `.feature` の説明文を検証する `validateRepository` のテストです。説明文が無い場合と、`SKILL.md` の `description` と同じ文がある場合に、検証エラーを返すことを確認します。')
    const root = await givenStep('スキルの SKILL.md と `.feature` がある', () => withSkill(`---\nname: w-sample\ndescription: ${JSON.stringify(description)}\n---\n\n# 見本\n`, text))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('説明文の状態に応じた検証エラーを返す', () => {
      expect(result).toEqual(expected)
    })
  })

  it.each([
    ['front matter が無い', '# 見本\n', 'cannot read the description'],
    ['front matter が YAML でない', '---\ndescription: "a\n---\n', 'cannot parse'],
  ])('SKILL.md の %s と、SKILL.md のパスを含むエラーで停止する', async (_name, text, reason) => {
    await explains('スキルの `SKILL.md` を読む `validateRepository` のテストです。`description` を読めない場合に、`SKILL.md` のパスと理由を含むエラーで停止することを確認します。')
    const root = await givenStep('description を読めない SKILL.md がある', () => withSkill(text, ''))
    const outcome = await whenStep('リポジトリを検証する', () => settledOf(() => validateRepository(root)))
    await thenStep('SKILL.md のパスと理由を含むエラーになる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(`plugins/pecot-workflow/skills/w-sample/SKILL.md: ${reason}`)
    })
  })

  it('空白だけの欄は、空の欄として検証エラーにする', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。`on_error` が空白だけの場合に、`is empty` の検証エラーが返ることを確認します。')
    const { root, text, original } = await givenStep('on_error を空白だけにした定義書がある', () => withRewrite('valid', original => original.replace('    on_error: Issues created before the failing file remain on GitHub.\n', '    on_error: "  "\n')))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('on_error が空である検証エラーを返す', () => {
      expect(text).not.toBe(original)
      expect(result).toEqual([
        `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: is empty (write "default" if nothing remains)`,
      ])
    })
  })

  it('2 回続けて検証しても、同じ行を同じ順で返す', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。同じリポジトリを 2 回検証した場合に、検証エラーの行と順序が同じであることを確認します。')
    const root = await givenStep('検証エラーのあるリポジトリがある', () => materialize('behavior-id'))
    const [first, second] = await whenStep('リポジトリを 2 回続けて検証する', async () => [await validateRepository(root), await validateRepository(root)] as const)
    thenStepSync('2 回とも同じ行を同じ順で返す', () => {
      expect(first).toEqual(second)
    })
  })

  it('欄の欠けと statement の pattern の不一致が同時にあっても、両方を同じ実行で報告する', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。`on_error` の欠落と `statement` の `pattern` の不一致が同時にある場合、2 件の検証エラーを同じ実行で返すことを確認します。')
    const { root } = await givenStep('on_error を消し、statement を pattern と合わない文にした定義書がある', () => withRewrite('valid', original => original
      .replace('    on_error: Issues created before the failing file remain on GitHub.\n', '')
      .replace('もしフロントマターが不正なら、終了コード 1 で終わる', 'フロントマターが不正だと、終了コード 1 で終わる')))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('欄の欠けと pattern の不一致の 2 件を返す', () => {
      expect(result).toEqual([
        `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: field is missing (write "default" if nothing remains)`,
        `error: ${PW}/authored.yaml: PW-ISSUE-CREATE-01: statement does not match pattern "unwanted"`,
      ])
    })
  })

  it('別の欄の形が不正でも、environment の検証と behavior の id の重複を検出する', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。`on_error` が存在せず、環境変数名も不正な場合でも、`environment` の検証エラーと、別の plugin と重複する behavior の `id` のエラーが返ることを確認します。')
    const { root } = await givenStep('on_error を消し、環境変数の名前を不正にした、behavior の id が重複する定義書がある', () => withRewrite('behavior-id-reverse', original => original
      .replace('    on_error: Issues created before the failing file remain on GitHub.\n', '')
      .replace('name: PECOT_GITHUB_API_URL', 'name: bad-name')))
    const lines = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('欄の欠けと environment の誤りと id の重複を報告する', () => {
      expect(lines).toContain(`error: ${PW}/authored.yaml: PW-ISSUE-CREATE: on_error: field is missing (write "default" if nothing remains)`)
      expect(lines.some(line => line.includes('environment[0].name') && line.includes('"bad-name"'))).toBe(true)
      expect(lines).toContain(`error: ${PW}/authored.yaml: PT-COMMON-01: id: is also defined in ${PT}/authored.yaml`)
    })
  })

  describe('mcp_output', () => {
    const COMMON = { kind: { type: 'string' }, detail: { type: 'string' }, log: { type: 'string' }, warnings: { type: 'array' } }
    const LS_OUTPUT = {
      type: 'object',
      properties: { lines: { type: 'array' }, ...COMMON },
      additionalProperties: false,
      anyOf: [{ required: ['lines'] }, { required: ['kind', 'detail'] }],
    }

    const EMPTY_FIELDS = '    mcp_output:\n      fields: {}\n'

    interface McpOutputFixture {
      readonly root: string
      readonly entries: readonly unknown[]
      readonly generated: { readonly entries: readonly unknown[] }
    }

    // PT-AWS-S3-LS の mcp.output を差し替え、entry の mcp_output を書き換える。無い entry では diagnostics の前に足す。
    // 差し替えの前後の entries も返し、Then で確かめる
    async function withMcpOutput(mcpOutput: string, entry = 'PT-AWS-S3-LS', output: object = LS_OUTPUT): Promise<McpOutputFixture> {
      const root = await materialize('valid')
      const generatedFile = path.join(root, PT, 'generated.json')
      const generated = generatedFileSchema.parse(JSON.parse(await readFile(generatedFile, 'utf8')))
      const entries = generated.entries.map(item => item.id === 'PT-AWS-S3-LS' && item.mcp?.output !== undefined
        ? { ...item, mcp: { ...item.mcp, output } }
        : item)
      await writeFile(generatedFile, JSON.stringify({ ...generated, entries }))
      const file = path.join(root, entry.startsWith('PW-') ? PW : PT, 'authored.yaml')
      const original = await readFile(file, 'utf8')
      const start = original.indexOf(`  ${entry}:\n`)
      const at = original.indexOf('    diagnostics:', start)
      const head = original.slice(0, at)
      const kept = head.endsWith(EMPTY_FIELDS) ? head.slice(0, -EMPTY_FIELDS.length) : head
      await writeFile(file, `${kept}${mcpOutput}${original.slice(at)}`)
      return { root, entries, generated }
    }

    it('fields のキーが最上位の properties（共通の 4 項目を除く）とそろっていると、検証エラーを返さない', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。`fields` のキーが、`mcp.output` の最上位のプロパティ（共通の 4 項目を除く）と同じ場合に、検証エラーが 0 件であることを確認します。')
      const { root, entries, generated } = await givenStep('fields のキーを最上位の properties にそろえた定義書がある', () => withMcpOutput('    mcp_output:\n      fields:\n        lines: The listed keys.\n'))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('検証エラーを返さない', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([])
      })
    })

    it('fields のキーが最上位の properties と食い違うと、不足しているキーと余分なキーを報告する', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。`fields` のキーが `mcp.output` と食い違う場合に、不足しているキーと余分なキーを示す検証エラーが返ることを確認します。')
      const { root, entries, generated } = await givenStep('fields のキーが最上位の properties と食い違う定義書がある', () => withMcpOutput('    mcp_output:\n      fields:\n        keys: The listed keys.\n        kind: The failure kind.\n'))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('不足しているキーと余分なキーを報告する', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([
          `error: ${PT}/authored.yaml: PT-AWS-S3-LS: mcp_output.fields: has "keys", "kind" not in mcp.output (remove it)`,
          `error: ${PT}/authored.yaml: PT-AWS-S3-LS: mcp_output.fields: is missing "lines" (present in mcp.output)`,
        ])
      })
    })

    it('MCP の面を持たない項目に mcp_output を書くと、削除を求める検証エラーにする', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。MCP の面を持たない項目に `mcp_output` がある場合に、削除を求める検証エラーが返ることを確認します。')
      const { root, entries, generated } = await givenStep('MCP の面を持たない項目に mcp_output を書いた定義書がある', () => withMcpOutput('    mcp_output:\n      fields:\n        url: The issue URL.\n', 'PW-ISSUE-CREATE', { type: 'object', properties: COMMON, additionalProperties: false }))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('削除を求める検証エラーを返す', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([
          `error: ${PW}/authored.yaml: PW-ISSUE-CREATE: mcp_output: is only for entries with an MCP surface (remove it)`,
        ])
      })
    })

    it('MCP の面を持つ項目が mcp_output を書いていないと、書くことを求める検証エラーにする', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。MCP の面を持つ項目に `mcp_output` がない場合に、書くことを求める検証エラーが返ることを確認します。')
      const { root, entries, generated } = await givenStep('MCP の面を持つ項目に mcp_output の無い定義書がある', () => withMcpOutput(''))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('書くことを求める検証エラーを返す', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([
          `error: ${PT}/authored.yaml: PT-AWS-S3-LS: mcp_output: is missing (write each tool field in mcp.output, or an empty fields when it returns none)`,
        ])
      })
    })

    const NOT_CLOSED = `error: ${PT}/generated.json: PT-AWS-S3-LS: mcp.output: is not a closed type (declare every field the tool returns and set additionalProperties to false)`

    it('mcp.output の最上位が閉じていない型だと、検証エラーにする', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。`mcp.output` の最上位に `additionalProperties: false` がない場合に、閉じた型にすることを求める検証エラーが返ることを確認します。')
      const { root, entries, generated } = await givenStep('mcp.output の最上位が閉じていない型の定義書がある', () => withMcpOutput('    mcp_output:\n      fields:\n        lines: The listed keys.\n', 'PT-AWS-S3-LS', { type: 'object', properties: { lines: { type: 'array' }, ...COMMON } }))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('閉じた型を求める検証エラーを返す', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([NOT_CLOSED])
      })
    })

    it('mcp.output の anyOf の枝だけが閉じていて最上位が閉じていないと、検証エラーにする', async () => {
      await explains('`mcp_output`（MCP ツールの出力の説明）の検証のテストです。`anyOf` の枝だけに `additionalProperties: false` があり、最上位にはない場合も、閉じていない型として検証エラーが返ることを確認します。')
      const { root, entries, generated } = await givenStep('mcp.output の anyOf の枝だけが閉じた型の定義書がある', () => withMcpOutput(EMPTY_FIELDS, 'PT-AWS-S3-LS', { type: 'object', properties: COMMON, anyOf: [{ type: 'object', properties: { lines: { type: 'array' } }, additionalProperties: false }] }))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('閉じた型を求める検証エラーを返す', () => {
        expect(entries).not.toEqual(generated.entries)
        expect(result).toEqual([NOT_CLOSED])
      })
    })
  })

  describe('MCP の面の決まった値', () => {
    const FIXED_CASES: readonly (readonly [string, string, string, string])[] = [
      ['stdin', '    stdin: none\n', '    stdin: Reads a list of keys, one per line.\n', 'must be "none" for an entry with an MCP surface (a tool reads its input only from the arguments)'],
      ['diagnostics', '    diagnostics: default\n', '    diagnostics: Prints a warning line for each skipped key.\n', 'must be "default" for an entry with an MCP surface (write warnings in mcp_output and failure text in exit_status)'],
      ['output.format', '    output:\n      format: none\n', '    output:\n      format: text\n      description: One line per key.\n', 'must be "none" for an entry with an MCP surface (describe the result in mcp_output)'],
    ]

    it.each(FIXED_CASES)('MCP の面を持つ項目の %s に決まった値以外を書くと、決まった値と書き先を示す検証エラーにする', async (field, from, to, reason) => {
      await explains('MCP の面を持つ項目の `stdin`・`diagnostics`・`output.format` の検証のテストです。MCP のツールは標準入出力を使わないので、決まった値（`none`・`default`・`none`）以外を書いた場合に、その欄だけの検証エラーが返ることを確認します。')
      const { root, at } = await givenStep('MCP の面を持つ項目の欄に、決まった値以外を書いた定義書がある', () => withEntryLine(from, to))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('その欄の決まった値と書き先を示す検証エラーを返す', () => {
        expect(at).toBeGreaterThan(0)
        expect(result).toEqual([`error: ${PT}/authored.yaml: PT-AWS-S3-LS: ${field}: ${reason}`])
      })
    })
  })

  describe('common_mcp_output', () => {
    const FIELDS = 'common_mcp_output:\n  fields:\n    kind: The failure kind.\n    detail: The failure text.\n    log: The raw output of the aws command.\n    warnings: The warning messages.\n'

    it('MCP の面を持つ項目がある plugin に common_mcp_output がないと、書くことを求める検証エラーにする', async () => {
      await explains('`common_mcp_output`（全ツールに共通の出力の説明）の検証のテストです。MCP の面を持つ項目がある plugin から `common_mcp_output` を削除した場合に、書くことを求める検証エラーが返ることを確認します。')
      const root = await givenStep('MCP の面を持つ項目がある plugin から common_mcp_output を消した定義書がある', () => withCommon(PT, text => text.replace(FIELDS, '')))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('書くことを求める検証エラーを返す', () => {
        expect(result).toEqual([
          `error: ${PT}/authored.yaml: common_mcp_output: is missing (write kind, detail, log and warnings in fields)`,
        ])
      })
    })

    it('common_mcp_output が共通の 4 項目と食い違うと、不足しているキーと余分なキーを報告する', async () => {
      await explains('`common_mcp_output`（全ツールに共通の出力の説明）の検証のテストです。`fields` に共通の 4 項目にないキーがあり、`log` が不足している場合に、それぞれの検証エラーが返ることを確認します。')
      const root = await givenStep('common_mcp_output が共通の 4 項目と食い違う定義書がある', () => withCommon(PT, text => text.replace('    log: The raw output of the aws command.\n', '    lines: The listed keys.\n')))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('不足しているキーと余分なキーを報告する', () => {
        expect(result).toEqual([
          `error: ${PT}/authored.yaml: common_mcp_output.fields: has "lines" that is not a common field (remove it)`,
          `error: ${PT}/authored.yaml: common_mcp_output.fields: is missing "log"`,
        ])
      })
    })

    it('common_mcp_output の説明の言語が prose と違うと、検証エラーにする', async () => {
      await explains('`common_mcp_output`（全ツールに共通の出力の説明）の検証のテストです。`prose` が英語の定義書で、説明が日本語の場合に、英語で書くことを求める検証エラーが返ることを確認します。')
      const root = await givenStep('common_mcp_output の説明を日本語にした英語の定義書がある', () => withCommon(PT, text => text.replace('The failure kind.', '失敗の種別です。')))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('英語で書くことを求める検証エラーを返す', () => {
        expect(result).toEqual([
          `error: ${PT}/authored.yaml: common_mcp_output.fields.kind: contains Japanese text (write English)`,
        ])
      })
    })

    it('MCP の面を持つ項目がない plugin に common_mcp_output を書くと、削除を求める検証エラーにする', async () => {
      await explains('`common_mcp_output`（全ツールに共通の出力の説明）の検証のテストです。MCP の面を持つ項目がない plugin に `common_mcp_output` がある場合に、削除を求める検証エラーが返ることを確認します。')
      const root = await givenStep('MCP の面を持つ項目がない plugin に common_mcp_output を書いた定義書がある', () => withCommon(PW, text => `${text}${FIELDS}`))
      const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
      thenStepSync('削除を求める検証エラーを返す', () => {
        expect(result).toEqual([
          `error: ${PW}/authored.yaml: common_mcp_output: is only for plugins with an MCP surface (remove it)`,
        ])
      })
    })
  })

  it('resource の summary の言語が prose と違うと、検証エラーにする', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。`prose` が英語の定義書で、resource の `summary` が日本語の場合に、英語で書くことを求める検証エラーが返ることを確認します。')
    const { root, text, original } = await givenStep('resource の summary を日本語にした英語の定義書がある', () => withRewrite('resources', original => original.replace('summary: The body of a task issue.', 'summary: タスクの Issue の本文です。')))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('英語で書くことを求める検証エラーを返す', () => {
      expect(text).not.toBe(original)
      expect(result).toEqual([
        `error: ${PW}/authored.yaml: pecot-template://issue/task: summary: contains Japanese text (write English)`,
      ])
    })
  })

  it('targets.json が存在しないと、ファイルがないことを報告する', async () => {
    await explains('リポジトリ全体の定義書を検証する `validateRepository` のテストです。`tools/docs-site/targets.json` が存在しないリポジトリを検証した場合に、`file is missing` の検証エラーを 1 行返すことを確認します。')
    const root = await givenStep('targets.json の無いリポジトリがある', () => materialize('empty'))
    const result = await whenStep('リポジトリを検証する', () => validateRepository(root))
    thenStepSync('ファイルが無いことを 1 行で報告する', () => {
      expect(result).toEqual(['error: tools/docs-site/targets.json: file is missing'])
    })
  })
})
