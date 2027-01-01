// workflow_doctor。置いたワークフローの版と、要る設定を確かめる。GitHub は読まず、読んだ結果を reads に受ける。
import { z } from 'zod'

import { activeRequirements, APP_SETTINGS, areSettingsPresent, evaluateRequirements, findWorkflowTemplate, isOutdated, isSettingPresent, isTemplateVersionOutdated, movedPecotActionVersions, outdatedPecotActionVersions, PREVIOUS_APP_SETTINGS, readTemplateVersion } from '@pecot/workflow-core/domain/workflow-template.js'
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
  name: z.string().describe('What was checked: the workflow file on the default branch, its template version, a secret or variable, or the permissions of the installation of the GitHub App (only for a template that uses the App)'),
  state: z.enum(['ok', 'missing', 'outdated', 'skipped']).describe('ok, missing, outdated, or skipped (could not be checked; detail says how to check it)'),
})

const DOCTOR_OUTPUT = z.strictObject({
  repository: z.string().describe('Repository of the git remote (owner/repo)'),
  items: z.array(DOCTOR_ITEM).describe('Checked items in the order of the output lines'),
  ready: z.boolean().describe('Whether every item is ok; false while an item is skipped'),
})

const APP_PERMISSIONS_ITEM = 'GitHub App installation permissions'
const APP_CREATE_PATH = ['app', 'create']
const DOCTOR_PATH = ['workflow', 'doctor']
const SETTINGS_PLACE = 'Settings > Secrets and variables > Actions'
const PERMISSIONS_HELP = 'https://docs.github.com/en/apps/using-github-apps/approving-updated-permissions-for-a-github-app'

function describeSetting(setting: Readonly<SettingName>): string {
  return `${setting.kind} ${setting.name}`
}

const APP_SETTINGS_TEXT = APP_SETTINGS.map(setting => describeSetting(setting)).join(' and ')

type Item = z.input<typeof DOCTOR_ITEM>
type Guidance = string | HintedText

interface Report {
  readonly items: readonly Item[]
  /**
  失敗の文に続ける手順
  */
  readonly guidance: readonly Guidance[]
}

interface AppReport extends Report {
  readonly warnings: readonly string[]
}

const NO_APP_REPORT: AppReport = { items: [], guidance: [], warnings: [] }

const MERGE = 'merge it into the default branch'

function installHint(name: string, isUpdate: boolean): HintedText {
  return hinted`call ${commandHint(INSTALL_PATH, { name, ...isUpdate && { force: true } })}`
}

// 作業中のブランチのファイルが今の版なら、マージだけで足りる
function fileGuidance(template: Readonly<WorkflowTemplate>, subject: string, working: string | undefined, bundled: string): HintedText {
  if (working !== undefined && !isOutdated(working, bundled)) return joinHinted([subject, `the working tree has ${template.destination} of the current version; ${MERGE}`])
  const step = working === undefined ? 'create it' : 'update it'
  return joinHinted([subject, hinted`${step}: ${installHint(template.name, working !== undefined)}, then ${MERGE}`])
}

// 更新が必要な理由
function outdatedSubject(destination: string, isOldVersion: boolean, oldActions: readonly string[], movedActions: readonly string[]): string {
  if (isOldVersion) return `${destination} on the default branch is older than the version of the plugin`
  return movedActions.length > 0
    ? `${destination} calls the pecot actions at a path that version ${movedActions.join(' and ')} does not have`
    : `${destination} calls the pecot actions of version ${oldActions.join(' and ')}, which is older than the version of the plugin`
}

