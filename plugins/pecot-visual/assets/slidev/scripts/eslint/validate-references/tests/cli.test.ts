/**
@module-tag component-integration
*/
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { attachOutput } from '../../../../../../../../tools/living-docs/src/vitest/attach.js';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, thenStepSync, whenStep } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

// 自己実行の判定は argv[1] の実体とモジュールの URL を比べる。ソースをそのまま起動して確かめる。
const ENTRY = join(import.meta.dirname, '../index.ts');
const REFS_DIR = join(import.meta.dirname, '../../_shared/tests/fixtures/deck/pages/_references');

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', ENTRY, ...args], {
    encoding: 'utf-8',
  });
  attachOutput(['validate-references', ...args].join(' '), result.status ?? result.signal ?? undefined, result.stdout, result.stderr);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('validate-references の起動', () => {
  it('--dir を渡さないと、usage を出して exit 1 で終わる', async () => {
    await explains('`validate-references` の CLI の起動のテストです。`--dir` を渡さない場合に、usage が標準エラー出力に表示され、終了コード 1 で終了することを確認します。');
    const input = givenStepSync('引数が 1 つも無い', () => []);
    const result = await whenStep('引数なしで validate-references を動かす', () => run(input));
    thenStepSync('標準エラー出力に usage を表示し、終了コード 1 で終わる', () => {
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Usage: validate-references --dir/);
      assert.equal(result.stdout, '');
    });
  });

  it('--dir に値を渡さないと、usage を出して exit 1 で終わる', async () => {
    await explains('`--dir` に値を渡さない場合に、usage が表示され、終了コード 1 で終了することを確認します。');
    const input = givenStepSync('値の無い --dir だけの引数がある', () => ['--dir']);
    const result = await whenStep('値のない --dir で validate-references を動かす', () => run(input));
    thenStepSync('usage を表示し、終了コード 1 で終わる', () => {
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Usage: validate-references --dir/);
    });
  });

  it('--include-dir に値を渡さないと、usage を出して exit 1 で終わる', async () => {
    await explains('`--include-dir` に値を渡さない場合に、例外のスタックではなく usage が表示され、終了コード 1 で終了することを確認します。');
    const input = givenStepSync('値の無い --include-dir を含む引数がある', () => ['--dir', REFS_DIR, '--include-dir']);
    const result = await whenStep('値のない --include-dir で validate-references を動かす', () => run(input));
    thenStepSync('usage だけを表示し、終了コード 1 で終わる', () => {
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^Usage: validate-references --dir .*\n$/);
      assert.equal(result.stdout, '');
    });
  });

  it('--include-dir を複数渡すと、渡した順に参照先を探す', async () => {
    await explains('`--include-dir` を 2 つ渡した場合に、2 番目のディレクトリにある `includes` の参照先が見つかり、違反が 0 件のまま、終了コード 0 で終了することを確認します。');
    const input = givenStepSync('参照先の無いディレクトリと fixture deck の references を --include-dir で渡す引数がある', () => [
      '--dir', REFS_DIR, '--include-dir', import.meta.dirname, '--include-dir', REFS_DIR,
    ]);
    const result = await whenStep('validate-references を動かす', () => run(input));
    thenStepSync('違反 0 件のまま終了コード 0 で終わる', () => {
      assert.equal(result.status, 0, result.stdout);
    });
  });

  it('--dir に fixture deck の references を渡すと、違反 0 件のまま exit 0 で終わる', async () => {
    await explains('`--dir` に fixture deck の references を渡した場合に、違反が 0 件のまま、終了コード 0 で終了することを確認します。');
    const input = givenStepSync('fixture deck の references のディレクトリを --dir で渡す引数がある', () => ['--dir', REFS_DIR]);
    const result = await whenStep('validate-references を動かす', () => run(input));
    thenStepSync('違反 0 件のまま終了コード 0 で終わる', () => {
      assert.equal(result.status, 0, result.stdout);
      assert.match(result.stdout, /0 error\(s\) found\./);
    });
  });
});
