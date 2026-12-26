// workflow install・workflow doctor。導入先のリポにワークフローを置き、版と要る設定を確かめる。GitHub は読まず、読んだ結果を reads に受ける。
import { z } from 'zod'

import { APP_SETTINGS, areSettingsPresent, evaluateRequirements, findWorkflowTemplate, isSettingPresent, isOutdated, npxWorkflowMcpLines, pecotActionReferences, pinPecotActions, PREVIOUS_APP_SETTINGS, readTemplateVersion, userLines, hasPecotActionStep, WORKFLOW_TEMPLATES } from '@pecot/workflow-core/domain/workflow-template.js'
import type { PreviousSetting, SettingName, WorkflowTemplate } from '@pecot/workflow-core/domain/workflow-template.js'
import { gitToplevel, primaryRemoteRepository } from '@pecot/workflow-core/infra/git.js'
import { readAppManifestTemplate } from '../infra/app-manifest-file.js'
import { readBundledWorkflow, readInstalledWorkflow, writeWorkflow } from '../infra/workflow-file.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { missingAppPermissions } from '@pecot/workflow-core/domain/app-manifest.js'
import { commandHint, hinted, inputNameHint, joinHinted } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { directorySchema } from '@pecot/workflow-core/commands-shared/directory-option.js'
import { parseOfficial } from './official-reads.js'
import { COMMIT, doctorSettingsOf } from './official-reads-workflow.js'
import type { DoctorSettings } from './official-reads-workflow.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Operation, Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'

const NAME_INPUT = z.string().describe(`Name of the workflow template (${WORKFLOW_TEMPLATES.map(template => template.name).join(', ')})`)
const DIRECTORY_INPUT = directorySchema.optional().describe('Root of the target Git repository (absolute or relative path; default: the current directory)')

function requireTemplate(out: Readonly<Output>, name: string): WorkflowTemplate {
  return findWorkflowTemplate(name) ?? stopWith(out, `unknown workflow template: ${name}\navailable: ${WORKFLOW_TEMPLATES.map(item => item.name).join(', ')}`, 'invalid-input', USAGE_EXIT_CODE)
}

// 置き先はリポのルートから決めるので、サブディレクトリで打ってもルートに置く
function repositoryRoot(out: Readonly<Output>, directory: string | undefined): string {
  const start = directory ?? process.cwd()
  return gitToplevel({ cwd: start }) ?? stopWith(out, `${start} is not in a Git repository`, 'git-unresolved')
}

function versionOf(text: string | undefined): number | undefined {
  return text === undefined ? undefined : readTemplateVersion(text)?.version
}

// pecot の action を置くリポ。ワークフローの uses の `pecotcraft/pecot/actions/<処理>` と同じ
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

const INSTALL_OUTPUT = z.strictObject({
  path: z.string().describe('Path of the workflow file from the repository root'),
  version: z.number().describe('Version of the bundled template'),
  installedVersion: z.number().optional().describe('Version of the file already in the repository; omitted when there is no file or no version marker'),
  written: z.boolean().describe('Whether the file was written (false on check)'),
  upToDate: z.boolean().optional().describe('With check: whether the file in the repository has the version of the bundled template'),
  removedLines: z.array(z.string()).optional().describe('With force: lines you added between the begin and end markers, which the bundled template replaces'),
})

const INSTALL_PATH = ['workflow', 'install']

const INSTALL_READS = z.object({
  commit: z.unknown().optional().describe(`Result of get_commit with owner ${ACTIONS_OWNER}, repo ${ACTIONS_REPOSITORY} and sha the pecot-actions/v<version> tag the template uses; the template is written with the actions pinned to its sha (not needed with check)`),
})

const workflowInstallCommand = defineTool({
  name: 'workflow_install',
  title: 'Install workflow template',
  openWorld: false,
  writes: { destructive: true, idempotent: false },
  description: 'Write a GitHub Actions workflow template of pecot into the repository',
  hasOwnDirectory: true,
  input: z.strictObject({
    name: NAME_INPUT,
    check: z.boolean().default(false).describe('Write nothing; check that the file in the repository has the version of the bundled template'),
    force: z.boolean().default(false).describe('Overwrite the file when it already exists'),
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
      const state = installed === undefined ? `${template.destination} is missing` : `workflow template ${template.name} is outdated (installed ${installedVersion === undefined ? 'unknown' : String(installedVersion)}, bundled ${String(version)})`
      const run = commandHint(INSTALL_PATH, { name: template.name, ...installed !== undefined && { force: true } })
      return stopWith(out, hinted`${state}\nupdate it with: ${run}`, 'not-ready')
    }

    if (installed !== undefined && !input.force) {
      return stopWith(out, hinted`${template.destination} already exists\noverwrite it with: ${commandHint(INSTALL_PATH, { name: template.name, force: true })}`, 'already-exists', USAGE_EXIT_CODE)
    }
    const removed = installed === undefined ? [] : userLines(installed, bundled)
    if (removed.length > 0) out.warning(`these lines between the markers will be removed:\n${removed.join('\n')}`)
    const operation: Operation = { verb: installed === undefined ? 'create' : 'update', target: template.destination }
    const result = { ...base, ...installed !== undefined && { removedLines: [...removed] } }
    const content = pinnedTemplate(out, bundled, input.reads?.commit)
    writeWorkflow(root, template, content)
    out.done(operation)
    out.result({ ...result, written: true })
    return Promise.resolve(0)
  },
})

