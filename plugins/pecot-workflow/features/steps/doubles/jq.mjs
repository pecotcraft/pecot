/* eslint-disable security/detect-non-literal-fs-filename -- フックが指定した JSON のファイルだけを読む */
// jq のテストダブル。フックが使うフィルターだけに、標準入力と --arg の値から応答を作る。
// 1 つ目の引数は、応答できないフィルターを記録するファイル。応答できないと、終了コード 99 で失敗する
import { appendFileSync, readFileSync } from 'node:fs'
import process from 'node:process'

const HOOK_INPUT = `def s: if type == "string" then . else "" end;
  (.tool_input | if type == "object" then . else {} end) as $ti
  | [ (.hook_event_name | s), (.tool_name | s), ($ti.command | s), (.cwd | s),
      ($ti.skill | s), (.source | s), (.scratchpad_dir | s) ]
  | @sh`
const HOOKS_CONFIG = 'if type == "object" then to_entries[] | [.key, (.value | if type == "string" then . else tojson end)] | @tsv else error("not an object") end'

const VARIABLE_OPTIONS = new Set(['--arg', '--argjson'])
const [problems = '', ...parameters] = process.argv.slice(2)
const isRaw = parameters.includes('-r')
const hasNoInput = parameters.includes('-n')
const variables = new Map(parameters.flatMap((option, index) => {
  if (!VARIABLE_OPTIONS.has(option)) return []
  const [name, value] = parameters.slice(index + 1)
  return [[name, option === '--arg' ? value : JSON.parse(value)]]
}))
const positional = parameters.filter((parameter, index) => !['-r', '-n', ...VARIABLE_OPTIONS].includes(parameter) && parameters.slice(Math.max(index - 2, 0), index).every(before => !VARIABLE_OPTIONS.has(before)))

const oneLine = text => text.replaceAll(/\s+/gu, ' ').trim()
const text = value => typeof value === 'string' ? value : ''
const tsvCell = value => value.replaceAll('\\', String.raw`\\`).replaceAll('\t', String.raw`\t`).replaceAll('\n', String.raw`\n`).replaceAll('\r', String.raw`\r`)
const shellQuote = value => `'${value.replaceAll('\'', String.raw`'\''`)}'`
const field = (value, key) => new Map(Object.entries(value ?? {})).get(key)

function hookInput(input) {
  const tool = input.tool_input ?? {}
  const values = [input.hook_event_name, input.tool_name, tool.command, input.cwd, tool.skill, input.source, input.scratchpad_dir]
  return values.map(value => shellQuote(text(value))).join(' ')
}

// フィルターの結果。空の配列は、出力が無いことを表す
function evaluate(filter, input) {
  const read = /^\.([\w.]+) \/\/ empty$/u.exec(filter)
  if (read !== null) {
    const keys = read[1].split('.')
    let value = input
    for (const key of keys) value = field(value, key)
    return (value ?? false) === false ? [] : [value]
  }
  const written = /^\.(\w+) = \$(\w+)$/u.exec(filter)
  if (written !== null) return [{ ...input, [written[1]]: variables.get(written[2]) }]
  if (filter === '{}') return [{}]
  if (filter === 'empty') return []
  if (filter === 'length') return [Object.keys(input).length]
  if (filter === oneLine(HOOK_INPUT)) return [hookInput(input)]
  if (filter === HOOKS_CONFIG) {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new TypeError('not an object')
    return Object.entries(input).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)].map(cell => tsvCell(cell)).join('\t'))
  }
  return
}

function run() {
  const [program = '', file = 0] = positional
  const filter = oneLine(program)
  const source = hasNoInput ? '' : readFileSync(file, 'utf8')
  if (!hasNoInput && source.trim() === '') return 0
  let results
  try {
    results = evaluate(filter, hasNoInput ? undefined : JSON.parse(source))
  }
  catch (error) {
    process.stderr.write(`jq: error: ${error.message}\n`)
    return 5
  }
  if (results === undefined) {
    appendFileSync(problems, `${filter}\n`)
    process.stderr.write(`jq のテストダブルに応答が無い: ${filter}\n`)
    return 99
  }
  for (const result of results) process.stdout.write(`${isRaw && typeof result === 'string' ? result : JSON.stringify(result, undefined, 2)}\n`)
  return 0
}

process.exitCode = run()
