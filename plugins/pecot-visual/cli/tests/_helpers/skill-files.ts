// plugins/pecot-visual/skills/ のファイルを、配信の処理を使わずに読む。シナリオと単体のテストの期待値にする。
/* eslint-disable security/detect-non-literal-fs-filename -- スキルのディレクトリの中だけを読む */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { parse } from 'yaml'

import { CLI_ROOT } from './mcp-stdio.js'
import { isRecord } from './records.js'

export interface SourceSkill {
  readonly name: string
  readonly description: string
  readonly uri: string
  /**
  URI と、ファイルの内容
  */
  readonly files: ReadonlyMap<string, string>
}

const SKILLS_ROOT = path.resolve(CLI_ROOT, '..', 'skills')

export function sourceSkills(root: string = SKILLS_ROOT): readonly SourceSkill[] {
  const names = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).toSorted((left, right) => left.localeCompare(right, 'en'))
  return names.map((name) => {
    const entries = readdirSync(path.join(root, name), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    const files = new Map(entries.map((entry) => {
      const file = path.join(entry.parentPath, entry.name)
      return [`skill://${path.relative(root, file).split(path.sep).join('/')}`, readFileSync(file, 'utf8')]
    }))
    const uri = `skill://${name}/SKILL.md`
    const frontmatter: unknown = parse(files.get(uri)?.split(/^---$/mu, 2)[1] ?? '')
    if (!isRecord(frontmatter)) throw new TypeError(`${uri} に frontmatter がありません`)
    return { name: String(frontmatter['name']), description: String(frontmatter['description']), uri, files }
  })
}
