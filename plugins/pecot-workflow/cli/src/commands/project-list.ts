// project_list。projects/ にある設定ファイルを並べる。
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import { compareStrings } from '@pecot/workflow-core/domain/python-format.js'
import { getActiveConfigPath, loadConfig, projectsDirectory } from '@pecot/workflow-core/infra/config-store.js'
import { resolveRealPath } from '@pecot/workflow-core/infra/paths.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { isMissingPath } from './missing-path.js'

// projects/ の *.json のファイル名（名前順）。ディレクトリが無ければ空
function readProjectFiles(directory: string): readonly string[] {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- プロジェクトルート配下の設定ディレクトリ
    return readdirSync(directory).filter(name => name.endsWith('.json')).toSorted(compareStrings)
  }
  catch (error: unknown) {
    if (isMissingPath(error)) return []
    throw error
  }
}

const LIST_ROW = z.strictObject({
  name: z.string().describe('Name of the project config (the file name without .json)'),
  active: z.boolean().describe('Whether this config is the active project'),
  owner: z.string().optional().describe('Owner of the board, for projects_list and projects_write (omitted when the config cannot be read)'),
  project_number: z.int().optional().describe('Number of the board, for projects_list and projects_write (omitted when the config cannot be read)'),
})

// 公式の MCP でボードを読み書きするための owner と番号。読めない設定は名前だけを出す
function boardOf(file: string): { readonly owner?: string, readonly project_number?: number } {
  try {
    const config = loadConfig(file)
    return { owner: config.owner, project_number: config.project.number }
  }
  catch {
    return {}
  }
}

const LIST_OUTPUT = z.strictObject({
  projects: z.array(LIST_ROW).describe('Project configs under the projects directory (an empty array when there is none)'),
})

export const order = 10

export const tool = defineTool({
  name: 'project_list',
  title: 'List projects',
  openWorld: false,
  description: 'List available projects',
  input: z.strictObject({}),
  output: LIST_OUTPUT,
  run: (_input, io) => {
    const out = createOutput<z.input<typeof LIST_OUTPUT>>(false, io)
    const lines = ['=== Projects ===']
    const directory = projectsDirectory()
    const files = readProjectFiles(directory)
    if (files.length === 0) {
      lines.push('  none')
      out.data(lines.join('\n'))
      out.result({ projects: [] })
      return Promise.resolve(0)
    }
    const active = getActiveConfigPath()
    const projects: z.input<typeof LIST_ROW>[] = []
    for (const file of files) {
      const isActive = active !== undefined && resolveRealPath(path.join(directory, file)) === resolveRealPath(active)
      lines.push(`  ${path.parse(file).name}${isActive ? ' [ACTIVE]' : ''}`)
      projects.push({ name: path.parse(file).name, active: isActive, ...boardOf(path.join(directory, file)) })
    }
    out.data(lines.join('\n'))
    out.result({ projects })
    return Promise.resolve(0)
  },
})
