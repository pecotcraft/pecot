// node heading-terms.mjs <sources.json> <work> <out>
// 比べる先の文書を取得し、項目名の一覧（labels.txt）と本文の一覧（text.txt）を <out> に書く。
// cloud-setup.sh は node_modules の無い sparse checkout から動かすため、Node の組み込みと git・curl・pdftotext だけを使う。
/* eslint-disable security/detect-non-literal-fs-filename -- 読み書きする場所は引数で決まる */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
const LINES = /\r\n|[\n\r]/u
const QUOTED = /"((?:[^"\\]|\\.)*)"/gu
const BYTE_ORDER_MARK = 0xFE_FF
// pdftotext の -enc の値。utf8 の表記は受け付けない
// eslint-disable-next-line unicorn/text-encoding-identifier-case -- pdftotext の符号化の名前
const PDFTOTEXT_ENCODING = 'UTF-8'
const strict = new TextDecoder('utf-8', { fatal: true })
const loose = new TextDecoder('utf-8')

const lengthOf = text => [...text].length

function trimChars(text, chars) {
  let start = 0
  let end = text.length
  while (start < end && chars.includes(text.charAt(start))) start++
  while (end > start && chars.includes(text.charAt(end - 1))) end--
  return text.slice(start, end)
}

// 正規表現の置き換えで外すと、外した後にタグの形が残りうる（CodeQL の incomplete multi-character sanitization）
function stripTags(html) {
  const [head, ...rest] = html.split('<')
  return head + rest.map(part => part.slice(part.indexOf('>') + 1 || part.length)).join('')
}

