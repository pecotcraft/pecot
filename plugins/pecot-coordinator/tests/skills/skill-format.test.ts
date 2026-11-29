// スキルの形を Agent Skills の仕様（agentskills.io/specification）と、その参照の検証器 skills-ref の validator.py に合わせて確かめる。
// 予約語と XML のタグの制約は、Claude の Agent Skills の文書から足した。いずれも 2026-11-29 に読んだ。仕様の版と日付の表示は無い。
import path from 'node:path'

import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { glob, isRecord, readPluginFile, skillFiles } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const ALLOWED_KEYS = new Set(['name', 'description', 'license', 'allowed-tools', 'metadata', 'compatibility'])
const NAME_MAX = 64
const DESCRIPTION_MAX = 1024
const COMPATIBILITY_MAX = 500
const NAME_CHARACTERS = /^[a-z0-9-]+$/u
const RESERVED_WORDS = ['anthropic', 'claude']
const XML_TAG = /<\/?[A-Za-z][^<>]*>/u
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

// 書記素でなく Unicode のコードポイントで数える。skills-ref は Python の len で数える
function length(text: string): number {
  // eslint-disable-next-line @typescript-eslint/no-misused-spread -- コードポイントで数えるのが目的
  return [...text].length
}

function nameFormatProblems(skill: Skill): readonly string[] {
  const name = skill.frontmatter['name']
  if (typeof name !== 'string') return [`${skill.file}: name が文字列でない`]
  const problems: string[] = []
  if (length(name) < 1 || length(name) > NAME_MAX) problems.push(`${skill.file}: name が 1〜${String(NAME_MAX)} 文字でない`)
  if (!NAME_CHARACTERS.test(name)) problems.push(`${skill.file}: name '${name}' が英小文字・数字・ハイフンのほかの文字を含む`)
  if (name.startsWith('-') || name.endsWith('-')) problems.push(`${skill.file}: name '${name}' の先頭か末尾がハイフン`)
  if (name.includes('--')) problems.push(`${skill.file}: name '${name}' がハイフンを続けている`)
  return problems
}

function nameContentProblems(skill: Skill): readonly string[] {
  const name = skill.frontmatter['name']
  if (typeof name !== 'string') return [`${skill.file}: name が文字列でない`]
  const problems: string[] = []
  if (name !== skill.directory) problems.push(`${skill.file}: name '${name}' が親ディレクトリの名前 '${skill.directory}' と違う`)
  for (const word of RESERVED_WORDS) {
    if (name.toLowerCase().includes(word)) problems.push(`${skill.file}: name '${name}' が予約語 '${word}' を含む`)
  }
  if (XML_TAG.test(name)) problems.push(`${skill.file}: name が XML のタグを含む`)
  return problems
}

function descriptionProblems(skill: Skill): readonly string[] {
  const description = skill.frontmatter['description']
  if (typeof description !== 'string') return [`${skill.file}: description が文字列でない`]
  const problems: string[] = []
  const size = length(description.trim())
  if (size < 1 || size > DESCRIPTION_MAX) problems.push(`${skill.file}: description が 1〜${String(DESCRIPTION_MAX)} 文字でない（${String(size)} 文字）`)
  if (XML_TAG.test(description)) problems.push(`${skill.file}: description が XML のタグを含む`)
  return problems
}

