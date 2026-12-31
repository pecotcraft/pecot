// release-check の action が起動する関数。inputs を読み、本体に渡す。log-file があれば、出力を同じ順でそのファイルにも書く。
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { runReleaseCheck } from '@pecot/workflow-core/commands-shared/release-check.js'
import { splitOwnerRepository } from '@pecot/workflow-core/domain/repository-resolver.js'
import { z } from 'zod'

import { actionIo, optionalInput, runAction } from './entry.js'
import { serverHost } from './infra/server-host.js'

const RELEASE_CHECK_INPUT = z.object({ token: z.string().optional() })

// ワークフローを実行しているリポジトリの alert を確認する。checkout したリポジトリは読まない
async function run(input: Readonly<z.output<typeof RELEASE_CHECK_INPUT>>, io: CommandIo): Promise<0> {
  const raw = process.env['GITHUB_REPOSITORY'] ?? ''
  const { owner, repository } = splitOwnerRepository(raw) ?? stopWith(createOutput(false, io), `GITHUB_REPOSITORY is not owner/repo: '${raw}'`, 'other')
  return await runReleaseCheck({ host: serverHost(), owner, repository, token: input.token }, io)
}

/* eslint-disable security/detect-non-literal-fs-filename -- 書き先は input の log-file */
function teeToFile(io: CommandIo, file: string): CommandIo {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '')
  return {
    ...io,
    stdout: (text: string) => {
      appendFileSync(file, text)
      io.stdout(text)
    },
    stderr: (text: string) => {
      appendFileSync(file, text)
      io.stderr(text)
    },
  }
}
/* eslint-enable security/detect-non-literal-fs-filename */

export async function main(io?: CommandIo): Promise<number> {
  const logFile = optionalInput('log-file')
  const base = io ?? actionIo()
  return await runAction({ input: RELEASE_CHECK_INPUT, run }, {
    token: optionalInput('token'),
  }, logFile === undefined ? base : teeToFile(base, logFile))
}
