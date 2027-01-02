/**
@module-tag component
*/
// 根拠は code.claude.com/docs/en/skills の Frontmatter reference と、claude.com/docs/plugins/build。
// build が指す claude.com/docs/skills/how-to も読んだ。どれも 2026-11-29 に読み、版の表示は無い。
import path from 'node:path'

import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { glob, isRecord, readPluginFile, skillFiles } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

testFeature('PC-SKILL-COMMON')

// 表の 1 行目「Claude Code skills at any level, including plugin skills」に従う。pecot-c はプラグインとして配る。
// スキルの upload・Skills API の 6 つのキーの制限（Using skill frontmatter outside Claude Code）は当てない
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'name', 'description', 'when_to_use', 'argument-hint', 'arguments', 'disable-model-invocation', 'user-invocable',
  'allowed-tools', 'disallowed-tools', 'model', 'effort', 'context', 'agent', 'background',
  'hooks', 'paths', 'shell', 'metadata', 'license', 'compatibility',
])
const NAME_MAX = 64
const DESCRIPTION_MAX = 1024
// 一覧は description と when_to_use をこの長さで切る。つなぎの ' - ' は文書に無く、Claude Code 2.1.332 の一覧から取った
const LISTING_MAX = 1536
const LISTING_SEPARATOR = ' - '
const COMPATIBILITY_MAX = 500
const NAME_CHARACTERS = /^[a-z0-9-]+$/u
const ANGLE_BRACKET = /[<>]/u
const MD_LINK = /\[[^\]]*\]\(([^)]+)\)/gu
const INLINE_CODE = /`[^`]*`/gu
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu

interface Skill {
  readonly file: string
  readonly directory: string
  readonly frontmatter: Readonly<Record<string, unknown>>
}

// 先頭の ---〜--- を YAML として読む。frontmatter が無い・閉じていない・マッピングでないときは投げる
function readFrontmatter(file: string): Readonly<Record<string, unknown>> {
  const lines = readPluginFile(file).split(/\r?\n/u)
  if (lines[0] !== '---') throw new Error(`${file}: frontmatter が無い`)
  const end = lines.indexOf('---', 1)
  if (end === -1) throw new Error(`${file}: frontmatter の閉じの --- が無い`)
  const data: unknown = parse(lines.slice(1, end).join('\n'))
  if (!isRecord(data)) throw new Error(`${file}: frontmatter がマッピングでない`)
  return data
}

function readSkills(): readonly Skill[] {
  return skillFiles().map(file => ({
    file,
    directory: path.basename(path.dirname(file)),
    frontmatter: readFrontmatter(file),
  }))
}

// 文書は文字の数え方を定めていないので、書記素でなく Unicode のコードポイントで数える
function length(text: string): number {
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- コードポイントで数えるのが目的
  return [...text].length
}

function nameProblems(skill: Skill): readonly string[] {
  const name = skill.frontmatter['name']
  if (typeof name !== 'string') return [`${skill.file}: name が文字列でない`]
  const problems: string[] = []
  if (length(name) < 1 || length(name) > NAME_MAX) problems.push(`${skill.file}: name が 1〜${String(NAME_MAX)} 文字でない`)
  if (!NAME_CHARACTERS.test(name)) problems.push(`${skill.file}: name '${name}' が英小文字・数字・ハイフンのほかの文字を含む`)
  if (name !== skill.directory) problems.push(`${skill.file}: name '${name}' が親ディレクトリの名前 '${skill.directory}' と違う`)
  return problems
}

function descriptionProblems(skill: Skill): readonly string[] {
  const { description, when_to_use: whenToUse } = skill.frontmatter
  if (typeof description !== 'string') return [`${skill.file}: description が文字列でない`]
  if (whenToUse !== undefined && typeof whenToUse !== 'string') return [`${skill.file}: when_to_use が文字列でない`]
  const problems: string[] = []
  const size = length(description.trim())
  if (size < 1 || size > DESCRIPTION_MAX) problems.push(`${skill.file}: description が 1〜${String(DESCRIPTION_MAX)} 文字でない（${String(size)} 文字）`)
  const listing = whenToUse === undefined ? description.trim() : `${description.trim()}${LISTING_SEPARATOR}${whenToUse.trim()}`
  if (length(listing) > LISTING_MAX) problems.push(`${skill.file}: description と when_to_use をつなぐと ${String(LISTING_MAX)} 文字を超える（${String(length(listing))} 文字）`)
  if (ANGLE_BRACKET.test(description)) problems.push(`${skill.file}: description が < か > を含む`)
  if (whenToUse !== undefined && ANGLE_BRACKET.test(whenToUse)) problems.push(`${skill.file}: when_to_use が < か > を含む`)
  return problems
}

function optionalFieldProblems(skill: Skill): readonly string[] {
  const problems: string[] = []
  const { compatibility, metadata } = skill.frontmatter
  if (compatibility !== undefined) {
    if (typeof compatibility !== 'string') problems.push(`${skill.file}: compatibility が文字列でない`)
    else if (length(compatibility) > COMPATIBILITY_MAX) problems.push(`${skill.file}: compatibility が ${String(COMPATIBILITY_MAX)} 文字を超える`)
  }
  if (metadata !== undefined) {
    if (isRecord(metadata)) {
      for (const key of Object.keys(metadata)) {
        if (ALLOWED_KEYS.has(key)) problems.push(`${skill.file}: metadata のキー ${key} が frontmatter のキーの名前と同じ`)
      }
    }
    else {
      problems.push(`${skill.file}: metadata がマッピングでない`)
    }
  }
  return problems
}

interface Line {
  readonly number: number
  readonly text: string
}

// ``` のフェンスの外の行を、1 始まりの行番号付きで返す
function nonFencedLines(text: string): readonly Line[] {
  const lines: Line[] = []
  let isInFence = false
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trimStart().startsWith('```')) isInFence = !isInFence
    else if (!isInFence) lines.push({ number: index + 1, text: line })
  }
  return lines
}

