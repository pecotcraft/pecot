/**
@module-tag component-integration
*/
// awscli のテストダブルが、オプションの値ごとの fixture を選ぶことを確認する。

/* eslint-disable security/detect-non-literal-fs-filename -- 扱うのは mkdtemp の戻り値だけ */

import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { useTemporaryDirectories } from '../_helpers/temporary-directory.js'
import { useToolSession } from '../_helpers/tool-session.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const { call, installed } = useToolSession()
const temporaryDirectory = useTemporaryDirectories()

/**
既定の fixture と、`--qualifier` の値が live のときの fixture を持つテストダブルを差し込む。
*/
function installWithQualifierFixture(): void {
  const directory = temporaryDirectory('pecot-tools-fixture-option-')
  writeFileSync(path.join(directory, 'config.stdout'), JSON.stringify({ Version: '$LATEST' }))
  writeFileSync(path.join(directory, 'config@live.stdout'), JSON.stringify({ Version: '7' }))
  installed({ fixture: 'config', fixtureDir: directory, fixtureOption: '--qualifier' })
}

describe('オプションの値による fixture の選択', () => {
  it('指定したオプションの値に対応する fixture があると、その fixture の出力を返す', async () => {
    await explains('awscli のテストダブルのテストです。`--qualifier` の値に対応する fixture が存在する場合は、既定の fixture ではなく、その fixture の出力が返ることを確認します。')
    givenStepSync('既定の fixture と、値が live のときの fixture を持つテストダブルがある', () => {
      installWithQualifierFixture()
    })
    const result = await whenStep('qualifier に live を指定してツールを呼ぶ', async () => call('aws_lambda_get_function_configuration', { function_name: 'order-notifier', qualifier: 'live' }))
    thenStepSync('live の fixture の出力を返す', () => {
      expect(result.structured['Version']).toBe('7')
    })
  })

  it('指定したオプションの値に対応する fixture が無いと、既定の fixture の出力を返す', async () => {
    await explains('awscli のテストダブルのテストです。`--qualifier` の値に対応する fixture が存在しない場合は、既定の fixture の出力が返ることを確認します。')
    givenStepSync('既定の fixture と、値が live のときの fixture を持つテストダブルがある', () => {
      installWithQualifierFixture()
    })
    const result = await whenStep('qualifier に beta を指定してツールを呼ぶ', async () => call('aws_lambda_get_function_configuration', { function_name: 'order-notifier', qualifier: 'beta' }))
    thenStepSync('既定の fixture の出力を返す', () => {
      expect(result.structured['Version']).toBe('$LATEST')
    })
  })
})
