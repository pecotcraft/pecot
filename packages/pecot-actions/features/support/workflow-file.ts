/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- parser の token は readonly にできない */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { convertWorkflowTemplate, NoOperationTraceWriter, parseWorkflow } from '@actions/workflow-parser'
import { isJob } from '@actions/workflow-parser/model/type-guards'
import { BasicExpressionToken, MappingToken, SequenceToken } from '@actions/workflow-parser/templates/tokens/index'
import type { TemplateToken } from '@actions/workflow-parser/templates/tokens/index'
import { isLiteral } from '@actions/workflow-parser/templates/tokens/type-guards'
import { parse } from 'yaml'

export const WORKFLOWS = path.resolve(import.meta.dirname, '../../../../packages/pecot-actions/workflows')

const TEMPLATES = new Map([
  ['ボードの同期', 'pecot-board-sync'],
  ['GitHub の操作', 'pecot-github-ops'],
  ['引き継ぎ', 'pecot-handoff'],
  ['自動レビュー', 'pecot-review'],
])

/**
step の文に書くワークフローの役割から、配布するファイルの名前を返す。拡張子は含まない
*/
export function templateOf(name: string): string {
  const found = TEMPLATES.get(name)
  if (found === undefined) throw new Error(`ファイルの決まっていないワークフローです: ${name}`)
  return found
}

/**
ワークフローに書かれた値。expression は `${{ }}` の中の式で、文字列の途中にある式は format の式にまとめられている
*/
export type WorkflowValue = { readonly expression: string } | { readonly text: string }

export interface WorkflowStep {
  readonly id: string
  readonly name: string
  readonly condition: string
  readonly continuesOnError: boolean
  readonly env: ReadonlyMap<string, WorkflowValue>
  readonly with: ReadonlyMap<string, WorkflowValue>
  readonly run: string | undefined
  readonly uses: string | undefined
}

/**
同じ group の job を 1 件ずつ実行する設定
*/
export interface JobConcurrency {
  readonly group: WorkflowValue
  readonly cancelsInProgress: boolean
  readonly queue: 'single' | 'max'
}

export interface WorkflowJob {
  readonly id: string
  readonly needs: readonly string[]
  readonly condition: string
  readonly timeoutMinutes: WorkflowValue | undefined
  readonly env: ReadonlyMap<string, WorkflowValue>
  readonly concurrency: JobConcurrency | undefined
  readonly steps: readonly WorkflowStep[]
}

export interface WorkflowFile {
  readonly name: string
  /**
  契機のイベントの名前と、その types。types の無いイベントは undefined
  */
  readonly triggers: ReadonlyMap<string, readonly string[] | undefined>
  /**
  workflow_dispatch の inputs の既定値
  */
  readonly inputDefaults: ReadonlyMap<string, string>
  readonly jobs: readonly WorkflowJob[]
}

// runner のテストダブルが動作に反映しない設定が書かれたら、無視せずに例外を投げる
const SUPPORTED: Readonly<Record<'workflow' | 'trigger' | 'job' | 'concurrency' | 'step', readonly string[]>> = {
  workflow: ['name', 'run-name', 'on', 'permissions', 'jobs'],
  trigger: ['types', 'inputs'],
  job: ['needs', 'if', 'runs-on', 'timeout-minutes', 'concurrency', 'permissions', 'env', 'steps'],
  concurrency: ['group', 'cancel-in-progress', 'queue'],
  step: ['id', 'name', 'if', 'continue-on-error', 'env', 'with', 'run', 'uses'],
}

function entriesOf(token: TemplateToken | undefined): Map<string, TemplateToken> {
  return token instanceof MappingToken ? new Map([...token].map(({ key, value }) => [key.toString(), value])) : new Map<string, TemplateToken>()
}

function itemsOf(token: TemplateToken | undefined): TemplateToken[] {
  return token instanceof SequenceToken ? [...token] : []
}

function fieldsOf(kind: keyof typeof SUPPORTED, token: TemplateToken | undefined, where: string): Map<string, TemplateToken> {
  const fields = entriesOf(token)
  // eslint-disable-next-line security/detect-object-injection -- kind は SUPPORTED のキーだけ
  const supported = SUPPORTED[kind]
  const unknown = [...fields].filter(([key]) => !supported.includes(key)).map(([key]) => key)
  if (unknown.length > 0) throw new Error(`runner のテストダブルが対応していない設定が、${where} にあります: ${unknown.join(', ')}`)
  return fields
}

// token の toString は値を文字列にするが、型の定義に無い
function textOf(token: TemplateToken): string {
  if (!isLiteral(token)) throw new Error('文字列にできない値です')
  return token.toString()
}

