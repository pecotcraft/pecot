// eval の scaffold が、作業ディレクトリに Slidev のプロジェクトを作るときに起動する。引数は Slidev のプロジェクトとテーマの絶対パス
import path from 'node:path'
import process from 'node:process'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const [projectDirectory, theme] = process.argv.slice(2)
if (projectDirectory === undefined || theme === undefined) throw new Error('usage: create-project-directory.mjs <project-directory> <theme-directory>')

const serverMain = path.resolve(import.meta.dirname, '../../cli/dist/main.js')
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverMain],
  env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' },
  stderr: 'inherit',
})
const client = new Client({ name: 'pecot-eval-scaffold', version: '0.0.0' })
await client.connect(transport)
try {
  const result = await client.callTool({ name: 'slide_create', arguments: { project_dir: projectDirectory, theme: `file:${theme}` } }, undefined, { timeout: 100_000 })
  if (result.isError === true) throw new Error(`slide_create failed: ${JSON.stringify(result.content)}`)
}
finally {
  await client.close()
}
