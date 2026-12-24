// chromium-preflight.sh の本体。OS のライブラリが足りなければ入れ、ブラウザを起動できなければ落とす。
// CI と開発環境だけで使う。配布するコードは sudo を実行しない。
import { spawnSync } from 'node:child_process'

import {
  hostDependenciesDefaultDependencies,
  isMissingHostDependencies,
  missingHostPackages,
} from '../dist/infra/playwright/host-dependencies.js'
import { launchChromium } from '../dist/infra/playwright/launch.js'

async function launchFailure() {
  try {
    const browser = await launchChromium()
    await browser.close()
    return
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function runAsRoot(isRoot, arguments_) {
  const command = ['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', '-o', 'DPkg::Lock::Timeout=120', ...arguments_]
  const [file, ...rest] = isRoot ? command : ['sudo', '-n', ...command]
  return spawnSync(file, rest, { stdio: ['ignore', 'inherit', 'inherit'] }).status === 0
}

let failure = await launchFailure()
if (failure !== undefined && process.platform === 'linux' && isMissingHostDependencies(failure)) {
  const host = hostDependenciesDefaultDependencies()
  runAsRoot(host.isRoot, ['update'])
  const packages = await missingHostPackages(host)
  if (packages.length > 0 && runAsRoot(host.isRoot, ['install', '-y', '--no-install-recommends', ...packages])) {
    process.stderr.write(`added: ${packages.join(' ')}\n`)
  }
  failure = await launchFailure()
}
if (failure !== undefined) {
  process.stderr.write(`error: the browser failed to launch: ${failure}\n`)
  process.exitCode = isMissingHostDependencies(failure) ? 2 : 3
}
