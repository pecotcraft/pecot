import { homedir } from 'node:os'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

function quoted(value: string): string {
  return JSON.stringify(value)
}

// クラウドのスレッドの Chromium は、HOME の NSS の DB にあるプロキシの CA で TLS を通す。eval の HOME は一時のディレクトリなので写す
defineEvalContext(/^Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する$/, (setup) => {
  const nss = path.join(homedir(), '.pki')
  setup.addScaffold('nss', `if [ -d ${quoted(nss)} ]; then cp -R ${quoted(nss)} "$HOME/"; fi\n`)
})
