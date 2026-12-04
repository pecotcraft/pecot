// Juman++ と KNP の実行と、KNP の出力（-tab）の読み取り。
import { spawn } from 'node:child_process'
import path from 'node:path'

export interface Tag {
  // 係り先の基本句の番号。係り先が無ければ -1
  readonly dep: number
  // 基本句の行（素性の並び）
  readonly features: string
  readonly surface: string
  // surface のうち、最後の内容語までの長さ（後ろの助詞と記号を除く）
  readonly contentLength: number
}

export interface ParsedSentence {
  readonly id: number
  readonly tags: readonly Tag[]
}

// 入力の各文に付ける ID の行。Juman++ と KNP は # で始まる行をそのまま出力へ渡す。
export function knpInput(sentences: readonly string[]): string {
  return sentences.map((sentence, index) => `# S-ID:${String(index + 1)}\n${sentence}\n`).join('')
}

const TAG_LINE = /^\+ (-?\d+)[DPIA] (.*)$/u
const SID_LINE = /^# S-ID:(\d+)/u

// KNP の出力を文に分ける。ERROR を含む文と、基本句の無い文は返さない。
export function parseKnp(output: string): ParsedSentence[] {
  const sentences: ParsedSentence[] = []
  let id: number | undefined
  let hasError = false
  let tags: { dep: number, features: string, surface: string, contentLength: number }[] = []
  for (const line of output.split('\n')) {
    const sid = SID_LINE.exec(line)
    if (sid) {
      id = Number(sid[1])
      hasError = line.includes('ERROR')
      tags = []
      continue
    }
    if (line === 'EOS') {
      if (id !== undefined && !hasError && tags.length > 0) sentences.push({ id, tags })
      id = undefined
      continue
    }
    const tag = TAG_LINE.exec(line)
    if (tag) {
      tags.push({ dep: Number(tag[1]), features: tag[2] ?? '', surface: '', contentLength: 0 })
      continue
    }
    const last = tags.at(-1)
    if (!last || line === '' || line.startsWith('* ') || line.startsWith('#')) continue
    last.surface += line.split(' ', 1)[0] ?? ''
    if (line.includes('<内容語>')) last.contentLength = last.surface.length
  }
  return sentences
}

function run(command: string, commandArguments: readonly string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArguments, { stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const error: Buffer[] = []
    child.stdout.on('data', (chunk: Readonly<Buffer>) => {
      out.push(Buffer.from(chunk))
    })
    child.stderr.on('data', (chunk: Readonly<Buffer>) => {
      error.push(Buffer.from(chunk))
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out).toString('utf8'))
      else reject(new Error(`${path.basename(command)} exited with code ${String(code)}: ${Buffer.concat(error).toString('utf8').trim()}`))
    })
    child.stdin.end(input)
  })
}

// 導入先の Juman++ と KNP で文を解析し、KNP の出力を返す。
export async function runKnp(root: string, sentences: readonly string[]): Promise<string> {
  const morphemes = await run(path.join(root, 'bin', 'jumanpp'), [], knpInput(sentences))
  return run(path.join(root, 'bin', 'knp'), ['-tab'], morphemes)
}
