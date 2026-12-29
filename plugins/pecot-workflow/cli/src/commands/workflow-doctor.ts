// workflow_doctor。置いたワークフローの版と、要る設定を確かめる。GitHub は読まず、読んだ結果を reads に受ける。
import { z } from 'zod'

import { APP_SETTINGS, areSettingsPresent, evaluateRequirements, isSettingPresent, isOutdated, npxWorkflowMcpLines, PREVIOUS_APP_SETTINGS, hasPecotActionStep } from '@pecot/workflow-core/domain/workflow-template.js'
import type { PreviousSetting, SettingName, WorkflowTemplate } from '@pecot/workflow-core/domain/workflow-template.js'
import { primaryRemoteRepository } from '@pecot/workflow-core/infra/git.js'
import { readAppManifestTemplate } from '../infra/app-manifest-file.js'
import { readBundledWorkflow, readInstalledWorkflow } from '../infra/workflow-file.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { missingAppPermissions } from '@pecot/workflow-core/domain/app-manifest.js'
import { commandHint, hinted, joinHinted } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { doctorSettingsOf } from './official-reads-workflow.js'
import type { DoctorSettings } from './official-reads-workflow.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { DIRECTORY_INPUT, INSTALL_PATH, NAME_INPUT, repositoryRoot, requireTemplate } from './workflow-target.js'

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

export const order = 170

export const tool = defineTool({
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
