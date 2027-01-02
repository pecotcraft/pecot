// workflow_install。導入先のリポにワークフローを置く。GitHub は読まず、読んだ結果を reads に受ける。
import { z } from 'zod'

import { isOutdated, isTemplateVersionOutdated, keepUserFields, movedPecotActionVersions, outdatedPecotActionVersions, pecotActionReferences, pecotActionVersions, pinPecotActions, readTemplateVersion, removedLines } from '@pecot/workflow-core/domain/workflow-template.js'
import { readBundledWorkflow, readInstalledWorkflow, writeWorkflow } from '../infra/workflow-file.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, inputNameHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { parseOfficial } from './official-reads.js'
import { COMMIT } from './official-reads-workflow.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Operation, Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { DIRECTORY_INPUT, INSTALL_PATH, NAME_INPUT, repositoryRoot, requireTemplate } from './workflow-target.js'

function versionOf(text: string | undefined): number | undefined {
  return text === undefined ? undefined : readTemplateVersion(text)?.version
}

// pecot の action を置くリポ。ワークフローの uses の `pecotcraft/pecot/<パス>` と同じ
const ACTIONS_OWNER = 'pecotcraft'
const ACTIONS_REPOSITORY = 'pecot'

/**
ワークフローがタグで指す pecot の action を、reads.commit（get_commit でタグを読んだ結果）の SHA に直す
*/
function pinnedTemplate(out: Readonly<Output>, bundled: string, commit: unknown): string {
  const tags = [...new Set(pecotActionReferences(bundled).map(reference => reference.tag))]
  const [tag] = tags
  if (tag === undefined) return bundled
  if (tags.length > 1) return stopWith(out, `the bundled template points at more than one tag of the pecot actions: ${tags.join(', ')}`, 'other')
  if (commit === undefined) {
    return stopWith(out, `read the commit of tag ${tag} with get_commit (owner ${ACTIONS_OWNER}, repo ${ACTIONS_REPOSITORY}, sha ${tag}) and pass its result as reads.commit`, 'invalid-input')
  }
  const { sha } = parseOfficial(out, 'get_commit', COMMIT, commit, 'reads.commit')
  return pinPecotActions(bundled, () => sha)
}

// 置いたファイルの、更新が必要な理由
function outdatedReason(name: string, installed: string, bundled: string): string {
  const current = readTemplateVersion(installed)
  const latest = readTemplateVersion(bundled)
  if (isTemplateVersionOutdated(current, latest)) return `workflow template ${name} is outdated (installed ${String(current?.version ?? 'unknown')}, bundled ${String(latest?.version)})`
  const moved = movedPecotActionVersions(installed)
  return moved.length > 0
    ? `workflow template ${name} calls the pecot actions at a path that version ${moved.join(' and ')} does not have`
    : `the pecot actions of workflow template ${name} are outdated (installed ${outdatedPecotActionVersions(installed, bundled).join(', ')}, bundled ${pecotActionVersions(bundled).join(', ')})`
}

const INSTALL_OUTPUT = z.strictObject({
  path: z.string().describe('Path of the workflow file from the repository root'),
  version: z.number().describe('Version of the bundled template'),
  installedVersion: z.number().optional().describe('Version of the file already in the repository; omitted when there is no file or no version marker'),
  written: z.boolean().describe('Whether the file was written (false on check)'),
  upToDate: z.boolean().optional().describe('With check: whether neither the file in the repository nor the pecot actions in it are older than the bundled template'),
  removedLines: z.array(z.string()).optional().describe('With force: lines of the previous file that are not in the updated file, such as your changes outside the begin and end markers. Lines between the markers are kept. A line that pecot removed from the template since the previous version is listed too'),
})

const INSTALL_READS = z.object({
  commit: z.unknown().optional().describe(`Result of get_commit with owner ${ACTIONS_OWNER}, repo ${ACTIONS_REPOSITORY} and sha the pecot-actions/v<version> tag the template uses; the template is written with the actions pinned to its sha (not needed with check)`),
})

export const order = 160

export const tool = defineTool({
  name: 'workflow_install',
  title: 'Install workflow template',
  openWorld: false,
  writes: { destructive: true, idempotent: false },
  description: 'Write a GitHub Actions workflow template of pecot into the repository',
  hasOwnDirectory: true,
  input: z.strictObject({
    name: NAME_INPUT,
    check: z.boolean().default(false).describe('Write nothing; check that neither the file in the repository nor the pecot actions in it are older than the bundled template'),
    force: z.boolean().default(false).describe('Update the file when it already exists: keep the lines between its begin and end markers, and replace the rest with the bundled template'),
    directory: DIRECTORY_INPUT,
    reads: INSTALL_READS.optional().describe('Results of the official GitHub MCP reads'),
  }),
  output: INSTALL_OUTPUT,
  run: (input, io) => {
    const out = createOutput<z.input<typeof INSTALL_OUTPUT>>(false, io)
    if (input.check && input.force) {
      const message = hinted`${inputNameHint(INSTALL_PATH, 'check')} cannot be used with ${inputNameHint(INSTALL_PATH, 'force')}`
      return stopWith(out, message, 'invalid-input', USAGE_EXIT_CODE)
    }
    const template = requireTemplate(out, input.name)
    const root = repositoryRoot(out, input.directory)
    const bundled = readBundledWorkflow(template)
    const version = versionOf(bundled) ?? 0
    const installed = readInstalledWorkflow(root, template)
    const installedVersion = versionOf(installed)
    const base = { path: template.destination, version, ...installedVersion !== undefined && { installedVersion } }

    if (input.check) {
      const isUpToDate = installed !== undefined && !isOutdated(installed, bundled)
      out.result({ ...base, written: false, upToDate: isUpToDate })
      if (isUpToDate) {
        out.done({ verb: 'unchanged', target: `${template.destination} (workflow template ${template.name} ${String(version)})` })
        return Promise.resolve(0)
      }
      const state = installed === undefined ? `${template.destination} is missing` : outdatedReason(template.name, installed, bundled)
      const run = commandHint(INSTALL_PATH, { name: template.name, ...installed !== undefined && { force: true } })
      return stopWith(out, hinted`${state}\nupdate it with: ${run}`, 'not-ready')
    }

    if (installed !== undefined && !input.force) {
      return stopWith(out, hinted`${template.destination} already exists\nupdate it with: ${commandHint(INSTALL_PATH, { name: template.name, force: true })}`, 'already-exists', USAGE_EXIT_CODE)
    }
    const pinned = pinnedTemplate(out, bundled, input.reads?.commit)
    const content = installed === undefined ? pinned : keepUserFields(installed, pinned)
    const removed = installed === undefined ? undefined : removedLines(installed, content)
    if (removed !== undefined && removed.length > 0) out.warning(`these lines are not in the updated file:\n${removed.join('\n')}`)
    const operation: Operation = { verb: installed === undefined ? 'create' : 'update', target: template.destination }
    const result = { ...base, ...removed !== undefined && { removedLines: [...removed] } }
    writeWorkflow(root, template, content)
    out.done(operation)
    out.result({ ...result, written: true })
    return Promise.resolve(0)
  },
})
