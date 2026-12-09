/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { allowedTools, runClaude, unexpectedServers } from '../../src/infra/run-claude.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

// 引数・作業ディレクトリ・標準入力・環境変数をログに書き、stream-json を返す偽の claude
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.on('data', chunk => { input += chunk })
process.stdin.on('end', () => {
  fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), input, pluginDirs: process.env.CLAUDE_CODE_PLUGIN_DIRS ?? 'unset' }))
  process.stdout.write('{"type":"system","subtype":"init"}\\n\\n{"type":"result"}\\n')
  process.stderr.write('warning\\n')
  process.exitCode = 3
})
`

// 出力を 1 行だけ書いて、終わらない偽の claude
const HANGING_CLAUDE = `#!/usr/bin/env node
process.stdout.write('{"type":"system","subtype":"init"}\\n')
setInterval(() => {}, 1000)
`

// 1 行ごとの依頼に result を返し、標準入力が閉じたら終わる偽の claude。init の mcp_servers は環境変数から書く
const TURN_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const servers = JSON.parse(process.env.FAKE_CLAUDE_SERVERS ?? '[]')
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', mcp_servers: servers }) + '\\n')
let buffer = ''
let turn = 0
process.stdin.on('data', chunk => {
  buffer += chunk
  const parts = buffer.split('\\n')
  buffer = parts.pop()
  for (const part of parts) {
    turn += 1
    fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.parse(part).message.content[0].text + '\\n')
    process.stdout.write(JSON.stringify({ type: 'result', turn }) + '\\n')
  }
})
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, 'end\\n')
  fs.writeFileSync(process.env.FAKE_CLAUDE_LOG + '.args', JSON.stringify(process.argv.slice(2)))
})
setInterval(() => {}, 1000)
process.stdin.on('close', () => process.exit(0))
`

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-claude-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function plugin(root: string, name: string, manifest: string, hasMcp: boolean): string {
  const directory = path.join(root, `plugin-${name}`)
  write(path.join(directory, '.claude-plugin/plugin.json'), manifest)
  if (hasMcp) write(path.join(directory, '.mcp.json'), '{}')
  return directory
}

function stubPath(directory: string): void {
  vi.stubEnv('PATH', `${directory}${path.delimiter}${process.env['PATH'] ?? ''}`)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
}

describe('allowedTools', () => {
  it('スキル・写しの中の Read・サーバを持つ写しの pecot のサーバのツールを許す', async () => {
    await explains('子に許すツールのテストです。サーバを持つ写しと持たない写しがある場合に、`Skill`・各写しの中の `Read`・サーバを持つ写しの pecot のサーバのツールを返すことを確認します。')
    const directories = givenStepSync('サーバを持つ写しと持たない写しがある', () => {
      const root = temporaryDirectory()
      return [plugin(root, 'pecot-workflow', '{"name":"pecot-w"}', true), plugin(root, 'pecot-coordinator', '{"name":"pecot-c"}', false)]
    })
    const tools = whenStepSync('許すツールを求める', () => allowedTools(directories))
    thenStepSync('Skill・Read・pecot のサーバのツールを返す', () => {
      expect(tools).toEqual(['Skill', `Read(/${directories[0] ?? ''}/**)`, 'mcp__plugin_pecot-w_pecot-workflow', `Read(/${directories[1] ?? ''}/**)`])
    })
  })

  it('manifest に name の無い写しは例外にする', async () => {
    await explains('子に許すツールのテストです。サーバを持つ写しの manifest に `name` が無い場合に、写しのパスを含むエラーを投げることを確認します。')
    const directory = givenStepSync('name の無い manifest の写しがある', () => plugin(temporaryDirectory(), 'broken', '{}', true))
    const message = whenStepSync('許すツールを求める', () => thrownMessage(() => allowedTools([directory])))
    thenStepSync('写しのパスを含むエラーを投げる', () => {
      expect(message).toBe(`manifest に name がありません: ${directory}`)
    })
  })
})