// GitHub の見出しの slug の近似。CJK を残すため \p{L}\p{N} を使う。重なった slug には -1・-2 を付ける
function headingSlugs(file: string): ReadonlySet<string> {
  const seen = new Map<string, number>()
  const slugs = new Set<string>()
  const lines = nonFencedLines(readPluginFile(file))
  for (const { text } of lines) {
    const heading = /^#{1,6}\s+(\S.*)$/u.exec(text.trim())?.[1]?.trim()
    if (heading === undefined) continue
    const slug = heading.toLowerCase().replaceAll('`', '').replaceAll(/[^\p{L}\p{N}_\- ]/gu, '').replaceAll(' ', '-')
    const count = seen.get(slug) ?? 0
    seen.set(slug, count + 1)
    slugs.add(count > 0 ? `${slug}-${String(count)}` : slug)
  }
  return slugs
}

interface LinkCheck {
  readonly checked: number
  readonly missing: readonly string[]
}

function checkLinks(files: readonly string[]): LinkCheck {
  const existing = new Set(glob('**/*'))
  const missing: string[] = []
  let checked = 0
  for (const file of files) {
    const lines = nonFencedLines(readPluginFile(file))
    for (const { number, text } of lines) {
      const links = text.replaceAll(INLINE_CODE, '').matchAll(MD_LINK)
      for (const match of links) {
        const target = (match[1] ?? '').trim()
        if (EXTERNAL.test(target)) continue
        const [pathPart = '', anchor = ''] = target.split('#', 2)
        const resolved = pathPart === '' ? file : path.posix.normalize(path.posix.join(path.posix.dirname(file), pathPart))
        const where = `${file}:${String(number)}`
        checked += 1
        if (!existing.has(resolved)) missing.push(`${where}: 参照先のファイルが無い -> ${target}`)
        else if (anchor !== '' && !headingSlugs(resolved).has(anchor)) missing.push(`${where}: 参照先の見出しが無い -> ${target}`)
      }
    }
  }
  return { checked, missing }
}

