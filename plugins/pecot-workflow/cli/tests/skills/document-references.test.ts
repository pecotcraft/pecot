/**
@module-tag component
*/
// skills の相対リンクと /pecot-w:<スキル名> の参照先の実在を確かめる。
//
// anchor の slug は github-slugger のアルゴリズムの部分移植。
// 記号と結合文字の扱いは本体と違う近似。今の文書では本体と同じ結果になることを確かめてある。
// 文字クラスに \p{L}\p{N} を使い、CJK の見出しを残す。ASCII だけにすると全ての CJK の見出しが死んだリンクと誤判定される。
import { globSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'
import { compareStrings } from '../parity/baseline.js'
import { pluginRoot, readPluginFile } from './_helpers/documents.js'

testFeature('PW-SKILL-COMMON')

const MD_LINK = /\[[^\]]*\]\(([^)]+)\)/gu
const INLINE_CODE = /`[^`]*`/gu
const SKILL_REFERENCE = /\/pecot-w:(w-[a-z-]*[a-z])/gu

interface Line {
  readonly number: number
  readonly text: string
}

function glob(pattern: string): readonly string[] {
  return globSync(pattern, { cwd: pluginRoot }).toSorted(compareStrings)
}

/**
fence の外の行を、1 始まりの行番号付きで返す。
``` のフェンスだけに対応し、~~~ のフェンスとフェンスの入れ子には対応しない
*/
function nonFencedLines(text: string): readonly Line[] {
  const lines: Line[] = []
  let isInFence = false
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trimStart().startsWith('```')) {
      isInFence = !isInFence
    }
    else if (!isInFence) {
      lines.push({ number: index + 1, text: line })
    }
  }
  return lines
}

/**
GitHub 方式で見出しを slug にする。重複した slug には、ファイル全体の通し番号で -1・-2 を付ける
*/
function githubSlug(heading: string, seen: Map<string, number>): string {
  const slug = heading.toLowerCase().replaceAll('`', '').replaceAll(/[^\p{L}\p{N}_\- ]/gu, '').replaceAll(' ', '-')
  const count = seen.get(slug) ?? 0
  seen.set(slug, count + 1)
  return count > 0 ? `${slug}-${String(count)}` : slug
}

function headingText(line: string): string | undefined {
  return /^#{1,6}\s+(\S.*)$/u.exec(line.trim())?.[1]?.trim()
}

function githubSlugs(file: string): ReadonlySet<string> {
  const seen = new Map<string, number>()
  const slugs = new Set<string>()
  const lines = nonFencedLines(readPluginFile(file))
  for (const { text } of lines) {
    const heading = headingText(text)
    if (heading !== undefined) slugs.add(githubSlug(heading, seen))
  }
  return slugs
}

function isFile(relative: string): boolean {
  return globSync(relative, { cwd: pluginRoot }).length === 1
}

describe('skills の相対リンク', () => {
  it('skills/**/*.md の相対 markdown リンクと anchor が実在する', async () => {
    await explains('スキルの Markdown のリンクのテストです。`skills` 配下の相対リンクの参照先のファイルと anchor がすべて存在することを確認し、リンクが 10 件を超えることも確認します。')
    const pattern = await givenStep('確かめる文書が skills 配下の Markdown になっている', () => 'skills/**/*.md')
    const { offenders, checked } = await whenStep('skills 配下の Markdown の相対リンクの参照先を調べる', () => {
      const offenders: string[] = []
      let checked = 0
      for (const file of glob(pattern)) {
        const lines = nonFencedLines(readPluginFile(file))
        for (const { number, text } of lines) {
          // リンクのテキストに ` を含む例があるので、inline code を除いてからリンクを拾う。除いても (path) の構造は残る
          const scrubbed = text.replaceAll(INLINE_CODE, '')
          for (const match of scrubbed.matchAll(MD_LINK)) {
            const target = (match[1] ?? '').trim()
            if (/^(?:https?:\/\/|mailto:|#)/u.test(target) || !target.includes('.md')) continue
            const [pathPart = '', anchor = ''] = target.split('#', 2)
            const resolved = path.relative(pluginRoot, path.resolve(pluginRoot, path.dirname(file), pathPart))
            const where = `${file}:${String(number)}`
            checked += 1
            if (!isFile(resolved)) offenders.push(`${where}: missing file -> ${target}`)
            else if (anchor !== '' && !githubSlugs(resolved).has(anchor)) offenders.push(`${where}: missing anchor -> ${target}`)
          }
        }
      }
      return { offenders, checked }
    })
    await thenStep('リンクが 10 件を超え、参照先の無いリンクが無い', () => {
      // 走査が空振りして通るのを止める
      expect(checked).toBeGreaterThan(10)
      expect(offenders).toEqual([])
    })
  })
})

describe('スキルの参照', () => {
  it('配布する文書とソースの /pecot-w:<スキル名> が、skills/<スキル名>/SKILL.md として存在する', async () => {
    await explains('スキルの参照のテストです。配布する文書とソースに書かれた `/pecot-w:<スキル名>` が、すべて `skills/<スキル名>/SKILL.md` として存在することを確認します。')
    const pattern = await givenStep('確かめるスキルの定義が skills/*/SKILL.md になっている', () => 'skills/*/SKILL.md')
    const { skills, offenders } = await whenStep('スキルの一覧と、参照元の /pecot-w:<スキル名> を調べる', () => {
      const found: string[] = []
      const skills = new Set(glob(pattern).map(file => path.basename(path.dirname(file))))
      const sources = [
        'README.md',
        ...glob('skills/**/*.md'),
        ...glob('agents/*.md'),
        ...glob('hooks/**/*.{sh,md,json}'),
        ...glob('cli/src/**/*.ts'),
        ...glob('cli/templates/**/*.{md,yml}'),
        ...glob('cli/workflows/*.yml'),
      ]
      for (const source of sources) {
        for (const match of readPluginFile(source).matchAll(SKILL_REFERENCE)) {
          const name = match[1] ?? ''
          if (!skills.has(name)) found.push(`${source}: /pecot-w:${name}`)
        }
      }
      return { skills, offenders: found }
    })
    await thenStep('スキルがあり、存在しない参照が無い', () => {
      expect(skills.size).toBeGreaterThan(0)
      expect(offenders).toEqual([])
    })
  })
})
