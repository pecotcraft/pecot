/* eslint-disable security/detect-non-literal-fs-filename -- パスはシナリオの一時ディレクトリの中 */
// 製品のスクリプトが実行する gh の代わり。GitHub の一時的なエラーでは、実物の gh を 2 回まで実行し直す
import { chmodSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import type { GhRunner, GithubRequestOptions, GithubRequests } from './github-requests.js'
import { githubRequests, spawnGh } from './github-requests.js'
import type { Completed } from './server-error.js'

const BIN = path.resolve(import.meta.dirname, '../../bin/gh-retry.mjs')
const NOT_STARTED = 127

export interface GhOutput {
  readonly status: number
  readonly stdout: Buffer
  readonly stderr: string
}

interface Dispatch {
  readonly runs: string
  readonly title: string
}

function valueAfter(arguments_: readonly string[], flag: string): string | undefined {
  const index = arguments_.indexOf(flag)
  return index === -1 ? undefined : arguments_.at(index + 1)
}

// gh workflow run publish-npm.yml -f tag=<タグ> の、実行の一覧の送信先と、実行の表示名
function dispatchOf(arguments_: readonly string[]): Dispatch | undefined {
  const [command, subcommand, workflow = ''] = arguments_
  const repository = valueAfter(arguments_, '-R')
  const tag = /^tag=(.+)$/u.exec(valueAfter(arguments_, '-f') ?? '')?.[1]
  return command !== 'workflow' || subcommand !== 'run' || repository === undefined || tag === undefined ? undefined : { runs: `repos/${repository}/actions/workflows/${workflow}/runs?event=workflow_dispatch&per_page=100`, title: `${path.parse(workflow).name} ${tag}` }
}

function runIds(github: GithubRequests, { runs, title }: Dispatch): ReadonlySet<unknown> {
  const listed = github.request(runs)
  const entries: readonly unknown[] = typeof listed === 'object' && listed !== null && 'workflow_runs' in listed && Array.isArray(listed.workflow_runs) ? listed.workflow_runs : []
  return new Set(entries.flatMap(entry => typeof entry === 'object' && entry !== null && 'id' in entry && 'display_title' in entry && entry.display_title === title ? [entry.id] : []))
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Buffer は mutable
function outputOf({ status, stdout, stderr, error }: ReturnType<GhRunner>): GhOutput {
  return { status: status ?? NOT_STARTED, stdout, stderr: error === undefined ? stderr : `${error.message}\n` }
}

// 起動の前にある実行。一覧を読めなければ undefined
function runIdsBefore(github: GithubRequests, dispatch: Dispatch): ReadonlySet<unknown> | undefined {
  try {
    return runIds(github, dispatch)
  }
  catch {
    return undefined
  }
}

/**
gh を実行し、最後の実行の出力と終了コードを返す。ワークフローの起動は、再送の前に実行の一覧を読み、起動されていれば再送しない。
起動の前に一覧を読めなければ、起動されたかを確認できないので、gh を 1 回だけ実行する
*/
export function runRetryingGh(arguments_: readonly string[], options: Pick<GithubRequestOptions, 'run' | 'environment' | 'sleep'> = {}): GhOutput {
  const { run = spawnGh, environment = () => process.env, ...others } = options
  const target = arguments_.join('\0')
  let last: ReturnType<GhRunner> | undefined
  const github = githubRequests({
    ...others,
    environment,
    run: (called, given) => {
      const done = run(called, given)
      if (called.join('\0') === target) last = done
      return done
    },
  })
  const dispatch = dispatchOf(arguments_)
  const before = dispatch === undefined ? undefined : runIdsBefore(github, dispatch)
  if (dispatch !== undefined && before === undefined) return outputOf(run(arguments_, { input: undefined, env: environment() }))
  const started = (): Completed<Buffer> | undefined => dispatch !== undefined && [...runIds(github, dispatch)].some(id => before?.has(id) === false) ? { value: Buffer.from('') } : undefined
  try {
    const stdout = github.gh(arguments_, { completed: started })
    return { status: 0, stdout, stderr: last?.status === 0 ? last.stderr : '' }
  }
  catch (error) {
    if (last === undefined) throw error
    return outputOf(last)
  }
}

/**
directory に、runRetryingGh を実行する gh を配置する。PATH の先頭に directory を追加して使用する
*/
export function installRetryingGh(directory: string): void {
  const file = path.join(directory, 'gh')
  const quoted = [process.execPath, BIN, directory].map(value => `'${value.replaceAll('\'', String.raw`'\''`)}'`)
  writeFileSync(file, `#!/bin/sh\nexec ${quoted.join(' ')} "$@"\n`)
  chmodSync(file, 0o755)
}

/**
配置した gh が自身を呼び出さないよう、PATH から directory を除いた環境変数を返す
*/
export function environmentWithout(directory: string, environment: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string | undefined>> {
  const paths = (environment['PATH'] ?? '').split(path.delimiter).filter(entry => path.resolve(entry) !== path.resolve(directory))
  return { ...environment, PATH: paths.join(path.delimiter) }
}
