// workflow install・workflow doctor。導入先のリポに雛形を置き、版と要る設定を確かめる。GitHub は読まず、読んだ結果を reads に受ける。
import { z } from 'zod'

import { AUTO_PROJECT_WORKFLOWS, evaluateRequirements, findWorkflowTemplate, hasGlobCharacter, isOutdated, npxWorkflowMcpLines, pecotActionReferences, pinPecotActions, readTemplateVersion, userLines, hasPecotActionStep, WORKFLOW_TEMPLATES } from '@pecot/workflow-core/domain/workflow-template.js'
import type { WorkflowTemplate } from '@pecot/workflow-core/domain/workflow-template.js'
import { ciWorkflowNames } from '@pecot/workflow-core/domain/ci-workflow-names.js'
import { ConfigError, getOptionId } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { findConfigInRepository } from '@pecot/workflow-core/infra/config-store.js'
import type { ConfigLookup } from '@pecot/workflow-core/infra/config-store.js'
import { gitToplevel, primaryRemoteRepository } from '@pecot/workflow-core/infra/git.js'
import { readBundledWorkflow, readInstalledWorkflow, writeWorkflow } from '../infra/workflow-file.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, inputHint, inputNameHint, placeholder } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { directorySchema } from '@pecot/workflow-core/commands-shared/directory-option.js'
import { parseOfficial } from './official-reads.js'
import { autoSetupOf, COMMIT, LABEL, LABEL_READ, settingNamesOf, WORKFLOW_LIST } from './official-reads-workflow.js'
import type { AutoSetupRead } from './official-reads-workflow.js'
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

// pecot の action を置くリポ。雛形の uses の `pecotcraft/pecot/actions/<処理>` と同じ
const ACTIONS_OWNER = 'pecotcraft'
const ACTIONS_REPOSITORY = 'pecot'