// 既定のブランチのファイルの有無と版。作業中のブランチのファイルは、action の版の判定と案内の選択に使う
function fileReport(template: Readonly<WorkflowTemplate>, settings: Readonly<DoctorSettings>, working: string | undefined): Report {
  const { destination, name } = template
  const versionItem = `workflow template ${name}`
  const bundled = readBundledWorkflow(template)
  const released = settings.files.get(destination)
  if (released === undefined) {
    // pecot-github-ops.yml の導入は、設定の読み取りの案内に含む
    const guidance = working === undefined && name !== 'github-ops' ? [fileGuidance(template, `the working tree does not have ${destination}`, working, bundled)] : []
    return { items: [{ name: destination, state: 'skipped' }], guidance }
  }
  if (!released.present) return { items: [{ name: destination, state: 'missing' }], guidance: [fileGuidance(template, `the default branch does not have ${destination}`, working, bundled)] }
  const isOldVersion = isTemplateVersionOutdated(released.version, readTemplateVersion(bundled))
  // SHA で固定した action の版は読み取りの結果に無いので、作業中のブランチのファイルで判定する
  const oldActions = working === undefined ? [] : outdatedPecotActionVersions(working, bundled)
  const movedActions = working === undefined ? [] : movedPecotActionVersions(working)
  if (!isOldVersion && oldActions.length === 0 && movedActions.length === 0) return { items: [{ name: destination, state: 'ok' }, { name: versionItem, state: 'ok' }], guidance: [] }
  return {
    items: [{ name: destination, state: 'ok' }, { name: versionItem, state: 'outdated' }],
    guidance: [fileGuidance(template, outdatedSubject(destination, isOldVersion, oldActions, movedActions), working, bundled)],
  }
}

const READ_AGAIN: Guidance = joinHinted([
  'then start pecot-github-ops.yml with actions_run_trigger (method run_workflow, the default branch as ref, operation workflow-doctor)',
  hinted`and pass the JSON of its PECOT_RESULT line to ${commandHint(DOCTOR_PATH)} as reads.settings`,
])

// 設定の読み取りは github-ops が行う。App の鍵が無くても、登録の有無は読み取れる
function readGuidance(settings: Readonly<DoctorSettings>, hasWorkingFile: boolean): HintedText {
  return joinHinted([
    settings.readError === undefined
      ? 'the files on the default branch, the secrets and the variables were not read; pecot-github-ops.yml reads them, also before the GitHub App is set up'
      : `the workflow-doctor operation of github-ops failed: ${settings.readError}`,
    hasWorkingFile
      ? `when the default branch does not have pecot-github-ops.yml, ${MERGE} first`
      : hinted`the working tree does not have pecot-github-ops.yml; when the default branch does not have it either, ${installHint('github-ops', false)}, then ${MERGE}`,
    READ_AGAIN,
  ])
}

// 読み取った結果に、登録の有無か権限が無い。その項目を読み取らない以前の版の github-ops で起きる
const UPDATE_READER: HintedText = joinHinted([
  'pecot-github-ops.yml on the default branch did not return every item to check',
  hinted`update it: ${installHint('github-ops', true)}, then ${MERGE}`,
  READ_AGAIN,
])

