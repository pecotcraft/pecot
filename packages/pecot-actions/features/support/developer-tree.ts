/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリと、このリポの固定のファイルだけを読み書きする */
// 開発者向けのコマンド（packages/pecot-actions/bin/ と tools/ci/bin/）を、リポジトリと同じ配置の一時ディレクトリで実行する。
// コマンドは自分のファイルの場所からリポジトリのルートを決定するので、コマンドのファイルを一時ディレクトリへ写して起動する。
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { z } from 'zod'

const REPOSITORY = path.resolve(import.meta.dirname, '../../../..')
const PROJECT = 'packages/pecot-actions'
const SCHEMA_STUB = path.join(import.meta.dirname, 'schema-stub.mjs')

const PACKAGE = z.looseObject({ scripts: z.record(z.string(), z.string()) })
const TARGET = z.looseObject({ options: z.looseObject({ command: z.string().optional(), cwd: z.string().optional() }).optional() })
const TARGETS = z.looseObject({ targets: z.record(z.string(), TARGET) })

// action ごとの action.yml。dist は写さない
function actionFiles(): string[] {
  return readdirSync(repositoryFile(PROJECT), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(repositoryFile(`${PROJECT}/${entry.name}/action.yml`)))
    .map(entry => `${PROJECT}/${entry.name}/action.yml`)
}

// 一時ディレクトリへ写すファイルとディレクトリ。コマンドが読み書きするものだけにする
const COPIED = [
  'plugins/pecot-workflow/cli/workflows',
  `${PROJECT}/bin`,
  `${PROJECT}/interface`,
  `${PROJECT}/workflows`,
  ...actionFiles(),
  `${PROJECT}/package.json`,
  `${PROJECT}/tsconfig.json`,
]

// 一時ディレクトリからリンクするディレクトリ。コマンドが import するソースと依存
const LINKED = ['node_modules', `${PROJECT}/node_modules`, `${PROJECT}/src`, 'tools/docs-site', 'libs/workflow-core']

export interface CommandResult {
  readonly status: number | null
  readonly output: string
}

export function repositoryFile(relative: string): string {
  return path.join(REPOSITORY, relative)
}

/**
リポジトリと同じ配置の一時ディレクトリを作成し、そのパスを返す。dist は写さない。
copied と linked には、写すパスとリンクするパスのうち、pecot-actions のコマンドが使用しないものを指定する
*/
export function createTree(copied: readonly string[] = [], linked: readonly string[] = []): string {
  const tree = mkdtempSync(path.join(os.tmpdir(), 'pecot-developer-commands-'))
  for (const relative of [...COPIED, ...copied]) {
    const target = path.join(tree, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    cpSync(repositoryFile(relative), target, { recursive: true, filter: source => path.basename(source) !== 'dist' })
  }
  for (const relative of [...LINKED, ...linked]) {
    const target = path.join(tree, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    symlinkSync(repositoryFile(relative), target)
  }
  return tree
}

function scriptOf(project: string, name: string): string {
  const content: unknown = JSON.parse(readFileSync(repositoryFile(`${project}/package.json`), 'utf8'))
  const script = Object.entries(PACKAGE.parse(content).scripts).find(([key]) => key === name)?.[1]
  if (script === undefined) throw new Error(`${project}/package.json に、script の ${name} がありません`)
  return script
}

function targetOf(name: string): { readonly command: string, readonly cwd: string } {
  const content: unknown = JSON.parse(readFileSync(repositoryFile(`${PROJECT}/project.json`), 'utf8'))
  const options = Object.entries(TARGETS.parse(content).targets).find(([target]) => target === name)?.[1].options
  if (options?.command === undefined || options.cwd === undefined) throw new Error(`project.json に、target の ${name} の command と cwd がありません`)
  return { command: options.command, cwd: options.cwd }
}

// 開発者が実行するコマンドの行から、一時ディレクトリで実行する sh のコマンドと作業ディレクトリを決定する
function resolve(line: string): { readonly command: string, readonly cwd: string } {
  const script = /^pnpm --dir (packages\/pecot-actions|tools\/ci) run (.+)$/v.exec(line)
  if (script !== null) {
    const [, project = '', invocation = ''] = script
    const [name = '', ...rest] = invocation.split(' ')
    const body = scriptOf(project, name)
    if (!body.startsWith('tsx ')) throw new Error(`script の ${name} が tsx で始まりません: ${body}`)
    return { command: ['node --import tsx', body.slice('tsx '.length), ...rest].join(' '), cwd: project }
  }
  const direct = /^pnpm --dir (packages\/pecot-actions|tools\/ci) exec tsx (.+)$/v.exec(line)
  if (direct !== null) return { command: `node --import tsx ${direct[2] ?? ''}`, cwd: direct[1] ?? '' }
  const target = /^pnpm exec nx run pecot-actions:([\w\-]+)$/v.exec(line)
  if (target !== null) return targetOf(target[1] ?? '')
  throw new Error(`実行の方法が決まっていないコマンドです: ${line}`)
}

/**
開発者が実行するコマンドの行を、一時ディレクトリで実行する。schemaStub を指定すると、GitHub の公開スキーマの取得先をテストダブルに置き換える
*/
export function runCommand(tree: string, line: string, schemaStub?: string): CommandResult {
  const { command, cwd } = resolve(line.trim())
  const environment: Record<string, string | undefined> = { ...process.env }
  if (schemaStub !== undefined) {
    environment['NODE_OPTIONS'] = schemaStubOption(schemaStub)
  }
  const run = spawnSync('sh', ['-c', command], { cwd: path.join(tree, cwd), env: environment, encoding: 'utf8' })
  return { status: run.status, output: `${run.stdout}${run.stderr}` }
}

/**
ディレクトリの .yml の名前と内容
*/
export function workflowsOf(directory: string): ReadonlyMap<string, string> {
  const names = readdirSync(directory).filter(name => name.endsWith('.yml')).toSorted((a, b) => a.localeCompare(b))
  return new Map(names.map(name => [name, readFileSync(path.join(directory, name), 'utf8')]))
}

/**
GitHub の公開スキーマの取得先を、file の内容を返すテストダブルに置き換える NODE_OPTIONS の値。
record を指定すると、delayMilliseconds の後に応答し、要求の URL と時刻を log に追記する
*/
export function schemaStubOption(file: string, record?: Readonly<{ log: string, delayMilliseconds: number }>): string {
  const url = pathToFileURL(SCHEMA_STUB)
  url.searchParams.set('file', file)
  if (record !== undefined) {
    url.searchParams.set('log', record.log)
    url.searchParams.set('delay', String(record.delayMilliseconds))
  }
  return `--import ${url.href}`
}