function cleanLabel(text) {
  let label = text.normalize('NFKC').trim()
  label = label.replace(/\{#.*?\}$/u, '').trim()
  label = label.replaceAll(/[`*_]/gu, '').trim()
  label = label.replaceAll(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
  label = label.replace(/^[\d.]+\s+/u, '')
  return trimChars(label, ' :：')
}

function addLabel(labels, text) {
  const label = cleanLabel(text)
  if (label === '' || lengthOf(label) > 40 || !JAPANESE.test(label)) return
  labels.add(label.normalize('NFKC').replaceAll(/\s+/gu, ''))
}

function addText(lines, text) {
  const line = text.normalize('NFKC').replaceAll(/\s+/gu, '')
  if (JAPANESE.test(line)) lines.push(line)
}

// YAML の front matter の題の値から、両端の引用符を 1 つずつ外す
function unquote(value) {
  let text = value.trimStart()
  if (text.startsWith('"')) text = text.slice(1)
  text = text.trimEnd()
  return text.endsWith('"') ? text.slice(0, -1) : text
}

function markdown(content, labels, lines) {
  for (const line of content.split('\n')) addText(lines, line)
  let isCode = false
  for (const line of content.split(LINES)) {
    if (line.startsWith('```')) {
      isCode = !isCode
      continue
    }
    if (isCode) continue
    const heading = /^#{1,6}\s+(.*)/u.exec(line)
    if (heading) {
      addLabel(labels, heading[1])
      continue
    }
    if (line.startsWith('title:')) {
      addLabel(labels, unquote(line.slice('title:'.length)))
      continue
    }
    if (line.startsWith('|') && !/^\|[\s:|-]+$/u.test(line)) {
      for (const cell of trimChars(line.trim(), '|').split('|')) {
        const text = cell.trim()
        if (text !== '' && lengthOf(text) <= 20 && !text.includes('。')) addLabel(labels, text)
      }
    }
    const strong = /^\s*[-*]\s+\*\*(.+?)\*\*/u.exec(line)
    if (strong) addLabel(labels, strong[1])
    for (const match of line.matchAll(/<h[1-6][^>]*>(.*?)<\/h[1-6]>/gu)) addLabel(labels, stripTags(match[1]))
    for (const match of line.matchAll(/<t[dh][^>]*>([^<]{1,20})<\/t[dh]>/gu)) addLabel(labels, match[1])
  }
}

// msgstr の行と、続く引用符の行をつなぐ。msgstr[n] は読まない
function po(content, labels, lines) {
  const add = (parts) => {
    const text = parts.join('')
    addText(lines, text)
    if (text !== '' && lengthOf(text) <= 20 && !text.includes('。') && !text.includes('、')) addLabel(labels, text)
  }
  let parts
  for (const line of content.split(LINES)) {
    const start = line.indexOf('msgstr "')
    if (start !== -1) {
      if (parts) add(parts)
      parts = quotedOf(line.slice(start + 'msgstr '.length))
    }
    else if (parts && line.trimStart().startsWith('"')) {
      parts.push(...quotedOf(line))
    }
    else if (parts) {
      add(parts)
      parts = undefined
    }
  }
  if (parts) add(parts)
}

function quotedOf(line) {
  return line.matchAll(QUOTED).map(part => part[1]).toArray()
}

function json(content, labels, lines) {
  let stack
  try {
    stack = [JSON.parse(content.codePointAt(0) === BYTE_ORDER_MARK ? content.slice(1) : content)]
  }
  catch {
    return
  }
  while (stack.length > 0) {
    const value = stack.pop()
    if (typeof value === 'string') {
      addText(lines, value)
      if (lengthOf(value) <= 20 && !value.includes('。')) addLabel(labels, value)
    }
    else if (value !== null && typeof value === 'object') {
      stack.push(...Object.values(value))
    }
  }
}

// pdftotext の出力と、テキストのファイル。20 字以下で句読点の無い行を、項目名にする
function plain(content, labels, lines) {
  for (const line of content.split(LINES)) {
    const text = line.trim()
    addText(lines, text)
    if (text !== '' && lengthOf(text) <= 20 && !text.includes('。') && !text.includes('、')) addLabel(labels, text)
  }
}

const REPOSITORY_READERS = new Map([['.md', markdown], ['.po', po], ['.json', json]])
const FILE_READERS = new Map([['.txt', plain]])
const byCodePoint = (left, right) => (left < right ? -1 : (left > right ? 1 : 0))

async function fetchSource(source, directory) {
  const git = (...arguments_) => run('git', ['-C', directory, ...arguments_], { maxBuffer: 1 << 26 })
  await mkdir(directory, { recursive: true })
  await git('init', '-q')
  await git('remote', 'add', 'origin', source.repository)
  await git('sparse-checkout', 'set', '--no-cone', ...source.paths)
  await git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', source.commit)
  await git('-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD')
}

// URL のファイルを取得し、sha256 を確かめる。PDF は pdftotext でテキストにする
async function fetchFiles(source, directory) {
  await mkdir(directory, { recursive: true })
  for (const [index, file] of source.files.entries()) {
    const extension = path.extname(new URL(file.url).pathname)
    const fetched = path.join(directory, `${String(index)}.fetched`)
    await run('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '2', '--output', fetched, file.url])
    const sha256 = createHash('sha256').update(await readFile(fetched)).digest('hex')
    if (sha256 !== file.sha256) throw new Error(`sha256 of ${file.url} is ${sha256}, not ${file.sha256}`)
    const text = path.join(directory, `${String(index)}.txt`)
    if (extension === '.pdf') await run('pdftotext', ['-enc', PDFTOTEXT_ENCODING, fetched, text])
    else await writeFile(text, await readFile(fetched))
  }
}

async function readSource(directory, labels, lines, readers) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true })
  const files = entries
    .filter(entry => entry.isFile() && !entry.parentPath.split(path.sep).includes('.git'))
    .map(entry => path.join(entry.parentPath, entry.name))
    .toSorted(byCodePoint)
  for (const file of files) {
    const reader = readers.get(path.extname(file))
    if (!reader) continue
    const bytes = await readFile(file)
    let content
    try {
      content = strict.decode(bytes)
    }
    catch {
      if (reader === markdown) continue
      content = loose.decode(bytes).replaceAll('�', '')
    }
    reader(content, labels, lines)
  }
}

async function main([sourcesFile, work, out]) {
  const { sources } = JSON.parse(await readFile(sourcesFile, 'utf8'))
  const targets = sources.map(source => ({ source, directory: path.join(work, source.name) }))
  await Promise.all(targets.map(({ source, directory }) => (source.files ? fetchFiles : fetchSource)(source, directory)))
  const labels = new Set()
  const lines = []
  await mkdir(out, { recursive: true })
  for (const { source, directory } of targets) {
    const start = lines.length
    await readSource(directory, labels, lines, source.files ? FILE_READERS : REPOSITORY_READERS)
    // URL で指定した文書は、その文書の用語だけを探せるよう、本文を文書ごとのファイルにも書く
    if (source.files) await writeFile(path.join(out, `${source.name}.txt`), lines.slice(start).join('\n') + '\n')
  }
  await writeFile(path.join(out, 'labels.txt'), [...labels].toSorted(byCodePoint).join('\n') + '\n')
  await writeFile(path.join(out, 'text.txt'), lines.join('\n') + '\n')
  return { labels: labels.size, lines: lines.length }
}

try {
  const { labels, lines } = await main(process.argv.slice(2))
  process.stdout.write(`${labels} ${lines}\n`)
}
catch (error) {
  process.stderr.write(`error: ${error.message.trim()}\n`)
  process.exitCode = 2
}
