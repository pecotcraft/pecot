/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { redactEnvironmentValues, redactSecrets } from '../redact.js'

testFeature('PT-ALL-INFORMATION_SECURITY')

describe('redactSecrets', () => {
  it('アクセスキー ID は、長期用と一時用のどちらも伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`AKIA` で始まる長期用と `ASIA` で始まる一時用のアクセスキー ID を含む文字列を渡した場合に、どちらも `[redacted]` に置き換わることを確認します。')
    const inputs = givenStepSync('AKIA と ASIA で始まるアクセスキー ID を含む文字列がある', () => [
      'key=AKIAIOSFODNN7EXAMPLE',
      'key=ASIAIOSFODNN7EXAMPLE',
    ])
    const results = whenStepSync('アクセスキー ID を伏せ字にする', () => inputs.map(input => redactSecrets(input)))
    thenStepSync('どちらも値が [redacted] に置き換わる', () => {
      expect(results).toEqual(['key=[redacted]', 'key=[redacted]'])
    })
  })

  it('aws_secret_access_key は、値の部分だけを伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`aws_secret_access_key = …` の形の文字列を渡した場合に、キーと `=` は残り、値だけが `[redacted]` に置き換わることを確認します。')
    const input = givenStepSync('aws_secret_access_key の値を含む文字列がある', () =>
      'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')
    const result = whenStepSync('秘密アクセスキーを伏せ字にする', () => redactSecrets(input))
    thenStepSync('キーと = を残して値だけが [redacted] に置き換わる', () => {
      expect(result).toBe('aws_secret_access_key = [redacted]')
    })
  })

  it('aws_session_token は、値の部分だけを伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`aws_session_token=…` の形の文字列を渡した場合に、キーと `=` は残り、値だけが `[redacted]` に置き換わることを確認します。')
    const input = givenStepSync('aws_session_token の値を含む文字列がある', () =>
      'aws_session_token=IQoJb3JpZ2luX2VjEXAMPLE')
    const result = whenStepSync('セッショントークンを伏せ字にする', () => redactSecrets(input))
    thenStepSync('キーと = を残して値だけが [redacted] に置き換わる', () => {
      expect(result).toBe('aws_session_token=[redacted]')
    })
  })

  it('x-amz-security-token ヘッダは、値の部分だけを伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`x-amz-security-token: …` の形の文字列を渡した場合に、ヘッダ名は残り、値だけが `[redacted]` に置き換わることを確認します。')
    const input = givenStepSync('x-amz-security-token ヘッダの値を含む文字列がある', () =>
      'x-amz-security-token: IQoJb3JpZ2luX2VjEXAMPLE')
    const result = whenStepSync('ヘッダの値を伏せ字にする', () => redactSecrets(input))
    thenStepSync('ヘッダ名を残して値だけが [redacted] に置き換わる', () => {
      expect(result).toBe('x-amz-security-token: [redacted]')
    })
  })

  it('環境変数の形の大文字のキーも、値の部分を伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`AWS_SESSION_TOKEN` と `AWS_SECRET_ACCESS_KEY` の形の文字列を渡した場合に、大文字のキーでも値だけが `[redacted]` に置き換わることを確認します。')
    // 混入元の本命は、`env` や `--debug` 相当の出力に混入する環境変数の大文字形。
    const inputs = givenStepSync('大文字のキーで値を含む文字列が 2 つある', () => [
      'AWS_SESSION_TOKEN=IQoJb3JpZ2luX2VjEXAMPLE',
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    ])
    const results = whenStepSync('大文字のキーの値を伏せ字にする', () => inputs.map(input => redactSecrets(input)))
    thenStepSync('どちらも値だけが [redacted] に置き換わる', () => {
      expect(results).toEqual(['AWS_SESSION_TOKEN=[redacted]', 'AWS_SECRET_ACCESS_KEY=[redacted]'])
    })
  })

  it('先頭が大文字のヘッダ名 X-Amz-Security-Token も、値の部分を伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`X-Amz-Security-Token: …` の形の文字列を渡した場合に、ヘッダ名の大文字と小文字を区別せず、値だけが `[redacted]` に置き換わることを確認します。')
    const input = givenStepSync('先頭が大文字のヘッダ名で値を含む文字列がある', () =>
      'X-Amz-Security-Token: IQoJb3JpZ2luX2VjEXAMPLE')
    const result = whenStepSync('ヘッダの値を伏せ字にする', () => redactSecrets(input))
    thenStepSync('ヘッダ名を残して値だけが [redacted] に置き換わる', () => {
      expect(result).toBe('X-Amz-Security-Token: [redacted]')
    })
  })

  it('JSON の文字列の中で伏せ字にしても、JSON として解析できる', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。JSON の文字列の値の中に `aws_session_token=…` を含めた場合に、閉じ引用符まで置き換えず、結果を `JSON.parse` で解析できることを確認します。')
    // 値部が閉じ引用符まで飲み込むと不正 JSON になり、後段が何も言わず行配列へ切り替わる。
    const input = givenStepSync('JSON の文字列の値に aws_session_token を含む文字列がある', () =>
      '{"note":"aws_session_token=IQoJb3JpZ2luX2VjEXAMPLE"}')
    const redacted = whenStepSync('JSON の文字列の値を伏せ字にする', () => redactSecrets(input))

    thenStepSync('閉じ引用符を残して伏せ字になり、JSON として解析できる', () => {
      expect(redacted).toBe('{"note":"aws_session_token=[redacted]"}')
      expect(JSON.parse(redacted)).toEqual({ note: 'aws_session_token=[redacted]' })
    })
  })

  it('同じ形の資格情報が複数回出現するときは、すべて伏せ字にする', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`AKIA` と `ASIA` のアクセスキー ID を 1 つの文字列へ含めた場合は、どちらも `[redacted]` に置き換わることを確認します。')
    const input = givenStepSync('アクセスキー ID を 2 つ含む文字列がある', () =>
      'AKIAIOSFODNN7EXAMPLE と ASIAIOSFODNN7EXAMPLE')
    const result = whenStepSync('複数のアクセスキー ID を伏せ字にする', () => redactSecrets(input))
    thenStepSync('どちらも [redacted] に置き換わる', () => {
      expect(result).toBe('[redacted] と [redacted]')
    })
  })

  it('資格情報を含まない JSON の出力は、変更しない', async () => {
    await explains('出力から資格情報を伏せ字にする `redactSecrets` のテストです。`UserId`、`Account`、`Arn` を含む通常の JSON 文字列を渡した場合に、入力と同じ文字列が返されることを確認します。')
    const json = givenStepSync('資格情報を含まない JSON の文字列がある', () =>
      '{"UserId":"AIDAEXAMPLE","Account":"123456789012","Arn":"arn:aws:iam::123456789012:user/dev"}')
    const result = whenStepSync('JSON を伏せ字にする処理へ渡す', () => redactSecrets(json))
    thenStepSync('入力と同じ文字列を返す', () => {
      expect(result).toBe(json)
    })
  })
})

