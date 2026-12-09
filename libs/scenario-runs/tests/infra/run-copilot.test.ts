/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { COPILOT_OFFICIAL_MCP, runCopilot } from '../../src/infra/run-copilot.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

// 引数と環境変数をログに書き、JSON の行と JSON でない行を返す偽の copilot
const FAKE_COPILOT = `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(process.env.FAKE_COPILOT_LOG, JSON.stringify({ args: process.argv.slice(2), onlyPluginDirs: process.env.COPILOT_PLUGIN_DIR_ONLY, provider: process.env.COPILOT_PROVIDER_BASE_URL }))
process.stdout.write('{"type":"session.start"}\\nWarning: x\\n{broken\\n{"type":"result"}\\n')
process.stderr.write('warning\\n')
`

const HANGING_COPILOT = `#!/usr/bin/env node
setInterval(() => {}, 1000)
`

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-copilot-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })
  return directory
}

function installFake(root: string, script: string): void {
  const bin = path.join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(path.join(bin, 'copilot'), script)
  chmodSync(path.join(bin, 'copilot'), 0o755)
  vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`)
}

describe('runCopilot', () => {
  it('配布物の cuj-run.md の形で子の copilot を起動し、JSON の行だけを返す', async () => {
    await explains('子の Copilot CLI の起動のテストです。偽の `copilot` を起動した場合に、プラグインの指定・公式の MCP・エージェント・応答役の環境変数を渡し、出力を保存して JSON の行だけを返すことを確認します。')
    const root = await givenStep('偽の copilot がある', () => {
      const directory = temporaryDirectory()
      installFake(directory, FAKE_COPILOT)
      vi.stubEnv('FAKE_COPILOT_LOG', path.join(directory, 'log.json'))
      return directory
    })
    const result = await whenStep('公式の MCP とエージェントを付けて子を起動する', () => runCopilot({
      pluginDirs: ['/copies/plugin-pecot-workflow'],
      prompt: '使い方を教えてください',
      cwd: path.join(root, 'work'),
      outputFile: path.join(root, 'out/output.jsonl'),
      agent: 'pecot-w:w-implementer',
      useOfficialMcp: true,
      environment: { COPILOT_PROVIDER_BASE_URL: 'http://127.0.0.1:1/v1' },
    }))
    await thenStep('引数と環境変数を渡し、JSON の行を返す', () => {
      const log: unknown = JSON.parse(readFileSync(path.join(root, 'log.json'), 'utf8'))
      expect(log).toEqual({
        args: ['--plugin-dir', '/copies/plugin-pecot-workflow', '--trust-folder', '--allow-all-tools', '--output-format', 'json', '--agent', 'pecot-w:w-implementer', '--additional-mcp-config', JSON.stringify(COPILOT_OFFICIAL_MCP), '--mcp-github-auth', 'github-mcp-server=https://api.githubcopilot.com', '-p', '使い方を教えてください'],
        onlyPluginDirs: 'true',
        provider: 'http://127.0.0.1:1/v1',
      })
      expect(result).toEqual({ exitCode: 0, lines: [{ type: 'session.start' }, { unparsed: '{broken' }, { type: 'result' }] })
      expect(readFileSync(path.join(root, 'out/output.jsonl.stderr'), 'utf8')).toBe('warning\n')
    })
  })

  it('期限までに終わらない copilot は止めて失敗にする', async () => {
    await explains('子の Copilot CLI の起動のテストです。偽の `copilot` が終わらない場合に、期限で子を止め、期限を含むエラーで失敗することを確認します。')
    const root = await givenStep('終わらない偽の copilot がある', () => {
      const directory = temporaryDirectory()
      installFake(directory, HANGING_COPILOT)
      return directory
    })
    const message = await whenStep('期限を 500 ミリ秒にして子を起動する', async () => {
      try {
        await runCopilot({ pluginDirs: [], prompt: 'x', cwd: path.join(root, 'work'), outputFile: path.join(root, 'output.jsonl'), timeoutMs: 500 })
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('期限を含むエラーで失敗する', () => {
      expect(message).toBe('子の copilot が 500 ミリ秒で終わらないので停止しました')
    })
  })
})