function optionalFieldProblems(skill: Skill): readonly string[] {
  const problems: string[] = []
  const { compatibility, metadata } = skill.frontmatter
  if (compatibility !== undefined) {
    if (typeof compatibility !== 'string') problems.push(`${skill.file}: compatibility が文字列でない`)
    else if (length(compatibility) < 1 || length(compatibility) > COMPATIBILITY_MAX) problems.push(`${skill.file}: compatibility が 1〜${String(COMPATIBILITY_MAX)} 文字でない`)
  }
  if (metadata !== undefined) {
    if (isRecord(metadata)) {
      for (const [key, value] of Object.entries(metadata)) {
        if (typeof value !== 'string') problems.push(`${skill.file}: metadata の ${key} の値が文字列でない`)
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
  it('どのスキルの frontmatter も、仕様の 6 つのキーのほかを持たない', async () => {
    await explains('`skills/*/SKILL.md` の frontmatter のキーのテストです。キーが `name`・`description`・`license`・`allowed-tools`・`metadata`・`compatibility` の中に限られることを確認します。')
    let skills: readonly Skill[] = []
    await step('スキルの frontmatter を読む', () => {
      skills = readSkills()
    })
    await step('仕様に無いキーが無いことを確かめる', () => {
      expect(skills.length).toBeGreaterThan(0)
      const extra = skills.flatMap(skill => Object.keys(skill.frontmatter).filter(key => !ALLOWED_KEYS.has(key)).map(key => `${skill.file}: ${key}`))
      expect(extra).toEqual([])
    })
  })

  it('どのスキルの name も、64 文字以内の英小文字・数字・ハイフンで、先頭・末尾・連続のハイフンを持たない', async () => {
    await explains('`skills/*/SKILL.md` の `name` の書式のテストです。1〜64 文字の英小文字・数字・ハイフンだけで、先頭・末尾・連続のハイフンが存在しないことを確認します。')
    let skills: readonly Skill[] = []
    await step('スキルの frontmatter を読む', () => {
      skills = readSkills()
    })
    await step('name の書式に外れたスキルが無いことを確かめる', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => nameFormatProblems(skill))).toEqual([])
    })
  })

  it('どのスキルの name も、親ディレクトリの名前と同じで、予約語と XML のタグを含まない', async () => {
    await explains('`skills/*/SKILL.md` の `name` の中身のテストです。親ディレクトリの名前と一致し、予約語の `anthropic`・`claude` と XML のタグを含まないことを確認します。')
    let skills: readonly Skill[] = []
    await step('スキルの frontmatter を読む', () => {
      skills = readSkills()
    })
    await step('name の中身の決まりに外れたスキルが無いことを確かめる', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => nameContentProblems(skill))).toEqual([])
    })
  })

  it('どのスキルの description も、1024 文字以内の空でない文字列で、XML のタグを含まない', async () => {
    await explains('`skills/*/SKILL.md` の `description` のテストです。1〜1024 文字の文字列で、XML のタグを含まないことを確認します。')
    let skills: readonly Skill[] = []
    await step('スキルの frontmatter を読む', () => {
      skills = readSkills()
    })
    await step('description の決まりに外れたスキルが無いことを確かめる', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => descriptionProblems(skill))).toEqual([])
    })
  })

  it('compatibility は 500 文字以内の空でない文字列で、metadata の値はすべて文字列になる', async () => {
    await explains('`skills/*/SKILL.md` の任意のキーのテストです。`compatibility` があれば 1〜500 文字の文字列で、`metadata` があれば値がすべて文字列のマッピングであることを確認します。')
    let skills: readonly Skill[] = []
    await step('スキルの frontmatter を読む', () => {
      skills = readSkills()
    })
    await step('任意のキーの決まりに外れたスキルが無いことを確かめる', () => {
      expect(skills.length).toBeGreaterThan(0)
      expect(skills.flatMap(skill => optionalFieldProblems(skill))).toEqual([])
    })
  })
})

describe('スキルの本文のリンク', () => {
  it('SKILL.md と references の相対リンクは、参照先のファイルと見出しが存在する', async () => {
    await explains('`skills/` の下の Markdown の相対リンクのテストです。リンクが 1 件以上あり、参照先のファイルと、`#` で指す見出しがすべて存在することを確認します。')
    let result: LinkCheck = { checked: 0, missing: [] }
    await step('skills の下の Markdown の相対リンクを集めて参照先を調べる', () => {
      result = checkLinks(glob('skills/**/*.md'))
    })
    await step('リンクが 1 件以上あり、参照先の無いリンクが無いことを確かめる', () => {
      // 走査が空振りして通るのを止める
      expect(result.checked).toBeGreaterThan(0)
      expect(result.missing).toEqual([])
    })
  })
})