function textIn(fields: ReadonlyMap<string, TemplateToken>, key: string): string | undefined {
  const token = fields.get(key)
  return token === undefined ? undefined : textOf(token)
}

function valueOf(token: TemplateToken): WorkflowValue {
  return token instanceof BasicExpressionToken ? { expression: token.expression } : { text: textOf(token) }
}

function valuesOf(token: TemplateToken | undefined): Map<string, WorkflowValue> {
  return new Map([...entriesOf(token)].map(([key, value]) => [key, valueOf(value)]))
}

function concurrencyOf(token: TemplateToken | undefined, where: string): JobConcurrency | undefined {
  if (!(token instanceof MappingToken)) return undefined
  const fields = fieldsOf('concurrency', token, where)
  const group = fields.get('group')
  if (group === undefined) throw new Error(`${where} に group がありません`)
  return { group: valueOf(group), cancelsInProgress: textIn(fields, 'cancel-in-progress') === 'true', queue: textIn(fields, 'queue') === 'max' ? 'max' : 'single' }
}

function triggersOf(token: TemplateToken | undefined): Map<string, readonly string[] | undefined> {
  return new Map([...entriesOf(token)].map(([event, settings]) => {
    const types = fieldsOf('trigger', settings, `on.${event}`).get('types')
    return [event, types === undefined ? undefined : itemsOf(types).map(type => textOf(type))]
  }))
}

function inputDefaultsOf(token: TemplateToken | undefined): Map<string, string> {
  const inputs = entriesOf(entriesOf(entriesOf(token).get('workflow_dispatch')).get('inputs'))
  return new Map([...inputs].map(([name, settings]) => [name, textIn(entriesOf(settings), 'default') ?? '']))
}

/**
packages/pecot-actions/workflows/ のワークフローを、GitHub 公式の @actions/workflow-parser で読む
*/
export async function readWorkflowFile(name: string): Promise<WorkflowFile> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- workflows/ の下のファイルだけを読む
  return await parseWorkflowFile(name, readFileSync(path.join(WORKFLOWS, name), 'utf8'))
}

/**
ワークフローの YAML を、GitHub 公式の @actions/workflow-parser で読む
*/
export async function parseWorkflowFile(name: string, yaml: string): Promise<WorkflowFile> {
  const source: unknown = parse(yaml)
  // parser は `>-` の式を畳み込む前の原文で読み、いつも真にするので、YAML を JSON の文字列に直してから渡す
  const { context, value } = parseWorkflow({ name, content: JSON.stringify(source) }, new NoOperationTraceWriter())
  const problems = context.errors.getErrors()
  if (value === undefined || problems.length > 0) throw new Error(`${name} を読めません: ${problems.map(problem => problem.message).join(' / ')}`)
  const template = await convertWorkflowTemplate(context, value)
  const fields = fieldsOf('workflow', value, name)
  const jobTokens = entriesOf(fields.get('jobs'))
  // 変換した job と step には env・with の一部が無いので、式と id は変換した後の値から、env と with は token から読む
  const jobs = template.jobs.filter(job => isJob(job)).map((job) => {
    const jobFields = fieldsOf('job', jobTokens.get(job.id.value), `job ${job.id.value}`)
    const stepTokens = itemsOf(jobFields.get('steps'))
    const steps = job.steps.map((step, index) => {
      if (step.if === undefined) throw new Error(`${name} の step の if の式を読めません`)
      const stepFields = fieldsOf('step', stepTokens.at(index), `job ${job.id.value} の step`)
      return {
        id: step.id,
        name: textIn(stepFields, 'name') ?? step.id,
        condition: step.if.expression,
        continuesOnError: textIn(stepFields, 'continue-on-error') === 'true',
        env: valuesOf(stepFields.get('env')),
        with: valuesOf(stepFields.get('with')),
        run: textIn(stepFields, 'run'),
        uses: textIn(stepFields, 'uses'),
      }
    })
    const timeout = jobFields.get('timeout-minutes')
    return {
      id: job.id.value,
      needs: (job.needs ?? []).map(need => need.value),
      condition: job.if.expression,
      timeoutMinutes: timeout === undefined ? undefined : valueOf(timeout),
      env: valuesOf(jobFields.get('env')),
      concurrency: concurrencyOf(jobFields.get('concurrency'), `job ${job.id.value} の concurrency`),
      steps,
    }
  })
  return { name, triggers: triggersOf(fields.get('on')), inputDefaults: inputDefaultsOf(fields.get('on')), jobs }
}
