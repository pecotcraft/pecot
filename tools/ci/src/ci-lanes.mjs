// テスト環境につなぐ target は、鍵が要るので、ほかの target とは別の job で実行する
function jobOf(lane) {
  if (lane.endsWith(':test-features-github')) return 'github'
  return lane.endsWith(':test-features-aws') ? 'aws' : 'tests'
}

// AWS には、マージキューからだけ接続できる。fork の PR には鍵を渡さない。
// マージキューは、PR の CI が実行しなかったものだけを実行する。PR の CI を特定できなければ、すべてを実行する
function isExecuted(job, { isQueue, isFork, isPrRunFound }) {
  if (isQueue) return job === 'aws' || !isPrRunFound
  return job === 'tests' || (job === 'github' && !isFork)
}

/**
通常のテストスイートと、追加したシステム統合テストを、ci.yml の job ごとの matrix に分ける。
'' はすべての job の要素、test_ は鍵の不要な job、system_ は GitHub に接続する job、aws_ は AWS に接続する job の要素
*/
export function splitLanes({ lanes, added, ...run }) {
  const normal = lanes.map(lane => ({ ...lane, levels: 'exclude-system-integration', added: '', count: 0 }))
  const chosen = added
    .filter(({ lane }) => isExecuted(jobOf(lane), run))
    .map(lane => ({ ...lane, levels: 'only-system-integration' }))
  const addedIn = job => chosen.filter(({ lane }) => jobOf(lane) === job)
  const tests = [...normal, ...addedIn('tests')]
  const [github, aws] = [addedIn('github'), addedIn('aws')]
  return { '': [...tests, ...github, ...aws], 'test_': tests, 'system_': github, 'aws_': aws }
}