describe('スキルの frontmatter', () => {
  it('どのスキルの frontmatter も、Claude Code の文書の表にあるキーだけを持つ', async () => {
    await explains('`skills/*/SKILL.md` の frontmatter のキーのテストです。キーが、Claude Code の文書の Frontmatter reference の表にある 20 個の中に限られることを確認します。')
    await givenStep('skills の下に SKILL.md がある', () => skillFiles())
    const skills = await whenStep('スキルの frontmatter を読む', () => readSkills())
    await thenStep('表に無いキーを持つスキルが無い', () => {
      expect(skills.length).toBeGreaterThan(0)
      const extra = skills.flatMap(skill => Object.keys(skill.frontmatter).filter(key => !ALLOWED_KEYS.has(key)).map(key => `${skill.file}: ${key}`))
      expect(extra).toEqual([])
    })
  })

  it('どのスキルの name も、64 文字以内の英小文字・数字・ハイフンで、親ディレクトリの名前と同じ', async () => {
    await explains('`skills/*/SKILL.md` の `name` のテストです。1〜64 文字の英小文字・数字・ハイフンだけで、親ディレクトリの名前と一致することを確認します。')
    await givenStep('skills の下に SKILL.md がある', () => skillFiles())
    const skills = await whenStep('スキルの frontmatter を読む', () => readSkills())
    await thenStep('name の決まりに外れたスキルが無い', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => nameProblems(skill))).toEqual([])
    })
  })

  it('どのスキルの description も 1024 文字以内の空でない文字列で、when_to_use とつないで 1536 文字以内になり、< と > を含まない', async () => {
    await explains('`skills/*/SKILL.md` の `description` と `when_to_use` のテストです。`description` が 1〜1024 文字で、`when_to_use` とつないで 1536 文字以内になることを確認します。どちらも `<`・`>` を含まないことも確認します。')
    await givenStep('skills の下に SKILL.md がある', () => skillFiles())
    const skills = await whenStep('スキルの frontmatter を読む', () => readSkills())
    await thenStep('description と when_to_use の決まりに外れたスキルが無い', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => descriptionProblems(skill))).toEqual([])
    })
  })

  it('compatibility は 500 文字以内の文字列で、metadata は frontmatter のキーの名前を使わないマッピングになる', async () => {
    await explains('`skills/*/SKILL.md` の任意のキーのテストです。`compatibility` があれば 500 文字以内の文字列で、`metadata` があれば frontmatter のキーの名前をキーに使わないマッピングであることを確認します。')
    await givenStep('skills の下に SKILL.md がある', () => skillFiles())
    const skills = await whenStep('スキルの frontmatter を読む', () => readSkills())
    await thenStep('任意のキーの決まりに外れたスキルが無い', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => optionalFieldProblems(skill))).toEqual([])
    })
  })
})

describe('スキルの本文のリンク', () => {
  it('SKILL.md と references の相対リンクは、参照先のファイルと見出しが存在する', async () => {
    await explains('`skills/` の下の Markdown の相対リンクのテストです。読んだファイルが 1 つ以上あり、相対リンクの参照先のファイルと、`#` で指す見出しがすべて存在することを確認します。')
    const files = await givenStep('skills の下に Markdown のファイルがある', () => glob('skills/**/*.md'))
    const result = await whenStep('相対リンクを集めて参照先を調べる', () => checkLinks(files))
    await thenStep('読んだファイルが 1 つ以上あり、参照先の無いリンクが無い', () => {
      // 走査が空振りして通るのを止める。今のスキルは相対リンクを持たないので、ファイルの数で止める
      expect(files.length).toBeGreaterThan(0)
      expect(result.missing).toEqual([])
    })
  })
})