/**
雛形がタグで指す pecot の action を、reads.commit（get_commit でタグを読んだ結果）の SHA に直す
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
  name: z.string().describe('What was checked: the workflow file, the template version, a secret or variable, the Claude GitHub App (only for a template that uses it), or for auto the trigger label, the project config, the board workflows and the CI workflows'),
  state: z.enum(['ok', 'missing', 'outdated', 'disabled', 'skipped']).describe('ok, missing, outdated, disabled (turned off on GitHub), or skipped (not readable; not counted as missing)'),
})

const DOCTOR_OUTPUT = z.strictObject({
  repository: z.string().describe('Repository of the git remote (owner/repo)'),
  items: z.array(DOCTOR_ITEM).describe('Checked items in the order of the output lines'),
  ready: z.boolean().describe('Whether nothing is missing, outdated or disabled'),
})

type DoctorItem = z.input<typeof DOCTOR_ITEM>

// Claude の App が入っているかは、リポのトークンでは読めない。App を使う雛形だけ入れる
const CLAUDE_APP_ITEM: z.input<typeof DOCTOR_ITEM> = { name: 'Claude GitHub App', state: 'skipped' }

function stateOf(isOk: boolean): 'ok' | 'outdated' {
  return isOk ? 'ok' : 'outdated'
}

/**
置いたファイルの版の項目と、npx の `@pecot/workflow-mcp` から pecot の action に移ったかの項目。
後者は、同梱の雛形が action を使うか、置いたファイルが npx で呼ぶときだけ出す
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

const DOCTOR_READS = z.object({
  settings: z.unknown().optional().describe('Result of the workflow-doctor operation of github-ops: the JSON of its PECOT_RESULT line, or its result. For auto, start it with params {"project": <board number>}. Omit it, or pass a failed one, when github-ops cannot run yet; the secrets and variables are then skipped'),
  label: LABEL_READ.optional().describe('auto only: get_label for the trigger label (trigger_label of reads.settings); without it the label is skipped'),
  workflows: z.unknown().optional().describe('auto only: result of actions_list with method list_workflows; without it the CI workflow names are skipped'),
})

const DOCTOR_PATH = ['workflow', 'doctor']
const GITHUB_OPS_AUTO_VERSION = 5
// list_workflows の state。active のほか（disabled_manually・disabled_inactivity・disabled_fork・deleted）では CI が動かない
const ACTIVE_WORKFLOW_STATE = 'active'
// App にインストールで与えた権限は、リポのトークンでは読めない
const APP_PERMISSIONS_ITEM: DoctorItem = { name: 'GitHub App permissions', state: 'skipped' }

function labelItem(out: Readonly<Output>, name: string | undefined, read: Readonly<z.output<typeof LABEL_READ>> | undefined): DoctorItem {
  if (name === undefined) return { name: 'trigger label', state: 'skipped' }
  const item = `label ${name}`
  if (read?.error !== undefined) return { name: item, state: read.error.toLowerCase().startsWith(`label '${name.toLowerCase()}' not found in `) ? 'missing' : 'skipped' }
  if (read?.result === undefined) return { name: item, state: 'skipped' }
  const label = parseOfficial(out, 'get_label', LABEL, read.result, 'reads.label.result')
  if (label.name.toLowerCase() === name.toLowerCase()) return { name: item, state: 'ok' }
  out.warning(`reads.label is the label ${label.name}, not the trigger label ${name}`)
  return { name: item, state: 'skipped' }
}

// 自動処理と同じ順（project の入力、github-ops の auto_project、リポを含む設定）で選ぶ。選べなければ理由を warnings に出す
function selectAutoConfig(out: Readonly<Output>, root: string, target: Readonly<RepositoryReference>, project: string | undefined): ProjectConfig | undefined {
  let lookup: ConfigLookup
  try {
    lookup = findConfigInRepository(root, target, project)
  }
  catch (error: unknown) {
    if (!(error instanceof ConfigError)) throw error
    out.warning(error.message)
    return undefined
  }
  const repository = `${target.owner}/${target.repository}`
  switch (lookup.kind) {
    case 'found': {
      return lookup.found.config
    }
    case 'none': {
      out.warning(`${repository} is in no project config under .pecot/config/projects`)
      return undefined
    }
    case 'ambiguous': {
      out.warning(hinted`${repository} is in ${String(lookup.candidates.length)} project configs: ${lookup.candidates.map(found => found.name).join(', ')}\nchoose one with ${inputHint(DOCTOR_PATH, 'project', placeholder('NAME'))}, the same as the variable PECOT_AUTO_PROJECT`)
      return undefined
    }
    case 'unknown-project': {
      out.warning(`project config not found under .pecot/config/projects: ${lookup.project}`)
      return undefined
    }
    case 'not-in-project': {
      out.warning(`${repository} is not in project config ${lookup.found.name}`)
      return undefined
    }
  }
}

function configItems(config: ProjectConfig | undefined): readonly DoctorItem[] {
  const hasStatus = config?.project.fields.status !== undefined
  let waiting: DoctorItem['state'] = 'skipped'
  if (config !== undefined && hasStatus) waiting = getOptionId(config, 'status', 'needs_attention') === undefined ? 'missing' : 'ok'
  return [
    { name: 'project config fields.status', state: hasStatus ? 'ok' : 'missing' },
    { name: 'Status option Needs Attention', state: waiting },
  ]
}

// project_workflows が無い原因ごとの案内。古い github-ops・読めなかった理由・params の project の渡し忘れの順に見る
function projectWorkflowsMissing(setup: Readonly<AutoSetupRead>, number: number | undefined): string | HintedText {
  if (setup.rejected === true) {
    return hinted`github-ops rejected the params with invalid-input; a workflow file older than version ${String(GITHUB_OPS_AUTO_VERSION)} does not take params.project\nupdate it with: ${commandHint(INSTALL_PATH, { name: 'github-ops', force: true })}`
  }
  if (setup.read && ((setup.githubOpsVersion !== undefined && setup.githubOpsVersion < GITHUB_OPS_AUTO_VERSION) || setup.triggerLabel === undefined)) {
    return hinted`the result of github-ops has no trigger_label or project_workflows; its workflow file is older than version ${String(GITHUB_OPS_AUTO_VERSION)}\nupdate it with: ${commandHint(INSTALL_PATH, { name: 'github-ops', force: true })}`
  }
  if (setup.projectWorkflowsError !== undefined) return `cannot read the workflows of the board: ${setup.projectWorkflowsError}\nthe GitHub App needs Organization projects: Read and write`
  return `start the workflow-doctor operation of github-ops with params {"project": ${number === undefined ? '<board number>' : String(number)}} and pass its result as reads.settings`
}

function projectWorkflowItems(out: Readonly<Output>, setup: Readonly<AutoSetupRead>, config: ProjectConfig | undefined): readonly DoctorItem[] {
  const skipped = AUTO_PROJECT_WORKFLOWS.map((name): DoctorItem => ({ name: `project workflow ${name}`, state: 'skipped' }))
  const workflows = setup.projectWorkflows
  if (workflows === undefined) {
    out.warning(projectWorkflowsMissing(setup, config?.project.number))
    return skipped
  }
  if (config === undefined) return skipped
  if (workflows.project !== config.project.number) {
    out.warning(`project_workflows of reads.settings is for board ${String(workflows.project)}, but the project config is for board ${String(config.project.number)}`)
    return skipped
  }
  return AUTO_PROJECT_WORKFLOWS.map((name): DoctorItem => {
    const found = workflows.workflows.find(workflow => workflow.name === name)
    let state: DoctorItem['state'] = 'missing'
    if (found !== undefined) state = found.enabled ? 'ok' : 'disabled'
    return { name: `project workflow ${name}`, state }
  })
}

// 置いた pecot-auto.yml の workflow_run の名前を、GitHub に登録されたワークフローの名前と比べる
function ciWorkflowItems(out: Readonly<Output>, installed: string | undefined, read: unknown): readonly DoctorItem[] {
  const names = installed === undefined ? undefined : ciWorkflowNames(installed)
  if (names === undefined) return [{ name: 'CI workflow names', state: 'skipped' }]
  const list = read === undefined ? undefined : parseOfficial(out, 'list_workflows', WORKFLOW_LIST, read, 'reads.workflows')
  const isComplete = list !== undefined && (list.total_count === undefined || list.total_count <= list.workflows.length)
  return names.flatMap((name): DoctorItem[] => {
    const item = `workflow named ${name}`
    if (list === undefined || hasGlobCharacter(name)) return [{ name: item, state: 'skipped' }]
    const found = list.workflows.find(workflow => workflow.name === name)
    if (found === undefined) return [{ name: item, state: isComplete ? 'missing' : 'skipped' }]
    const isActive = found.state === undefined || found.state === ACTIVE_WORKFLOW_STATE
    return isActive ? [{ name: item, state: 'ok' }] : [{ name: item, state: 'ok' }, { name: `workflow ${name}`, state: 'disabled' }]
  })
}

interface AutoCheckTarget {
  readonly root: string
  readonly repository: RepositoryReference
  readonly installed: string | undefined
  readonly project: string | undefined
  readonly settings: unknown
  readonly label: Readonly<z.output<typeof LABEL_READ>> | undefined
  readonly workflows: unknown
}

/**
自動処理が動くのに要る、雛形と鍵のほかの設定の項目。読めないものは skipped にする
*/
function autoItems(out: Readonly<Output>, target: Readonly<AutoCheckTarget>): readonly DoctorItem[] {
  const setup = autoSetupOf(target.settings, findWorkflowTemplate('github-ops')?.destination ?? '')
  const config = selectAutoConfig(out, target.root, target.repository, target.project ?? setup.autoProject)
  return [
    labelItem(out, setup.triggerLabel, target.label),
    ...configItems(config),
    ...projectWorkflowItems(out, setup, config),
    ...ciWorkflowItems(out, target.installed, target.workflows),
    APP_PERMISSIONS_ITEM,
  ]
}