const DOCTOR_ITEM = z.strictObject({
  name: z.string().describe('What was checked: the workflow file, the template version, a secret or variable, the permissions of the installation of the GitHub App (only for a template that uses the App), or the Claude GitHub App (only for a template that uses it)'),
  state: z.enum(['ok', 'missing', 'outdated', 'skipped']).describe('ok, missing, outdated, or skipped (not readable; not counted as missing)'),
})

const DOCTOR_OUTPUT = z.strictObject({
  repository: z.string().describe('Repository of the git remote (owner/repo)'),
  items: z.array(DOCTOR_ITEM).describe('Checked items in the order of the output lines'),
  ready: z.boolean().describe('Whether nothing is missing or outdated'),
})

// Claude の App が入っているかは、リポのトークンでは読めない。App を使うワークフローだけ入れる
const CLAUDE_APP_ITEM: z.input<typeof DOCTOR_ITEM> = { name: 'Claude GitHub App', state: 'skipped' }

function stateOf(isOk: boolean): 'ok' | 'outdated' {
  return isOk ? 'ok' : 'outdated'
}

/**
置いたファイルの版の項目と、npx の `@pecot/workflow-mcp` から pecot の action に移ったかの項目。
後者は、同梱のワークフローが action を使うか、置いたファイルが npx で呼ぶときだけ出す
*/
function templateItems(template: Readonly<WorkflowTemplate>, installed: string, bundled: string): readonly z.input<typeof DOCTOR_ITEM>[] {
  const hasNpxCall = npxWorkflowMcpLines(installed).length > 0
  const isActionTemplate = hasPecotActionStep(bundled)
  return [
    { name: template.destination, state: 'ok' },
    { name: `workflow template ${template.name}`, state: stateOf(!isOutdated(installed, bundled)) },
    ...hasNpxCall || isActionTemplate
      ? [{ name: `${template.destination} calls the pecot actions, not npx @pecot/workflow-mcp`, state: stateOf(!hasNpxCall && (!isActionTemplate || hasPecotActionStep(installed))) }]
      : [],
  ]
}

const APP_PERMISSIONS_ITEM = 'GitHub App installation permissions'
const APP_CREATE_PATH = ['app', 'create']
const PERMISSIONS_HELP = 'https://docs.github.com/en/apps/using-github-apps/approving-updated-permissions-for-a-github-app'

function describeSetting(setting: Readonly<SettingName>): string {
  return `${setting.kind} ${setting.name}`
}

const APP_SETTINGS_TEXT = APP_SETTINGS.map(setting => describeSetting(setting)).join(' and ')

interface AppReport {
  readonly items: readonly z.input<typeof DOCTOR_ITEM>[]
  /**
  失敗の文に続ける手順
  */
  readonly guidance: readonly (string | HintedText)[]
  readonly warnings: readonly string[]
}

const NO_APP_REPORT: AppReport = { items: [], guidance: [], warnings: [] }

// インストールの権限を manifest の権限と比べる。結果に権限が無ければ skipped
function permissionsReport(permissions: DoctorSettings['permissions']): Pick<AppReport, 'items' | 'guidance'> {
  if (permissions === undefined) return { items: [{ name: APP_PERMISSIONS_ITEM, state: 'skipped' }], guidance: [] }
  const shortages = missingAppPermissions(permissions, readAppManifestTemplate().default_permissions)
  if (shortages.length === 0) return { items: [{ name: APP_PERMISSIONS_ITEM, state: 'ok' }], guidance: [] }
  const lines = shortages.map(shortage => `  ${shortage.name}: needs ${shortage.required}, ${shortage.granted === undefined ? 'not granted' : `granted ${shortage.granted}`}`)
  const guidance = [
    'the installation of the GitHub App lacks permissions that the pecot workflows need:',
    ...lines,
    'add them on the settings page of the GitHub App (Permissions & events)',
    'then open the installation under GitHub Apps in the settings of the organization, and approve the permission update',
    `see ${PERMISSIONS_HELP}`,
  ]
  return { items: [{ name: APP_PERMISSIONS_ITEM, state: 'missing' }], guidance: [guidance.join('\n')] }
}

function migrationGuidance(found: readonly PreviousSetting[]): HintedText {
  const install = (name: string): HintedText => hinted`${commandHint(INSTALL_PATH, { name, force: true })}`
  return joinHinted([
    'secrets and variables are set under previous names, which the bundled workflows no longer read:',
    ...found.map(({ previous, current }) => `  ${describeSetting(previous)} -> ${current.name}`),
    'move to the new names in this order:',
    hinted`  1. create the GitHub App and set ${APP_SETTINGS_TEXT}: call ${commandHint(APP_CREATE_PATH)}`,
    '     when the organization already has them, add this repository to their repository access instead',
    hinted`  2. update the workflow files: call ${install('github-ops')}, then ${install('board-sync')}`,
    '  3. after checking that no other repository uses the previous names, delete the secrets and variables under them',
  ])
}

