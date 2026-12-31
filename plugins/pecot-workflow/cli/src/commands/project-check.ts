// project_check。ボードに、または github-ops の project-fields の変更の後のボードに、不足する欄と選択肢と、変更で失われるカードの値を確認する。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型。BoardField は changes を当てる間に書き換える */
import { z } from 'zod'

import { WORKFLOW_FIELD_NAME } from '@pecot/workflow-core/domain/config.js'
import { choosePlacement } from '@pecot/workflow-core/domain/field-options.js'
import { mergeLaneOptions } from '@pecot/workflow-core/domain/lane-options.js'
import { isLegacyWorkflowFieldName } from '@pecot/workflow-core/domain/migration.js'
import { FIELD_CHANGE } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'
import type { FieldChange } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { LANE_FIELD_NAME } from '@pecot/workflow-core/domain/lanes.js'
import { STATUS_FIELD_NAME, STATUS_FIELD_SPECS, UNUSED_FIELD_NAMES, WORKFLOW_FIELD_SPECS } from '@pecot/workflow-core/commands-shared/workflow-fields.js'
import type { OptionSpec } from '@pecot/workflow-core/commands-shared/workflow-fields.js'
import { CHECK_RESULT_SHAPE } from './check-result.js'
import type { CheckProblem } from './check-result.js'
import { unreadProblem } from './check-reads.js'
import { parseOfficial, PROJECTS_LIST_FIELDS, projectFieldsOf } from './official-reads.js'
import { PROJECT_FIELDS_PAGE } from './official-reads-project.js'

const SINGLE_SELECT = 'SINGLE_SELECT'

// 欄の削除と選択肢の削除は、GitHub が元に戻せない
const APPROVAL = 'do it only after the user approves'

const PROJECT_CHECK_INPUT = z.object({
  owner: z.string().min(1).describe('Owner of the board (a user or an organization)'),
  project: z.number().int().min(1).describe('Number of the board (the project param of project-fields)'),
  changes: z.array(FIELD_CHANGE).optional().describe('The changes param of project-fields, applied in order to the fields read; omit it to check the board as it is'),
  lanes: z.array(z.string().min(1)).min(1).optional().describe('Values the pecot-lane field must have (the areas of work, in English); omit it when the board has no lanes'),
  reads: z.object({
    fields: z.unknown().optional().describe('Result of projects_list with method list_project_fields for the board, with all its fields'),
  }).optional().describe('Results of the official GitHub MCP reads the check needs'),
})

type ProjectCheckInput = z.output<typeof PROJECT_CHECK_INPUT>

const PROJECT_CHECK_OUTPUT = z.strictObject({
  ...CHECK_RESULT_SHAPE,
  deletable: z.array(z.string()).optional().describe('Fields on the board after the changes that pecot does not use (pecot-priority, pecot-size, and the old pecot-workflow-<suffix> field next to pecot-status). Deleting one deletes its values on every card, so delete them only after the user approves. Omitted until all the fields are read'),
})

interface BoardField {
  name: string
  readonly dataType: string
  options: readonly string[]
}

const ACTION_LABEL = 'changes'

function changeProblem(index: number, code: string, message: string): CheckProblem {
  return { field: `${ACTION_LABEL}[${String(index)}]`, code, message }
}

// changes を読んだ欄に順に当てる。github-ops が断る変更と、カードの値を消す変更を problem にする
function applyChanges(fields: BoardField[], changes: readonly FieldChange[]): readonly CheckProblem[] {
  const problems: CheckProblem[] = []
  for (const [index, change] of changes.entries()) {
    const found = fields.find(field => field.name === change.name)
    if (change.action === 'create') {
      if (found === undefined) fields.push({ name: change.name, dataType: SINGLE_SELECT, options: change.options.map(option => option.name) })
      else problems.push(changeProblem(index, 'already-exists', `field ${change.name} already exists on the board; use set-options to change its options`))
      continue
    }
    if (found === undefined) {
      problems.push(changeProblem(index, 'not-found', `field ${change.name} is not on the board (after the earlier changes)`))
      continue
    }
    const problem = applyToField(fields, found, change, index)
    if (problem !== undefined) problems.push(problem)
  }
  return problems
}