const workflowDoctorCommand = defineTool({
  name: 'workflow_doctor',
  title: 'Check workflow setup',
  description: 'Check that the repository has the workflow file and the settings it needs. The secrets and variables come from the workflow-doctor operation of github-ops in reads.settings; without it they are skipped. For auto, it also checks the trigger label, the project config, the board workflows and the CI workflow names',
  hasOwnDirectory: true,
  input: z.strictObject({
    name: NAME_INPUT,
    project: z.string().optional().describe('auto only: name of a project config under .pecot/config/projects of the repository (default: auto_project of reads.settings, then the config that has the repository)'),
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

    const names = settingNamesOf(input.reads?.settings) ?? stopWith(out, 'reads.settings is not the result of the workflow-doctor operation of github-ops\npass the JSON of its PECOT_RESULT line, or its result', 'invalid-input')
    const checked = template.checks.includes('auto') ? autoItems(out, { root, repository: { owner, repository }, installed, project: input.project, settings: input.reads?.settings, label: input.reads?.label, workflows: input.reads?.workflows }) : []
    const items = [...fileItems, ...evaluateRequirements(template.requirements, names), ...template.claudeApp ? [CLAUDE_APP_ITEM] : [], ...checked]

    out.data(items.map(item => `${item.state}: ${item.name}`).join('\n'))
    const failing = items.filter(item => item.state === 'missing' || item.state === 'outdated' || item.state === 'disabled')
    out.result({ repository: `${owner}/${repository}`, items, ready: failing.length === 0 })
    return failing.length > 0 ? stopWith(out, `${String(failing.length)} item(s) of workflow ${template.name} are missing, outdated or disabled`, 'repo-setting-missing') : Promise.resolve(0)
  },
})

export const WORKFLOW_TOOLS: readonly ToolDefinition[] = [workflowInstallCommand, workflowDoctorCommand]
