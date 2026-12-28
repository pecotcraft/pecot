// 同梱するスキル（<plugin-root>/skills/）を読み、MCP の Resources・Skills Extension と skill_read が使用する形にする。
// ファイルは起動時に読んだ内容だけを使用する。後からファイルが変わっても、どちらの結果も一致する。

import path from 'node:path'

import { SkillCatalog } from '@modelcontextprotocol/server/ext/skills'
import type { Skill, SkillFiles, SkillWarning } from '@modelcontextprotocol/server/ext/skills'
import { nodeSkillFiles } from '@modelcontextprotocol/server/ext/skills/node'

import { resolvePluginRoot } from '../_shared/plugin-root.js'

const SKILL_SCHEME = 'skill://'
const MARKDOWN_EXTENSION = '.md'

export interface BundledSkillFile {
  readonly uri: string
  readonly mimeType: string
  readonly text: string
}

export interface BundledSkill {
  /**
  SKILL.md の URI
  */
  readonly uri: string
  readonly name: string
  readonly description: string
  /**
  SKILL.md を含む、すべてのファイル
  */
  readonly files: readonly BundledSkillFile[]
}

export interface BundledSkills {
  /**
  McpServer の extensions に指定するカタログ
  */
  readonly extension: SkillCatalog
  readonly skills: readonly BundledSkill[]
}

export function bundledSkillsRoot(): string {
  return path.join(resolvePluginRoot(), 'skills')
}

/**
root の下のすべてのスキルを読む。1 つでも誤りがあるか、スキルが 1 つも無いと失敗する。
*/
export async function loadBundledSkills(root: string = bundledSkillsRoot()): Promise<BundledSkills> {
  const problems: SkillWarning[] = []
  const contents = new Map<string, Uint8Array>()
  try {
    // strict でも、スキルが無いことと、SKILL.md の大文字と小文字の誤りは、onWarning にだけ届く。
    const extension = await SkillCatalog.load(retainingFiles(nodeSkillFiles(root), contents), {
      strict: true,
      onWarning: (warning) => { problems.push(warning) },
    })
    if (problems.length > 0) throw new Error(problems.map(problem => `${problem.path}: ${problem.message}`).join('\n'))
    return { extension, skills: extension.entries.map(entry => bundledSkill(entry, contents)) }
  }
  catch (error: unknown) {
    throw new Error(`cannot load the skills in ${root}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

function retainingFiles(files: SkillFiles, contents: Map<string, Uint8Array>): SkillFiles {
  return {
    list: async directory => await files.list(directory),
    read: async (file) => {
      const content = contents.get(file) ?? await files.read(file)
      contents.set(file, content)
      return content
    },
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- SDK の Skill は mutable
function bundledSkill(entry: Skill, contents: ReadonlyMap<string, Uint8Array>): BundledSkill {
  const resources = Array.isArray(entry.resources) ? entry.resources : []
  return {
    uri: entry.uri,
    name: entry.frontmatter.name,
    description: entry.frontmatter.description,
    files: resources.map(({ uri }) => ({ uri, mimeType: mimeTypeOf(uri), text: textOf(uri, contents) })),
  }
}

// SDK は MIME タイプを公開しない。同じ値になることは skill-read.test.ts が、すべてのファイルについて確かめる。
function mimeTypeOf(uri: string): string {
  return uri.endsWith(MARKDOWN_EXTENSION) ? 'text/markdown' : 'application/octet-stream'
}

function textOf(uri: string, contents: ReadonlyMap<string, Uint8Array>): string {
  const content = contents.get(decodeURIComponent(uri.slice(SKILL_SCHEME.length)))
  if (content === undefined) throw new Error(`${uri} was not read`)
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content)
  }
  catch {
    throw new Error(`${uri} is not UTF-8 text`)
  }
}
