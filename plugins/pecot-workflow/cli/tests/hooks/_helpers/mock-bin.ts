/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// モックコマンドの配置。mockBin は同じケースなら同じ mock-bin を返す。
import { chmodSync, existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync, accessSync, constants } from 'node:fs'
import path from 'node:path'

import type { HookCase } from './environment.js'

export interface MockBin {
  readonly binDirectory: string
  install(name: string, scriptBody: string): string
}

const mockBins = new WeakMap<HookCase, MockBin>()

export function mockBin(hookCase: HookCase): MockBin {
  const existing = mockBins.get(hookCase)
  if (existing) return existing
  const binDirectory = path.join(hookCase.temporaryPath, 'mock-bin')
  mkdirSync(binDirectory, { recursive: true })
  hookCase.setEnv('PATH', `${binDirectory}${path.delimiter}${hookCase.getEnv('PATH') ?? ''}`)
  const created: MockBin = {
    binDirectory,
    install(name, scriptBody) {
      const target = path.join(binDirectory, name)
      writeFileSync(target, scriptBody.startsWith('#!') ? scriptBody : `#!/bin/bash\n${scriptBody}`)
      chmodSync(target, 0o755)
      return target
    },
  }
  mockBins.set(hookCase, created)
  return created
}

function isExecutable(target: string): boolean {
  try {
    accessSync(target, constants.X_OK)
    return true
  }
  catch {
    return false
  }
}

// PATH 上の実行ファイルを name だけ除いて symlink した bin ディレクトリを作り、そのパスを返す。
export function pathWithoutCommand(hookCase: HookCase, name: string): string {
  const binDirectory = path.join(hookCase.temporaryPath, `bin-no-${name}`)
  mkdirSync(binDirectory)
  const entries = (hookCase.getEnv('PATH') ?? '').split(path.delimiter)
  for (const entry of entries) {
    if (!existsSync(entry)) continue
    for (const file of readdirSync(entry)) {
      const target = path.join(entry, file)
      if (file !== name && isExecutable(target) && !existsSync(path.join(binDirectory, file))) symlinkSync(target, path.join(binDirectory, file))
    }
  }
  return binDirectory
}
