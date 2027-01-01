// curl のテストダブル。URL のファイルを、製品が指定した保存先に複製する
import { pathToFileURL } from 'node:url'

import { installFakeResponses, shellQuote } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.ts'

const OPTIONS = '--fail --silent --show-error --location --retry 2 --output '

export function respondToCurl(bin: string, file: string): void {
  const pattern = `${shellQuote(OPTIONS)}*${shellQuote(` ${pathToFileURL(file).href}`)}`
  installFakeResponses(bin, 'curl', [{ pattern, body: `cp ${shellQuote(file)} "$8"` }])
}
