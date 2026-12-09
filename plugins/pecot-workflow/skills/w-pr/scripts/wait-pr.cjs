// PR の CI の結果・コンフリクト・queue からの外れ・マージ・クローズを待ち、先に起きたものの語を 1 行出す。
// 引数は待ち方（ci か merge）・PR の URL・任意の間隔と上限（秒）。クラウドのプロキシが GraphQL を止めるので REST で読む
const { execFile } = require('node:child_process')
const fail = (message) => {
  console.error(`ERROR: cannot keep waiting: ${message}`)
  process.exit(1)
}
const [mode = '', url = '', intervalArgument, limitArgument] = process.argv.slice(2)
if (mode !== 'ci' && mode !== 'merge') fail(`the wait mode must be ci or merge (${mode})`)
const match = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/u.exec(url)
if (match === null) fail(`not a pull request URL (${url})`)
const [, host, owner, repository, number] = match
const seconds = (value, fallback, name) => {
  if (value === undefined) return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) fail(`${name} must be a positive number (${value})`)
  return parsed
}
const interval = seconds(intervalArgument, 60, 'the interval')
const limit = seconds(limitArgument, 1500, 'the limit')
const MAX_FAILURES = 3
// head に CI が 1 つも無い回がこの数だけ続いたら、CI の無いリポとみなす
const MAX_EMPTY = 3
const PASSING = new Set(['success', 'neutral', 'skipped'])
const endpoint = `repos/${owner}/${repository}`

const api = (path, isPaginated = false) => new Promise((resolve, reject) => {
  const arguments_ = ['api', '--hostname', host, ...(isPaginated ? ['--paginate', '--slurp'] : []), path]
  execFile('gh', arguments_, { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) return reject(new Error((stderr || error.message).trim()))
    try {
      resolve(JSON.parse(stdout))
    }
    catch {
      reject(new Error(`cannot parse gh output: ${stdout.trim()}`))
    }
  })
})

// link ヘッダの rel="next" をたどって全ページを読み、ページの中身をつなぐ
const pages = async (path, contentOf = page => page) => {
  const separator = path.includes('?') ? '&' : '?'
  const all = await api(`${path}${separator}per_page=100`, true)
  return all.flatMap(page => contentOf(page) ?? [])
}

// head の CI を GraphQL の statusCheckRollup と同じく 1 つにまとめる。rollup と同じく、まだ報告の無い必須チェックは待たない。
// combined status の state は status が 0 件でも pending なので使わない
const readChecks = async (pullRequest) => {
  const sha = pullRequest.head.sha
  const [runs, statuses] = await Promise.all([
    pages(`${endpoint}/commits/${sha}/check-runs?filter=latest`, page => page.check_runs),
    pages(`${endpoint}/commits/${sha}/status`, page => page.statuses),
  ])
  if (runs.length === 0 && statuses.length === 0) return 'NONE'
  if (runs.some(run => run.status === 'completed' && !PASSING.has(run.conclusion)) || statuses.some(status => status.state === 'failure' || status.state === 'error')) return 'FAILURE'
  const isWaiting = runs.some(run => run.status !== 'completed') || statuses.some(status => status.state === 'pending')
  return isWaiting ? 'PENDING' : 'SUCCESS'
}

// queue の出入りは、REST の timeline の出来事で読む。REST の PR には queue の欄が無い
const queueOf = (timeline) => {
  const events = timeline.filter(item => item.event === 'added_to_merge_queue' || item.event === 'removed_from_merge_queue')
  return {
    removed: events.filter(item => item.event === 'removed_from_merge_queue').length,
    last: events.at(-1)?.event,
    isMerged: timeline.some(item => item.event === 'merged'),
  }
}

// 同じ回にいくつも当てはまるときは、上から先に返す。コンフリクトを直すと CI は動き直すので、CI の失敗より先にする。
// timeline と PR は別の endpoint なので、PR がまだ open でも timeline の merged をマージとみなす
const judgeState = (pullRequest, queue, baseline) => {
  if (queue.isMerged || pullRequest.merged === true) return 'MERGED'
  if (pullRequest.state === 'closed') return 'CLOSED'
  if (pullRequest.mergeable === false) return 'CONFLICTING'
  if (queue.removed > baseline && queue.last === 'removed_from_merge_queue') return 'DEQUEUED'
  return
}
const judgeChecks = (state, empties) => {
  if (state === 'FAILURE') return 'CI_FAILED'
  if (mode !== 'ci') return
  if (state === 'SUCCESS') return 'CI_PASSED'
  if (empties >= MAX_EMPTY) return 'NO_CHECKS'
  return
}

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

const main = async () => {
  const deadline = Date.now() + limit * 1000
  let failures = 0
  let empties = 0
  let baseline
  for (;;) {
    try {
      // マージでは merged の後に removed_from_merge_queue が並ぶ。timeline を先に読み、マージを外れと取り違えない
      const queue = queueOf(await pages(`${endpoint}/issues/${number}/timeline`))
      const pullRequest = await api(`${endpoint}/pulls/${number}`)
      baseline ??= queue.removed
      let word = judgeState(pullRequest, queue, baseline)
      if (word === undefined) {
        const state = await readChecks(pullRequest)
        empties = state === 'NONE' ? empties + 1 : 0
        word = judgeChecks(state, empties)
      }
      failures = 0
      if (word !== undefined) return console.log(word)
      if (queue.last === 'added_to_merge_queue') baseline = queue.removed
    }
    catch (error) {
      failures += 1
      if (failures >= MAX_FAILURES) fail(error.message)
    }
    const rest = deadline - Date.now()
    if (rest <= 0) return console.log('TIMEOUT')
    await sleep(Math.min(interval * 1000, rest))
  }
}

main()
