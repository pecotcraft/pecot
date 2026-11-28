// wait-pr.cjs のテストで gh の代わりに置く。responses.json の回ごとの答えを、呼ばれた REST のパスで分けて返す。
// timeline の呼び出しで次の回へ進み、最後の回は繰り返す。--paginate の呼び出しには、ページの配列を返す
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const directory = import.meta.dirname
const responses = JSON.parse(readFileSync(path.join(directory, 'responses.json'), 'utf8'))
const arguments_ = process.argv.slice(2)
appendFileSync(path.join(directory, 'calls.log'), `${JSON.stringify(arguments_)}\n`)
const target = arguments_.at(-1) ?? ''
const counter = path.join(directory, 'count')
const advanced = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0
const isTimeline = /\/issues\/\d+\/timeline/u.test(target)
if (isTimeline) writeFileSync(counter, String(advanced + 1))
const round = responses[Math.min(Math.max(isTimeline ? advanced : advanced - 1, 0), responses.length - 1)]

const pagesOf = (items, size, wrap) => {
  const chunks = []
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size))
  return (chunks.length === 0 ? [[]] : chunks).map(page => wrap(page))
}
const deny = (status, message) => {
  process.stderr.write(`gh: ${message} (HTTP ${String(status)})\n`)
  process.exitCode = 1
}

const answer = () => {
  if (round === 'fail') {
    process.stderr.write('HTTP 502\n')
    process.exitCode = 1
    return
  }
  if (isTimeline) return pagesOf(round.timeline ?? [], 100, page => page)
  if (/\/pulls\/\d+$/u.test(target)) return { state: 'open', merged: false, mergeable: true, head: { sha: 'abc123' }, base: { ref: 'main' }, ...round.pull }
  if (target.includes('/check-runs')) return pagesOf(round.checkRuns ?? [], 100, page => ({ total_count: (round.checkRuns ?? []).length, check_runs: page }))
  if (/\/commits\/[^/]+\/status/u.test(target)) return pagesOf(round.statuses ?? [], 30, page => ({ state: 'pending', statuses: page }))
  if (target.includes('/rules/branches/')) {
    return round.rules === 'forbidden' ? deny(403, 'Upgrade to GitHub Pro or make this repository public to enable this feature.') : round.rules ?? []
  }
  return target.includes('/branches/') ? { protected: round.protection !== undefined, protection: round.protection } : deny(404, 'Not Found')
}

const body = answer()
if (body !== undefined) process.stdout.write(JSON.stringify(body))