function applyToField(fields: BoardField[], found: BoardField, change: Exclude<FieldChange, { action: 'create' }>, index: number): CheckProblem | undefined {
  switch (change.action) {
    case 'rename': {
      if (fields.some(field => field.name === change.to)) return changeProblem(index, 'already-exists', `field ${change.to} already exists on the board`)
      found.name = change.to
      return undefined
    }
    case 'delete': {
      fields.splice(fields.indexOf(found), 1)
      return changeProblem(index, 'field-removed', `delete removes ${change.name} and its values on every card; ${APPROVAL}`)
    }
    case 'set-options': {
      if (found.dataType !== SINGLE_SELECT) return changeProblem(index, 'field-type', `field ${change.name} is not a single select field (${found.dataType})`)
      const before = found.options
      const given = new Set(change.options.map(option => option.name))
      const dropped = before.filter(option => !given.has(option))
      found.options = change.options.map(option => option.name)
      return dropped.length === 0 ? undefined : { ...changeProblem(index, 'option-removed', `set-options replaces the options of ${change.name}, so it removes ${dropped.join(', ')} and their values on every card; list the existing options too, in their order. To remove them, ${APPROVAL}`), candidates: [...before] }
    }
  }
}

function specText(spec: Readonly<OptionSpec>): string {
  return `${spec.option.name} (color ${spec.option.color}, description "${spec.option.description}")`
}

function placementText(spec: Readonly<OptionSpec>, existing: readonly string[]): string {
  const placement = choosePlacement(existing.map(name => ({ name })), spec.placement ?? [{ end: true }])
  if ('after' in placement) return ` after ${placement.after}`
  return 'before' in placement ? ` before ${placement.before}` : ' at the end'
}

function hasOption(options: readonly string[], name: string): boolean {
  return options.some(option => option.toLowerCase() === name.toLowerCase())
}

function fieldTypeProblem(field: Readonly<BoardField>): CheckProblem {
  return { field: field.name, code: 'field-type', message: `${field.name} must be a single select field (it is ${field.dataType}); delete it, then create it again as a single select field. Deleting it removes its values on every card; ${APPROVAL}` }
}

function missingFieldProblem(name: string, specs: readonly OptionSpec[]): CheckProblem {
  return { field: name, code: 'missing-field', message: `the board has no ${name} field; add a create change with these options in this order: ${specs.map(spec => specText(spec)).join(', ')}`, candidates: specs.map(spec => spec.option.name) }
}

function optionProblems(field: Readonly<BoardField>, specs: readonly OptionSpec[]): readonly CheckProblem[] {
  if (field.dataType !== SINGLE_SELECT) return [fieldTypeProblem(field)]
  const missing = specs.filter(spec => !hasOption(field.options, spec.option.name))
  if (missing.length === 0) return []
  // 先に追加する不足分も基準にする。基準が無いと、Todo と In Progress の順が決まらない
  const listed = missing.map((spec, index) => `${specText(spec)}${placementText(spec, [...field.options, ...missing.slice(0, index).map(earlier => earlier.option.name)])}`).join(', ')
  return [{ field: field.name, code: 'missing-option', message: `${field.name} lacks options: ${listed}; add a set-options change that lists the existing options in their order with these`, candidates: missing.map(spec => spec.option.name) }]
}

function workflowProblems(fields: readonly BoardField[]): readonly CheckProblem[] {
  const field = fields.find(item => item.name === WORKFLOW_FIELD_NAME)
  if (field !== undefined) return optionProblems(field, WORKFLOW_FIELD_SPECS)
  const missing = missingFieldProblem(WORKFLOW_FIELD_NAME, WORKFLOW_FIELD_SPECS)
  const legacy = fields.find(item => isLegacyWorkflowFieldName(item.name))
  return [legacy === undefined ? missing : { ...missing, message: `the board has no ${WORKFLOW_FIELD_NAME} field; add a rename change from ${legacy.name} to ${WORKFLOW_FIELD_NAME}, which keeps its options and the values on the cards` }]
}

function statusProblems(fields: readonly BoardField[]): readonly CheckProblem[] {
  const field = fields.find(item => item.name === STATUS_FIELD_NAME)
  return field === undefined ? [missingFieldProblem(STATUS_FIELD_NAME, STATUS_FIELD_SPECS)] : optionProblems(field, STATUS_FIELD_SPECS)
}

