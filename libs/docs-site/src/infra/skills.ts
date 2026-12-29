import path from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { skillFile, skillsOf } from '../domain/descriptions.js'
import type { Subject } from '../domain/requirements.js'
import { LoadError, readText } from './load.js'

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/u
const frontMatterSchema = z.object({ description: z.string() }).loose()

// SKILL.md のパスごとの、front matter の description を返す
export async function loadSkillDescriptions(root: string, subjects: readonly Subject[]): Promise<Map<string, string>> {
  const files = skillsOf(subjects).map(skill => skillFile(skill))
  return new Map(await Promise.all(files.map(async file => [file, await descriptionIn(root, file)] as const)))
}

async function descriptionIn(root: string, file: string): Promise<string> {
  const text = await readText(path.join(root, file)) ?? ''
  const parsed = frontMatterSchema.safeParse(frontMatterOf(text, file))
  if (!parsed.success) throw new LoadError(`${file}: cannot read the description`)
  return parsed.data.description
}

function frontMatterOf(text: string, file: string): unknown {
  try {
    return parse(FRONT_MATTER.exec(text)?.[1] ?? '')
  }
  catch (error) {
    throw new LoadError(`${file}: cannot parse: ${error instanceof Error ? (error.message.split('\n', 1)[0] ?? 'unknown') : 'unknown'}`)
  }
}