const REGISTRATION_GUIDANCE: HintedText = joinHinted([
  `${APP_SETTINGS_TEXT} are not set for this repository`,
  'when the organization already has them, add this repository to their repository access in the settings of the organization (Secrets and variables > Actions)',
  hinted`when the organization does not have them, call ${commandHint(APP_CREATE_PATH)}`,
])

// App を使うワークフローの、インストールの権限・前の名前・登録の手順。App を使わないか、ほかの組で要件を満たすなら何も足さない
function appReport(template: Readonly<WorkflowTemplate>, settings: Readonly<DoctorSettings>): AppReport {
  const options = template.requirements.flatMap(requirement => requirement.options)
  const appNames = new Set(APP_SETTINGS.map(setting => setting.name))
  const others = options.filter(option => option.every(setting => !appNames.has(setting.name)))
  if (others.length === options.length || others.some(option => areSettingsPresent(settings.names, option) === true)) return NO_APP_REPORT
  const isRegistered = areSettingsPresent(settings.names, APP_SETTINGS)
  const previous = PREVIOUS_APP_SETTINGS.filter(setting => isSettingPresent(settings.names, setting.previous) === true)
  const permissions = permissionsReport(isRegistered === true ? settings.permissions : undefined)
  if (isRegistered === true) {
    const names = previous.map(setting => describeSetting(setting.previous)).join(' and ')
    const unread = settings.permissionsError === undefined ? [] : [`could not read the GitHub App installation permissions: ${settings.permissionsError}\ncheck that the GitHub App is installed on this repository, and that the Client ID and the private key belong to the same App`]
    const warnings = [...unread, ...(previous.length === 0 ? [] : [`${names} are set under previous names; the bundled workflows do not read them\nafter checking that no other repository uses them, delete them`])]
    return { ...permissions, warnings }
  }
  if (isRegistered === undefined) return { ...permissions, warnings: [] }
  return { items: permissions.items, guidance: [previous.length > 0 ? migrationGuidance(previous) : REGISTRATION_GUIDANCE], warnings: [] }
}

const DOCTOR_READS = z.object({
  settings: z.unknown().optional().describe('Result of the workflow-doctor operation of github-ops: the JSON of its PECOT_RESULT line, or its result. Omit it, or pass a failed one, when github-ops cannot run yet; the secrets, the variables and the permissions of the GitHub App are then skipped'),
})

const workflowDoctorCommand = defineTool({
  name: 'workflow_doctor',
  title: 'Check workflow setup',
  openWorld: false,
  description: 'Check that the repository has the workflow file and the settings it needs, and say how to fix what is missing: the secrets and variables, the permissions of the installation of the GitHub App, and secrets and variables left under previous names. They come from the workflow-doctor operation of github-ops in reads.settings; without it they are skipped',
  hasOwnDirectory: true,
  input: z.strictObject({
    name: NAME_INPUT,
    directory: DIRECTORY_INPUT,
    reads: DOCTOR_READS.optional().describe('Results of the reads the check needs'),
  }),
  output: DOCTOR_OUTPUT,
  run: (input, io) => {
    const out = createOutput<z.input<typeof DOCTOR_OUTPUT>>(false, io)
    const template = requireTemplate(out, input.name)
    const root = repositoryRoot(out, input.directory)
    const location = primaryRemoteRepository(root)
    if (location === undefined) return stopWith(out, 'cannot read the repository from the git remote\ncheck it with: git remote -v', 'git-unresolved')
    const { owner, repository } = location

    const installed = readInstalledWorkflow(root, template)
    const fileItems: readonly z.input<typeof DOCTOR_ITEM>[] = installed === undefined
      ? [{ name: template.destination, state: 'missing' }]
      : templateItems(template, installed, readBundledWorkflow(template))

    const settings = doctorSettingsOf(input.reads?.settings) ?? stopWith(out, 'reads.settings is not the result of the workflow-doctor operation of github-ops\npass the JSON of its PECOT_RESULT line, or its result', 'invalid-input')
    const app = appReport(template, settings)
    const items = [...fileItems, ...evaluateRequirements(template.requirements, settings.names), ...app.items, ...template.claudeApp ? [CLAUDE_APP_ITEM] : []]

    out.data(items.map(item => `${item.state}: ${item.name}`).join('\n'))
    for (const warning of app.warnings) out.warning(warning)
    const failing = items.filter(item => item.state === 'missing' || item.state === 'outdated')
    out.result({ repository: `${owner}/${repository}`, items, ready: failing.length === 0 })
    const summary = `${String(failing.length)} item(s) of workflow ${template.name} are missing or outdated`
    return failing.length > 0 ? stopWith(out, joinHinted([summary, ...app.guidance]), 'repo-setting-missing') : Promise.resolve(0)
  },
})

export const WORKFLOW_TOOLS: readonly ToolDefinition[] = [workflowInstallCommand, workflowDoctorCommand]