function laneProblems(fields: readonly BoardField[], lanes: readonly string[] | undefined): readonly CheckProblem[] {
  if (lanes === undefined) return []
  const field = fields.find(item => item.name === LANE_FIELD_NAME)
  const existing = (field?.options ?? []).map(name => ({ name, color: '', description: '' }))
  const { options, added } = mergeLaneOptions(existing, lanes)
  const colored = options.filter(option => added.includes(option.name)).map(option => `${option.name} (color ${option.color})`).join(', ')
  if (field === undefined) return [{ field: LANE_FIELD_NAME, code: 'missing-field', message: `the board has no ${LANE_FIELD_NAME} field; add a create change with the lanes as options: ${colored}`, candidates: [...added] }]
  if (field.dataType !== SINGLE_SELECT) return [fieldTypeProblem(field)]
  if (added.length === 0) return []
  return [{ field: LANE_FIELD_NAME, code: 'missing-option', message: `${LANE_FIELD_NAME} lacks the lanes ${colored} at the end; add a set-options change that lists the existing options in their order with them`, candidates: [...added] }]
}

function deletableOf(fields: readonly BoardField[]): readonly string[] {
  const unused = UNUSED_FIELD_NAMES.filter(name => fields.some(field => field.name === name))
  const hasCurrent = fields.some(field => field.name === WORKFLOW_FIELD_NAME)
  const legacy = hasCurrent ? fields.filter(field => isLegacyWorkflowFieldName(field.name)).map(field => field.name) : []
  return [...unused, ...legacy]
}

interface BoardCheck {
  readonly problems: readonly CheckProblem[]
  readonly deletable?: readonly string[]
}

// 欄をすべて読んでいなければ、ほかの判定をしない。未読の欄を不足と誤って案内しないため
function checkBoard(output: Readonly<Output>, input: Readonly<ProjectCheckInput>): BoardCheck {
  const read = input.reads?.fields
  if (read === undefined) {
    return { problems: [unreadProblem('reads.fields', `read the fields of the board with projects_list (method list_project_fields, owner ${input.owner}, project_number ${String(input.project)}) and pass its result as reads.fields`)] }
  }
  const parsed = parseOfficial(output, 'projects_list', PROJECTS_LIST_FIELDS, read, 'reads.fields')
  if (parseOfficial(output, 'projects_list', PROJECT_FIELDS_PAGE, read, 'reads.fields').fields.pageInfo?.hasNextPage === true) {
    return { problems: [unreadProblem('reads.fields', 'list_project_fields has a next page; read it with per_page 50, or with after, and pass all the fields')] }
  }
  const fields: BoardField[] = projectFieldsOf(parsed).map(field => ({ name: field.name, dataType: field.dataType, options: field.options.map(option => option.name) }))
  const changeProblems = applyChanges(fields, input.changes ?? [])
  return {
    problems: [...changeProblems, ...workflowProblems(fields), ...statusProblems(fields), ...laneProblems(fields, input.lanes)],
    deletable: deletableOf(fields),
  }
}

export const order = 20

export const tool = defineTool({
  name: 'project_check',
  title: 'Check project board',
  description: 'Check a board against the fields and options pecot uses (pecot-status, Status and the pecot-lane values), as it is or after the changes for the project-fields operation of github-ops. Returns what the board lacks, the changes that cannot be applied, and the changes that delete values on the cards, which need the approval of the user. Reads and writes nothing on GitHub; pass the results of the official reads in reads.',
  openWorld: false,
  input: PROJECT_CHECK_INPUT,
  output: PROJECT_CHECK_OUTPUT,
  run: (input, io) => {
    const output = createOutput<z.input<typeof PROJECT_CHECK_OUTPUT>>(false, io)
    const checked = checkBoard(output, input)
    const problems = [...checked.problems]
    output.result({ problems, ...checked.deletable !== undefined && { deletable: [...checked.deletable] } })
    const [first = 'ok', ...rest] = problems.map(problem => `${problem.field}: ${problem.message}`)
    const deletable = checked.deletable ?? []
    // content の text は 1 行目だけになるので、承認の案内は 1 行目に置く
    const note = deletable.length === 0 ? '' : `; deletable after the user approves (deleting a field removes its values on every card): ${deletable.join(', ')}`
    output.data([`${first}${note}`, ...rest].join('\n'))
    return Promise.resolve(0)
  },
})
