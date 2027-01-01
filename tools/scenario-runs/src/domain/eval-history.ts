import type { HistoryCard, HistoryFork, HistoryTurn } from './eval-case.js'

// 本番のスレッドは、coordinator が送る /<プラグイン>:<スキル> の発言でスキルを読み込んで始まる
const SKILL_COMMAND = /^\/([\w-]+:[\w-]+)(?=\s|$)/

const SPEAKERS: ReadonlyMap<string, HistoryTurn['role']> = new Map([['利用者:', 'user'], ['Claude:', 'assistant']])

const CARD_HEADING = 'Claude が出した決定のカード:'
const CARD = /^問い: (.+)\n選択肢: (.+)$/
const CARD_OPTION = /^([^、（）]+)（([^（）]+)）$/

const FORK_HEADING = 'Claude が呼び出したスキル:'
const FORK = /^名前: ([\w-]+:[\w-]+)\n引数: (.+)\n結果: (.+)$/

function splitFork(body: string): { readonly text: string, readonly fork?: HistoryFork } {
  const start = body.indexOf(FORK_HEADING)
  if (start === -1) return { text: body }
  const written = body.slice(start + FORK_HEADING.length).trim()
  const [, name = '', passed = '', result = ''] = FORK.exec(written) ?? []
  if (name === '') throw new Error(`呼び出したスキルは、発言の文の後に「名前: 」「引数: 」「結果: 」の 3 行で書いてください: ${written}`)
  return { text: body.slice(0, start).trimEnd(), fork: { name, args: passed, result } }
}

function splitCard(body: string): { readonly text: string, readonly card?: HistoryCard } {
  const start = body.indexOf(CARD_HEADING)
  if (start === -1) return { text: body }
  const written = body.slice(start + CARD_HEADING.length).trim()
  const [, question = '', choices = ''] = CARD.exec(written) ?? []
  if (question === '') throw new Error(`決定のカードは、発言の最後に「問い: 」と「選択肢: 」の 2 行で書いてください: ${written}`)
  const options = choices.split(/(?<=）)、/).map((choice) => {
    const [, label = '', consequence = ''] = CARD_OPTION.exec(choice) ?? []
    return { label, consequence }
  })
  if (options.length < 2 || options.some(({ label }) => label === '')) throw new Error(`決定のカードの選択肢は「<名前>（<説明>）」を「、」でつないで 2 つ以上書いてください: ${choices}`)
  return { text: body.slice(0, start).trimEnd(), card: { question, options } }
}

/**
「利用者:」「Claude:」の行で区切ったやりとりの文を、発言の並びにする。利用者の発言から始まり、交互に並ぶ
*/
export function parseHistory(text: string): HistoryTurn[] {
  const turns: { role: HistoryTurn['role'], lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const role = SPEAKERS.get(line.trim())
    if (role !== undefined) {
      turns.push({ role, lines: [] })
      continue
    }
    const current = turns.at(-1)
    if (current === undefined) {
      if (line.trim() !== '') throw new Error(`やりとりは「利用者:」の行から書いてください: ${line}`)
      continue
    }
    current.lines.push(line)
  }
  if (turns.length === 0) throw new Error('やりとりに「利用者:」「Claude:」の行がありません')
  return turns.map(({ role, lines }, index) => {
    const expected = index % 2 === 0 ? 'user' : 'assistant'
    if (role !== expected) throw new Error(`やりとりは、利用者と Claude の発言を交互に並べてください（${String(index + 1)} 番目）`)
    const body = lines.join('\n').trim()
    if (body === '') throw new Error(`${String(index + 1)} 番目の発言が空です`)
    if (role === 'assistant') {
      const { text: spoken, card } = splitCard(body)
      return { role, ...splitFork(spoken), ...(card !== undefined && { card }) }
    }
    const command = SKILL_COMMAND.exec(body) ?? undefined
    return command === undefined
      ? { role, text: body }
      : { role, text: body, skill: { name: command[1] ?? '', args: body.slice(command[0].length).trim() } }
  })
}