// インストールの権限を manifest の権限と比べる
function permissionsReport(permissions: Readonly<Record<string, string>>): Report {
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

function appCreateHint(repository: string): ReturnType<typeof commandHint> {
  return commandHint(APP_CREATE_PATH, { repos: [repository] })
}

function migrationGuidance(found: readonly PreviousSetting[], repository: string): HintedText {
  return joinHinted([
    'secrets and variables are set under previous names, which the bundled workflows no longer read:',
    ...found.map(({ previous, current }) => `  ${describeSetting(previous)} -> ${current.name}`),
    'move to the new names in this order:',
    hinted`  1. create the GitHub App and set ${APP_SETTINGS_TEXT}: call ${appCreateHint(repository)}`,
    '     when the organization already has them, add this repository to their repository access instead',
    hinted`  2. update the workflow files: ${installHint('github-ops', true)}, then ${installHint('board-sync', true)}, and merge them into the default branch`,
    '  3. after checking that no other repository uses the previous names, delete the secrets and variables under them',
  ])
}

function registrationGuidance(repository: string): HintedText {
  return joinHinted([
    `${APP_SETTINGS_TEXT} are not set for this repository`,
    'when the organization already has them, add this repository to their repository access in the settings of the organization (Secrets and variables > Actions)',
    hinted`when the organization does not have them, call ${appCreateHint(repository)}`,
  ])
}

const APP_VALUE_STEPS: Readonly<Record<SettingName['kind'], string>> = {
  variable: 'copy the Client ID',
  secret: 'generate a private key',
}

// 片方が登録済みなら、App は作成済み。app_create は登録済みの Client ID を上書きしない
function completeAppGuidance(missing: readonly SettingName[]): string {
  return missing.map(setting => [
    `${describeSetting(setting)} is not set for this repository, but the other setting of the GitHub App is`,
    'when the organization already has it, add this repository to its repository access in the settings of the organization (Secrets and variables > Actions)',
    `when the organization does not have it, open the settings page of the GitHub App, ${APP_VALUE_STEPS[setting.kind]}, and register it as ${describeSetting(setting)}`,
  ].join('\n')).join('\n')
}

function unusedPreviousText(previous: readonly PreviousSetting[]): string {
  const names = previous.map(setting => describeSetting(setting.previous)).join(' and ')
  return `${names} are set under previous names; the bundled workflows do not read them\nafter checking that no other repository uses them, delete them`
}

function missingAppGuidance(settings: Readonly<DoctorSettings>, previous: readonly PreviousSetting[], repository: string): readonly Guidance[] {
  const isPartial = APP_SETTINGS.some(setting => isSettingPresent(settings.names, setting) === true)
  if (!isPartial) return [previous.length > 0 ? migrationGuidance(previous, repository) : registrationGuidance(repository)]
  return [completeAppGuidance(APP_SETTINGS.filter(setting => isSettingPresent(settings.names, setting) === false)), ...previous.length > 0 ? [unusedPreviousText(previous)] : []]
}

const SKIPPED_PERMISSIONS: readonly Item[] = [{ name: APP_PERMISSIONS_ITEM, state: 'skipped' }]

// App を使うワークフローの、インストールの権限・前の名前・登録の手順。App を使わないか、PAT だけを使うなら何も足さない
function appReport(template: Readonly<WorkflowTemplate>, settings: Readonly<DoctorSettings>, repository: string): AppReport {
  const appNames = new Set(APP_SETTINGS.map(setting => setting.name))
  const used = activeRequirements(template.requirements, settings.names).flatMap(requirement => requirement.options.flat())
  if (used.every(setting => !appNames.has(setting.name))) return NO_APP_REPORT
  const isRegistered = areSettingsPresent(settings.names, APP_SETTINGS)
  if (isRegistered === undefined) return { items: SKIPPED_PERMISSIONS, guidance: [], warnings: [] }
  const previous = PREVIOUS_APP_SETTINGS.filter(setting => isSettingPresent(settings.names, setting.previous) === true)
  if (!isRegistered) return { items: SKIPPED_PERMISSIONS, guidance: missingAppGuidance(settings, previous, repository), warnings: [] }
  const warnings = previous.length === 0 ? [] : [unusedPreviousText(previous)]
  if (settings.permissions !== undefined) return { ...permissionsReport(settings.permissions), warnings }
  const guidance = settings.permissionsError === undefined ? [] : [`could not read the GitHub App installation permissions: ${settings.permissionsError}\ncheck that the GitHub App is installed on this repository, and that the Client ID and the private key belong to the same App`]
  return { items: SKIPPED_PERMISSIONS, guidance, warnings }
}

const CLAUDE_TOKEN = 'CLAUDE_CODE_OAUTH_TOKEN'
const BOARD_SYNC_TOKEN = 'PECOT_BOARD_SYNC_TOKEN'

const CLAUDE_GUIDANCE = [
  'the authentication of Claude is not set for this repository',
  `with a Claude subscription, run claude setup-token, and register the token as secret ${CLAUDE_TOKEN} (${SETTINGS_PLACE})`,
  'with Workload Identity Federation of the Claude Platform, register the variables PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID, PECOT_AGENT_ANTHROPIC_ORGANIZATION_ID, PECOT_AGENT_ANTHROPIC_SERVICE_ACCOUNT_ID and PECOT_AGENT_ANTHROPIC_WORKSPACE_ID',
].join('\n')

const PAT_ONLY_GUIDANCE = [
  `variable PECOT_BOARD_SYNC_USE_PAT is set, so the board sync uses a personal access token, but secret ${BOARD_SYNC_TOKEN} is not set`,
  `register a personal access token that can write to the board as secret ${BOARD_SYNC_TOKEN} (${SETTINGS_PLACE}), and set variable PECOT_BOARD_SYNC_USE_PAT to true`,
  'to use the GitHub App instead, delete variable PECOT_BOARD_SYNC_USE_PAT',
].join('\n')

const PAT_OPTION_GUIDANCE = [
  'when the owner of the board is a personal account or differs from the owner of this repository, use a personal access token instead of the GitHub App:',
  `set variable PECOT_BOARD_SYNC_USE_PAT to true, and register a personal access token that can write to the board as secret ${BOARD_SYNC_TOKEN} (${SETTINGS_PLACE})`,
].join('\n')

// 登録の不足の手順のうち、App の鍵の外の分。App の鍵の分は appReport が返す
function settingsGuidance(template: Readonly<WorkflowTemplate>, settings: Readonly<DoctorSettings>): readonly string[] {
  const missing = activeRequirements(template.requirements, settings.names).filter(requirement => evaluateRequirements([requirement], settings.names)[0]?.state === 'missing')
  return missing.flatMap((requirement): string | readonly string[] => {
    const names = new Set(requirement.options.flat().map(setting => setting.name))
    if (names.has(CLAUDE_TOKEN)) return CLAUDE_GUIDANCE
    if (!names.has(BOARD_SYNC_TOKEN)) return []
    return requirement.options.length === 1 ? PAT_ONLY_GUIDANCE : PAT_OPTION_GUIDANCE
  })
}

// 確認できない項目の確認の方法
function confirmGuidance(root: string, settings: Readonly<DoctorSettings>, items: readonly Readonly<Item>[], hasAppGuidance: boolean): readonly Guidance[] {
  if (!settings.isRead) {
    const githubOps = findWorkflowTemplate('github-ops')
    return [readGuidance(settings, githubOps !== undefined && readInstalledWorkflow(root, githubOps) !== undefined)]
  }
  const hasSkipped = items.some(item => item.state === 'skipped')
  if (!hasSkipped) return []
  // App の鍵の不足かインストールの誤りを直すと、権限を読み取れる
  return [hasAppGuidance ? READ_AGAIN : UPDATE_READER]
}

function summaryOf(template: Readonly<WorkflowTemplate>, items: readonly Readonly<Item>[]): string {
  const failing = items.filter(item => item.state === 'missing' || item.state === 'outdated').length
  const skipped = items.filter(item => item.state === 'skipped').length
  return [
    ...failing > 0 ? [`${String(failing)} item(s) of workflow ${template.name} are missing or outdated`] : [],
    ...skipped > 0 ? [`${String(skipped)} item(s) of workflow ${template.name} could not be checked`] : [],
  ].join('\n')
}

const DOCTOR_READS = z.object({
  settings: z.unknown().optional().describe('Result of the workflow-doctor operation of github-ops: the JSON of its PECOT_RESULT line, or its result. Start it with the default branch as ref, because it reads the workflow files of that ref. Omit it, or pass a failed one, when github-ops cannot run yet; the items are then skipped, and detail says how to read them'),
})

export const order = 170

export const tool = defineTool({
  name: 'workflow_doctor',
  title: 'Check workflow setup',
  openWorld: false,
  description: 'Check that the default branch has the workflow file and the repository has the settings the workflow needs, and say how to fix what is missing: the secrets and variables, the permissions of the installation of the GitHub App, and secrets and variables left under previous names. Use it after installing a workflow, or when a workflow does not run. The state comes from the workflow-doctor operation of github-ops in reads.settings; without it the items are skipped and the setup is not ready',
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

    const settings = doctorSettingsOf(input.reads?.settings) ?? stopWith(out, 'reads.settings is not the result of the workflow-doctor operation of github-ops\npass the JSON of its PECOT_RESULT line, or its result', 'invalid-input')
    const file = fileReport(template, settings, readInstalledWorkflow(root, template))
    const app = appReport(template, settings, `${owner}/${repository}`)
    const requirements = evaluateRequirements(template.requirements, settings.names)
    const items = [...file.items, ...requirements, ...app.items]

    out.data(items.map(item => `${item.state}: ${item.name}`).join('\n'))
    for (const warning of app.warnings) out.warning(warning)
    const isReady = items.every(item => item.state === 'ok')
    out.result({ repository: `${owner}/${repository}`, items, ready: isReady })
    if (isReady) return Promise.resolve(0)
    const guidance = [...file.guidance, ...app.guidance, ...settingsGuidance(template, settings), ...confirmGuidance(root, settings, items, app.guidance.length > 0)]
    const hasFailure = items.some(item => item.state === 'missing' || item.state === 'outdated')
    return stopWith(out, joinHinted([summaryOf(template, items), ...guidance]), hasFailure ? 'repo-setting-missing' : 'not-ready')
  },
})
