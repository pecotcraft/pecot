// Juman++ と KNP の実行と、KNP の出力（-tab）の読み取り。プリセットの規則が共有する。
import { spawn } from 'node:child_process'
import path from 'node:path'

export interface Morpheme {
  readonly surface: string
  // 見出し（活用の基本形）
  readonly base: string
  readonly pos: string
  // 形態素の行の全体。素性（<用言表記先頭> など）を含む
  readonly line: string
}

export interface Tag {
  // 係り先の基本句の番号。係り先が無ければ -1
  readonly dep: number
  // 基本句の行（素性の並び）
  readonly features: string
  readonly surface: string
  // surface のうち、最後の内容語までの長さ（後ろの助詞と記号を除く）
  readonly contentLength: number
  readonly morphemes: readonly Morpheme[]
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
  let tags: { dep: number, features: string, surface: string, contentLength: number, morphemes: Morpheme[] }[] = []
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
      tags.push({ dep: Number(tag[1]), features: tag[2] ?? '', surface: '', contentLength: 0, morphemes: [] })
      continue
    }
    const last = tags.at(-1)
    if (!last || line === '' || line.startsWith('* ') || line.startsWith('#')) continue
    const [surface = '', , base = surface, pos = ''] = line.split(' ', 4)
    last.surface += surface
    last.morphemes.push({ surface, base, pos, line })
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

// KNP は形態素の表層・読み・見出しを 128 バイト（system/const.h の WORD_LEN_MAX）の配列に読み込む
const WORD_BYTES_MAX = 128

function isTooLong(fields: readonly string[]): boolean {
  return fields.slice(0, 3).some(field => Buffer.byteLength(field, 'utf8') > WORD_BYTES_MAX)
}

function piecesOf(word: string): string[] {
  const pieces: string[] = []
  let piece = ''
  let bytes = 0
  for (const character of word) {
    const size = Buffer.byteLength(character, 'utf8')
    if (bytes + size > WORD_BYTES_MAX) {
      pieces.push(piece)
      piece = ''
      bytes = 0
    }
    piece += character
    bytes += size
  }
  return [...pieces, piece]
}

// Juman++ の出力で 128 バイトを超える形態素を、表層・読み・見出しが 128 バイト以下の形態素に分ける。
// 超えるのは未定義語と数詞で、読みと見出しは表層と同じ。超える別の候補（@ の行）は除く。
export function splitLongMorphemes(output: string): string {
  return output.split('\n').flatMap((line) => {
    if (line === 'EOS' || line.startsWith('#')) return line
    if (line.startsWith('@ ')) return isTooLong(line.slice(2).split(' ')) ? [] : line
    const fields = line.split(' ')
    if (!isTooLong(fields)) return line
    const rest = fields.slice(3).join(' ')
    return piecesOf(fields[0] ?? '').map(piece => `${piece} ${piece} ${piece} ${rest}`)
  }).join('\n')
}

// 導入先の Juman++ と KNP で文を解析し、KNP の出力を返す。
export async function runKnp(root: string, sentences: readonly string[]): Promise<string> {
  const morphemes = await run(path.join(root, 'bin', 'jumanpp'), [], knpInput(sentences))
  return run(path.join(root, 'bin', 'knp'), ['-tab'], splitLongMorphemes(morphemes))
}

export type Parse = (root: string, sentences: readonly string[]) => Promise<string>

// 同じ入力の解析を、動いている 1 回にまとめる。textlint は全規則の DocumentExit を呼んでから待つため、
// 2 つの規則が同じ文書の同じ文を渡すと、KNP は 1 回だけ動く。
export function shareParse(parse: Parse): Parse {
  const running = new Map<string, Promise<string>>()
  return (root, sentences) => {
    const key = `${root}\n${knpInput(sentences)}`
    const current = running.get(key)
    if (current !== undefined) return current
    const started = (async () => {
      try {
        return await parse(root, sentences)
      }
      finally {
        running.delete(key)
      }
    })()
    running.set(key, started)
    return started
  }
}

export const sharedKnp = shareParse(runKnp)