describe('runClaude', () => {
  it('子の claude に写しと依頼の文を渡し、stream-json を保存して行ごとに返す', async () => {
    await explains('子の claude の起動のテストです。偽の `claude` を起動した場合に、写し・許すツール・依頼の文を渡し、親のプラグインの指定を外し、出力を保存して行ごとに返すことを確認します。')
    const setup = await givenStep('偽の claude と写しがあり、親のプラグインの指定が環境変数にある', () => {
      const root = temporaryDirectory()
      const bin = path.join(root, 'bin')
      write(path.join(bin, 'claude'), FAKE_CLAUDE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      stubPath(bin)
      vi.stubEnv('FAKE_CLAUDE_LOG', path.join(root, 'log.json'))
      vi.stubEnv('CLAUDE_CODE_PLUGIN_DIRS', '/parent/plugins')
      return { root, copy: plugin(root, 'pecot-tools', '{"name":"pecot-t"}', false) }
    })
    const result = await whenStep('依頼の文を渡して子を起動する', async () => await runClaude({
      pluginDirs: [setup.copy],
      prompt: '使い方を教えてください',
      cwd: path.join(setup.root, 'work'),
      streamFile: path.join(setup.root, 'out/stream.jsonl'),
    }))
    await thenStep('引数と入力を渡し、出力を保存して返す', () => {
      const log: unknown = JSON.parse(readFileSync(path.join(setup.root, 'log.json'), 'utf8'))
      expect(result).toEqual({ exitCode: 3, lines: [{ type: 'system', subtype: 'init' }, { type: 'result' }] })
      expect(log).toEqual({
        args: ['-p', '--input-format', 'stream-json', '--replay-user-messages', '--output-format', 'stream-json', '--verbose', '--plugin-dir', setup.copy, '--allowedTools', `Skill,Read(/${setup.copy}/**)`],
        cwd: path.join(setup.root, 'work'),
        input: `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '使い方を教えてください' }] } })}\n`,
        pluginDirs: 'unset',
      })
      expect(readFileSync(path.join(setup.root, 'out/stream.jsonl'), 'utf8')).toBe('{"type":"system","subtype":"init"}\n\n{"type":"result"}\n')
      expect(readFileSync(path.join(setup.root, 'out/stream.jsonl.stderr'), 'utf8')).toBe('warning\n')
    })
  })

  it('期限までに終わらない claude は止めて、それまでの出力を保存して失敗にする', async () => {
    await explains('子の claude の起動のテストです。偽の `claude` が終わらない場合に、期限で子を止め、それまでの出力を保存し、期限を含むエラーで失敗することを確認します。')
    const root = await givenStep('出力を 1 行書いて終わらない偽の claude がある', () => {
      const directory = temporaryDirectory()
      const bin = path.join(directory, 'bin')
      write(path.join(bin, 'claude'), HANGING_CLAUDE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      stubPath(bin)
      return directory
    })
    const message = await whenStep('期限を 500 ミリ秒にして子を起動する', async () => {
      try {
        await runClaude({ pluginDirs: [], prompt: 'x', cwd: path.join(root, 'work'), streamFile: path.join(root, 'stream.jsonl'), timeoutMs: 500 })
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('期限を含むエラーで失敗し、止めるまでの出力を保存する', () => {
      expect(message).toBe('子の claude が 500 ミリ秒で終わらないので停止しました')
      expect(readFileSync(path.join(root, 'stream.jsonl'), 'utf8')).toBe('{"type":"system","subtype":"init"}\n')
    })
  })

  it('claude を起動できないときは失敗にする', async () => {
    await explains('子の claude の起動のテストです。`PATH` に `claude` が無い場合に、起動のエラーで失敗することを確認します。')
    const root = await givenStep('PATH に claude が無い', () => {
      const directory = temporaryDirectory()
      vi.stubEnv('PATH', path.join(directory, 'empty'))
      onTestFinished(() => {
        vi.unstubAllEnvs()
      })
      return directory
    })
    const message = await whenStep('子を起動する', async () => {
      try {
        await runClaude({ pluginDirs: [], prompt: 'x', cwd: path.join(root, 'work'), streamFile: path.join(root, 'stream.jsonl') })
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('起動のエラーで失敗する', () => {
      expect(message).toBe('spawn claude ENOENT')
    })
  })

  it('続けて送る依頼があると、result の後ごとに呼び出しを挟んで次の依頼を送り、最後に標準入力を閉じる', async () => {
    await explains('子の claude との複数の依頼のやりとりのテストです。続けて送る依頼がある場合に、result の行ごとに呼び出しを挟んでから次の依頼を送り、MCP の設定と権限のモードを引数に渡すことを確認します。')
    const root = await givenStep('依頼ごとに result を返す偽の claude がある', () => {
      const directory = temporaryDirectory()
      const bin = path.join(directory, 'bin')
      write(path.join(bin, 'claude'), TURN_CLAUDE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      stubPath(bin)
      vi.stubEnv('FAKE_CLAUDE_LOG', path.join(directory, 'log.txt'))
      vi.stubEnv('FAKE_CLAUDE_SERVERS', JSON.stringify([{ name: 'plugin:pecot-w:pecot-workflow', source: 'plugin' }, { name: 'hearthbot', source: 'dynamic' }]))
      return directory
    })
    const observed = await whenStep('2 つの依頼を続けて送る', async () => {
      const turns: string[] = []
      const result = await runClaude({
        pluginDirs: [],
        prompt: '始めてください',
        followUps: ['承認します'],
        onTurnEnd: (turn) => {
          turns.push(`${String(turn)}:${readFileSync(path.join(root, 'log.txt'), 'utf8').trim().split('\n').length.toString()}`)
        },
        cwd: path.join(root, 'work'),
        streamFile: path.join(root, 'stream.jsonl'),
        mcpConfigFile: path.join(root, 'mcp.json'),
        permissionMode: 'auto',
        extraAllowedTools: ['mcp__hearthbot'],
        allowedServers: ['hearthbot'],
      })
      return { turns, result }
    })
    await thenStep('1 つ目の result の後に 2 つ目を送り、引数に設定とモードを渡す', () => {
      expect(observed.turns).toEqual(['1:1', '2:2'])
      expect(observed.result.lines).toEqual([expect.objectContaining({ subtype: 'init' }), { type: 'result', turn: 1 }, { type: 'result', turn: 2 }])
      expect(readFileSync(path.join(root, 'log.txt'), 'utf8')).toBe('始めてください\n承認します\nend\n')
      const arguments_: unknown = JSON.parse(readFileSync(path.join(root, 'log.txt.args'), 'utf8'))
      expect(arguments_).toEqual(expect.arrayContaining(['--allowedTools', 'Skill,mcp__hearthbot', '--mcp-config', path.join(root, 'mcp.json'), '--permission-mode', 'auto', '--include-hook-events']))
    })
  })

  it('許していない MCP サーバが init に並ぶと、子を止めて失敗にする', async () => {
    await explains('子の claude のサーバの組の確認のテストです。system/init に、プラグインのサーバと許したサーバのほかのサーバがある場合に、子を止め、そのサーバの名前を含むエラーで失敗することを確認します。')
    const root = await givenStep('init に本物の hearthbot を並べる偽の claude がある', () => {
      const directory = temporaryDirectory()
      const bin = path.join(directory, 'bin')
      write(path.join(bin, 'claude'), TURN_CLAUDE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      stubPath(bin)
      vi.stubEnv('FAKE_CLAUDE_LOG', path.join(directory, 'log.txt'))
      vi.stubEnv('FAKE_CLAUDE_SERVERS', JSON.stringify([{ name: 'claude.ai hearthbot', source: 'claudeai' }]))
      return directory
    })
    const message = await whenStep('代役だけを許して子を起動する', async () => {
      try {
        await runClaude({ pluginDirs: [], prompt: 'x', followUps: [], cwd: path.join(root, 'work'), streamFile: path.join(root, 'stream.jsonl'), allowedServers: ['hearthbot'] })
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('サーバの名前を含むエラーで失敗する', () => {
      expect(message).toBe('想定外の MCP サーバが子に接続されたので停止しました: claude.ai hearthbot')
    })
  })

  it('result の後の呼び出しが失敗すると、子を止めてその失敗を返す', async () => {
    await explains('子の claude との複数の依頼のやりとりのテストです。result の後に挟む呼び出しが例外を送出した場合に、次の依頼を送らずに子を止め、その例外で失敗することを確認します。')
    const root = await givenStep('依頼ごとに result を返す偽の claude がある', () => {
      const directory = temporaryDirectory()
      const bin = path.join(directory, 'bin')
      write(path.join(bin, 'claude'), TURN_CLAUDE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      stubPath(bin)
      vi.stubEnv('FAKE_CLAUDE_LOG', path.join(directory, 'log.txt'))
      return directory
    })
    const message = await whenStep('1 つ目の result の後に失敗する呼び出しを渡して起動する', async () => {
      try {
        await runClaude({
          pluginDirs: [],
          prompt: 'x',
          followUps: ['y'],
          onTurnEnd: () => {
            throw new Error('ブランチを読めません')
          },
          cwd: path.join(root, 'work'),
          streamFile: path.join(root, 'stream.jsonl'),
        })
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    await thenStep('呼び出しの例外で失敗し、2 つ目の依頼を送らない', () => {
      expect(message).toBe('ブランチを読めません')
      expect(readFileSync(path.join(root, 'log.txt'), 'utf8')).toBe('x\n')
    })
  })
})

describe('unexpectedServers', () => {
  it('init でない行と mcp_servers の無い行からは、何も返さない', async () => {
    await explains('サーバの組の確認のテストです。init でない行と `mcp_servers` を持たない init の行では、想定外のサーバを返さないことを確認します。')
    const lines = givenStepSync('result の行と、mcp_servers の無い init の行がある', () => [{ type: 'result' }, { type: 'system', subtype: 'init' }, 'text'])
    const found = whenStepSync('想定外のサーバを求める', () => lines.map(line => unexpectedServers(line, [])))
    thenStepSync('どの行も空を返す', () => {
      expect(found).toEqual([[], [], []])
    })
  })
})
