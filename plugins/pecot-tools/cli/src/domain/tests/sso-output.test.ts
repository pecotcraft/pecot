/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { parseSsoLoginOutput } from '../sso-output.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PT-MCP-AWS_SSO_LOGIN')

/**
実 awscli 2.36.40 の `sso login --no-browser --use-device-code` の stdout 全文
（採取日 2026-09-07）。start URL とコードだけテスト用の値へ置き換えてある。
*/
const REAL_OUTPUT = [
  'Browser will not be automatically opened.',
  'Please visit the following URL:',
  '',
  'https://example.awsapps.com/start/#/device',
  '',
  'Then enter the code:',
  '',
  'ABCD-EFGH',
  '',
  'Alternatively, you may visit the following URL which will autofill the code upon loading:',
  'https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH',
  '',
].join('\n')

/**
SSO 設定の無い profile の stderr（実採取。exit 253）。
*/
const NO_CONFIG_STDERR
  = '\naws: [ERROR]: An error occurred (Configuration): Missing the following required SSO '
    + 'configuration values: sso_start_url, sso_region. To make sure this profile is properly '
    + 'configured to use SSO, please run: aws configure sso\n'

describe('parseSsoLoginOutput', () => {
  it('実際の awscli の出力の全文から、URL、コード、自動入力用の URL を取り出す', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。`sso login --no-browser --use-device-code` の実際の出力を渡した場合に、URL とコードなど 3 つの項目が得られることを確認します。')
    const output = givenStepSync('実際の awscli の sso login の出力の全文がある', () => REAL_OUTPUT)
    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(output))
    thenStepSync('URL、コード、自動入力用の URL の 3 つを返す', () => {
      expect(result).toEqual({
        verificationUrl: 'https://example.awsapps.com/start/#/device',
        userCode: 'ABCD-EFGH',
        verificationUrlComplete: 'https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH',
      })
    })
  })

  it('verificationUrl には、末尾の自動入力用の URL ではなく、マーカー直後の URL を使う', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。出力の全文を渡した場合に、`verificationUrl` が、コードをクエリに含む自動入力用の URL でないことを確認します。')
    // autofill 行はコードをクエリに含む。取り違えると 2 つの URL の役割が入れ替わる。
    const output = givenStepSync('実際の awscli の sso login の出力の全文がある', () => REAL_OUTPUT)
    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(output))
    thenStepSync('verificationUrl として、コードをクエリに含まない URL を返す', () => {
      expect(result?.verificationUrl).not.toContain('user_code=')
    })
  })

  it('累積した出力にコードの行が含まれないときは、undefined を返す', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。子プロセスの出力が URL の行まで届いた時点の文字列を渡した場合に、確定させず `undefined` を返すことを確認します。')
    // 子プロセスの出力は chunk 単位で届く。URL だけで確定させると、コードを持たない
    // 応答を返してしまい利用者が認証を完了できない。
    const untilUrl = givenStepSync('URL の行までで、コードの行がまだ届いていない出力がある', () =>
      REAL_OUTPUT.split('\n').slice(0, 5).join('\n'))

    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(untilUrl))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('自動入力用の URL の行がまだ届いていないときは、その URL を除いて結果を確定する', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。コードの行までの出力を渡した場合に、`verificationUrl` と `userCode` だけを持つ結果を返すことを確認します。')
    // autofill 行を待つと、URL とコードが揃っているのに応答が遅れる。
    const untilCode = givenStepSync('コードの行までで、自動入力用の URL の行がまだ届いていない出力がある', () =>
      REAL_OUTPUT.split('\n').slice(0, 8).join('\n'))

    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(untilCode))
    thenStepSync('verificationUrl と userCode だけを持つ結果を返す', () => {
      expect(result).toEqual({
        verificationUrl: 'https://example.awsapps.com/start/#/device',
        userCode: 'ABCD-EFGH',
      })
    })
  })

  it('自動入力用の URL の行が後から届いたときは、再度の解析でその URL を追加する', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。コードの行までの出力では `verificationUrlComplete` が `undefined` で、自動入力用の URL の行を含む出力では、その URL が得られることを確認します。')
    const outputs = givenStepSync('コードの行までの出力と、自動入力用の URL の行まで届いた出力がある', () => {
      const lines = REAL_OUTPUT.split('\n')
      return { untilCode: lines.slice(0, 8).join('\n'), withAutofill: lines.slice(0, 11).join('\n') }
    })

    const before = whenStepSync('コードの行までの出力を解析する', () => parseSsoLoginOutput(outputs.untilCode))
    const after = whenStepSync('自動入力用の URL の行を含む出力を解析する', () => parseSsoLoginOutput(outputs.withAutofill))
    thenStepSync('前の結果には自動入力用の URL が無く、後の結果にはその URL がある', () => {
      expect(before?.verificationUrlComplete).toBeUndefined()
      expect(after?.verificationUrlComplete)
        .toBe('https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH')
    })
  })

  it('SSO の設定がないときの stderr からは、何も取り出さない', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。SSO の設定がない profile の実際の stderr を渡した場合に、`undefined` を返すことを確認します。')
    const stderr = givenStepSync('SSO の設定がない profile の stderr がある', () => NO_CONFIG_STDERR)
    const result = whenStepSync('stderr を解析する', () => parseSsoLoginOutput(stderr))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('空文字を渡すと、undefined を返す', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。空文字を渡した場合に、`undefined` を返すことを確認します。')
    const output = givenStepSync('空文字の出力がある', () => '')
    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(output))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('コードの形式に合わない行は、認証コードとして取り出さない', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。コードの行が、小文字を含む `abcd-efgh`、区切りのない `ABCDEFGH`、桁数の短い `AB-CD` の場合に、`undefined` を返すことを確認します。')
    // マーカーのみで値なし / 小文字混在 / 区切りなし、の各場合は確定させない。
    const text = givenStepSync('コードの行が小文字混在、区切りなし、桁数不足の出力がある', () => [
      'Please visit the following URL:',
      'https://example.awsapps.com/start/#/device',
      'Then enter the code:',
      'abcd-efgh',
      'ABCDEFGH',
      'AB-CD',
    ].join('\n'))

    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(text))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('案内の見出しの行がないときは、URL の行があっても、undefined を返す', async () => {
    await explains('SSO ログインの出力から認証の案内を取り出す `parseSsoLoginOutput` のテストです。`Please visit the following URL:` などの見出しを含まず、URL とコードだけを渡した場合に、`undefined` を返すことを確認します。')
    const output = givenStepSync('見出しの行がなく、URL とコードだけの出力がある', () =>
      'https://example.awsapps.com/start/#/device\nABCD-EFGH')
    const result = whenStepSync('出力を解析する', () => parseSsoLoginOutput(output))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})