describe('redactEnvironmentValues', () => {
  it('環境変数の値だけを伏せ字にし、名前とほかの項目は残す', async () => {
    await explains('Lambda の環境変数の値を伏せ字にする `redactEnvironmentValues` のテストです。空白のある JSON と無い JSON を渡した場合に、`Variables` の中の値だけが `[redacted]` に置き換わることを確認します。')
    const config = { FunctionName: 'f', Environment: { Variables: { A: 'secret-a', B: '' }, Error: { Message: 'message' } }, Handler: 'h' }
    const inputs = givenStepSync('環境変数が 2 つある関数の設定を、空白のある JSON と無い JSON にする', () => [
      JSON.stringify(config, undefined, 4),
      JSON.stringify(config),
    ])
    const results = whenStepSync('環境変数の値を伏せ字にする', () => inputs.map((input): unknown => JSON.parse(redactEnvironmentValues(input))))
    thenStepSync('環境変数の値だけが [redacted] に置き換わる', () => {
      const expected = { ...config, Environment: { ...config.Environment, Variables: { A: '[redacted]', B: '[redacted]' } } }
      expect(results).toEqual([expected, expected])
    })
  })

  it('値に引用符、逆斜線、波括弧があっても、値の全体を伏せ字にする', async () => {
    await explains('Lambda の環境変数の値を伏せ字にする `redactEnvironmentValues` のテストです。値に `"`、`\\`、`}` が含まれる場合に、値の途中で置き換えを終えず、JSON として解析できる結果になることを確認します。')
    const input = givenStepSync('値に引用符、逆斜線、波括弧がある関数の一覧がある', () => JSON.stringify({
      Functions: [
        { Environment: { Variables: { A: 'x"},"y":"TAIL', B: String.raw`end\\` } } },
        { Environment: { Variables: {} } },
        { Environment: { Variables: { C: '{"password":"TAIL"}' } } },
      ],
    }))
    const result = whenStepSync('環境変数の値を伏せ字にする', (): unknown => JSON.parse(redactEnvironmentValues(input)))
    thenStepSync('どの値も [redacted] に置き換わる', () => {
      expect(result).toEqual({
        Functions: [
          { Environment: { Variables: { A: '[redacted]', B: '[redacted]' } } },
          { Environment: { Variables: {} } },
          { Environment: { Variables: { C: '[redacted]' } } },
        ],
      })
    })
  })

  it('値の途中で終わる出力でも、値を残さない', async () => {
    await explains('Lambda の環境変数の値を伏せ字にする `redactEnvironmentValues` のテストです。awscli の出力は 1 MiB までしか読み込まないので、JSON が途中で終わることがあります。どの位置で終わっても、値の一部が残らないことを確認します。')
    const value = String.raw`SECRET\"SECRET`
    const text = givenStepSync('値に引用符がある関数の設定がある', () => JSON.stringify({ Environment: { Variables: { A: value, B: value } } }, undefined, 4))
    const results = whenStepSync('先頭から 1 文字ずつ長くした文字列の値を伏せ字にする', () =>
      Array.from({ length: text.length }, (_, end) => redactEnvironmentValues(text.slice(0, end))))
    thenStepSync('どの結果にも、値の文字が含まれない', () => {
      expect(results.filter(result => /[CRST]/.test(result))).toEqual([])
    })
  })

  it('文字列の値の中にある Variables の形は、置き換えない', async () => {
    await explains('Lambda の環境変数の値を伏せ字にする `redactEnvironmentValues` のテストです。関数の説明の文が `"Variables": {` を含む場合に、JSON のキーではないので、置き換えないことを確認します。')
    const input = givenStepSync('説明の文に Variables の形がある関数の設定がある', () => JSON.stringify({ Description: '"Variables": {"A": "b"}' }))
    const result = whenStepSync('環境変数の値を伏せ字にする', () => redactEnvironmentValues(input))
    thenStepSync('入力と同じ文字列になる', () => {
      expect(result).toBe(input)
    })
  })
})
