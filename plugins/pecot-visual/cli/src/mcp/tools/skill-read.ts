// skill_read ツール。MCP の Resources を読めないクライアントのエージェントに、同じ URI で同じ内容を返す。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { BundledSkill, BundledSkillFile } from '../../infra/skills/catalog.js'
import { toCallToolResult, type ResourceLink } from '../result.js'
import type { ToolDefinition } from '../server.js'
import { toolOutputFields } from './_shared.js'

const skillReadInput = z.object({
  uri: z.string().describe('URI of the file to read, e.g. skill://v-evidence/SKILL.md or skill://v-evidence/references/evidence-spec.md'),
})

const contentOutput = z.strictObject({
  uri: z.string().describe('URI of the file'),
  mimeType: z.string().describe('MIME type of the file'),
  text: z.string().describe('Full text of the file'),
})
const skillReadOutput = toolOutputFields({
  contents: z.array(contentOutput).describe('Same array as contents in the result of resources/read (success only)'),
})

/**
スキルの一覧を先頭に置く。長い説明を途中で切るクライアントでも、URI が残るため。
*/
function descriptionOf(skills: readonly BundledSkill[]): string {
  return [
    'Reads the instructions (skills) bundled with this server. Skills:',
    ...skills.map(skill => `- ${skill.uri}`),
    '',
    'Before creating or editing a diagram, a slide deck or an evidence workbook, read the SKILL.md of the matching skill with this tool and follow it. '
    + 'Resolve the relative paths in SKILL.md against its URI and read those files with this tool as well.',
    '',
    'When to use each skill:',
    ...skills.map(skill => `- ${skill.name}: ${skill.description.trim()}`),
  ].join('\n')
}

function parsedUri(uri: string): URL | undefined {
  return URL.parse(uri) ?? undefined
}

function linksOf(skill: BundledSkill): readonly ResourceLink[] {
  return skill.files
    .filter(file => file.uri !== skill.uri)
    .map(({ uri, mimeType }) => ({ uri, name: uri.slice(uri.lastIndexOf('/') + 1), mimeType }))
}

function notFoundDetail(uri: string, skills: readonly BundledSkill[]): string {
  const skill = skills.find(candidate => parsedUri(candidate.uri)?.host === parsedUri(uri)?.host)
  return [
    `skill file not found: ${uri}`,
    'Skills:',
    ...skills.map(candidate => `- ${candidate.uri}`),
    ...(skill === undefined ? [] : [`Files of ${skill.name}:`, ...skill.files.map(file => `- ${file.uri}`)]),
  ].join('\n')
}

interface FoundFile {
  readonly skill: BundledSkill
  readonly file: BundledSkillFile
}

function findFile(uri: string, skills: readonly BundledSkill[]): FoundFile | undefined {
  const normalized = parsedUri(uri)?.href
  for (const skill of skills) {
    const file = skill.files.find(candidate => candidate.uri === normalized)
    if (file !== undefined) return { skill, file }
  }
  return undefined
}

export function skillReadTool(skills: readonly BundledSkill[]): ToolDefinition {
  return {
    name: 'skill_read',
    config: {
      title: 'Read bundled skill',
      description: descriptionOf(skills),
      inputSchema: skillReadInput,
      outputSchema: skillReadOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handler: (arguments_: Readonly<Record<string, unknown>>): Promise<CallToolResult> => {
      const { uri } = skillReadInput.parse(arguments_)
      const found = findFile(uri, skills)
      if (found === undefined) {
        return Promise.resolve(toCallToolResult({ ok: false, kind: 'skill-resource-not-found', detail: notFoundDetail(uri, skills), data: {} }))
      }
      const { skill, file } = found
      return Promise.resolve(toCallToolResult({
        ok: true,
        data: { contents: [{ ...file }] },
        message: `skill_read: ${file.uri}`,
        ...(file.uri === skill.uri && { links: linksOf(skill) }),
      }))
    },
  }
}
