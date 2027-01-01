/* eslint-disable security/detect-non-literal-fs-filename -- commit した packages/pecot-actions/ の下だけを読む */
// commit した pecot の action を、runner と同じ形の環境変数で起動する
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { parse } from 'yaml'
import { z } from 'zod'

const ACTIONS = path.resolve(import.meta.dirname, '../..')
const ACTION_INPUT = z.looseObject({ default: z.string().optional() })
const ACTION_FILE = z.looseObject({ inputs: z.record(z.string(), ACTION_INPUT).default({}), runs: z.looseObject({ main: z.string() }) })

export interface ActionLaunch {
  readonly action: string
  /**
  ワークフローの with
  */
  readonly inputs: Readonly<Record<string, string>>
  /**
  ワークフローを実行しているリポジトリ
  */
  readonly repository: string
  readonly workspace: string
  /**
  GitHub のテストダブルの URL
  */
  readonly githubUrl: string
}

function variableOf(input: string): string {
  return `INPUT_${input.replaceAll(' ', '_').toUpperCase()}`
}

/**
action を起動し、ログと終了コードを返す
*/
export async function launchAction(launch: ActionLaunch): Promise<{ readonly log: string, readonly exitCode: number }> {
  const directory = path.join(ACTIONS, launch.action)
  const source = readFileSync(path.join(directory, 'action.yml'), 'utf8')
  const file = ACTION_FILE.parse(parse(source))
  const variables = new Map<string, string | undefined>()
  for (const [name, settings] of Object.entries(file.inputs)) variables.set(variableOf(name), settings.default)
  for (const [name, value] of Object.entries(launch.inputs)) variables.set(variableOf(name), value)
  const environment: Record<string, string | undefined> = {
    ...Object.fromEntries(variables),
    PATH: process.env['PATH'],
    HOME: launch.workspace,
    GITHUB_REPOSITORY: launch.repository,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKSPACE: launch.workspace,
    PECOT_GITHUB_API_URL: launch.githubUrl,
  }
  return await new Promise((resolve) => {
    execFile(process.execPath, [path.join(directory, file.runs.main)], { env: environment, cwd: launch.workspace }, (error, stdout, stderr) => {
      resolve({ log: `${stdout}${stderr}`, exitCode: typeof error?.code === 'number' ? error.code : (error === null ? 0 : 1) })
    })
  })
}
