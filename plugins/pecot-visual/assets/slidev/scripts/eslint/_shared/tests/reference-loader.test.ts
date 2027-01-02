/**
@module-tag component-integration
*/
import { afterEach, beforeEach, describe, it } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { clearCache, getLayoutProps, loadLayoutReference } from '../lib/reference-loader.ts';
import { explains } from '../../../../../../../../tools/living-docs/src/vitest/explains.js';
import { testFeature } from '../../../../../../../../tools/living-docs/src/vitest/test-feature.js';
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../../../../../tools/living-docs/src/vitest/step.js';

testFeature('PV-MCP-SLIDE_LINT');

let root: string;
let project: string;
let theme: string;

beforeEach(() => {
  clearCache();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'reference-loader-'));
  project = path.join(root, 'talk');
  theme = path.join(root, 'theme');
  fs.mkdirSync(project);
  fs.mkdirSync(theme);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const write = (dir: string, name: string, body: string): void => {
  fs.writeFileSync(path.join(dir, `${name}.yaml`), body, 'utf-8');
};

describe('loadLayoutReference（ディレクトリの配列）', () => {
  it('同じ名前の reference が複数のディレクトリにあると、先頭のディレクトリのものを返す', async () => {
    await explains('reference を探す `loadLayoutReference` のテストです。同じ名前の reference が複数のディレクトリにある場合は、配列の先頭のものが返ることを確認します。');
    givenStepSync('同じ名前の reference が 2 つのディレクトリにある', () => {
      write(project, 'cover', 'layout: talk\n');
      write(theme, 'cover', 'layout: theme\n');
    });
    const { projectFirst, themeFirst } = whenStepSync('ディレクトリの順を変えて reference を探す', () => ({
      projectFirst: loadLayoutReference([project, theme], 'cover'),
      themeFirst: loadLayoutReference([theme, project], 'cover'),
    }));
    thenStepSync('先頭のディレクトリのものを返す', () => {
      assert.equal(projectFirst?.layout, 'talk');
      assert.equal(themeFirst?.layout, 'theme');
    });
  });

  it('先のディレクトリに reference が無いと、後のディレクトリで探す', async () => {
    await explains('先のディレクトリに reference が存在しない場合は、後のディレクトリで探して見つかることを確認します。');
    givenStepSync('後のディレクトリだけに reference がある', () => {
      write(theme, 'cover', 'layout: theme\n');
    });
    const reference = whenStepSync('2 つのディレクトリから reference を探す', () => loadLayoutReference([project, theme], 'cover'));
    thenStepSync('後のディレクトリのものを返す', () => {
      assert.equal(reference?.layout, 'theme');
    });
  });

  it('どのディレクトリにも reference が無いか、ディレクトリの配列が空だと、null を返す', async () => {
    await explains('どのディレクトリにも reference が存在しない場合や、ディレクトリの配列が空の場合に、`null` が返ることを確認します。');
    const { dirs } = givenStepSync('reference がどのディレクトリにも無い', () => ({ dirs: [project, theme] }));
    const { found, foundInEmpty } = whenStepSync('ディレクトリの配列と空の配列で reference を探す', () => ({
      found: loadLayoutReference(dirs, 'cover'),
      foundInEmpty: loadLayoutReference([], 'cover'),
    }));
    thenStepSync('どちらも null を返す', () => {
      assert.equal(found, null);
      assert.equal(foundInEmpty, null);
    });
  });
});

describe('getLayoutProps（includes の解決も配列順）', () => {
  it('同じ名前の共有 YAML が複数のディレクトリにあると、配列の順で最初に見つかったものを includes に使う', async () => {
    await explains('`includes` を解決する `getLayoutProps` のテストです。同じ名前の共有 YAML が複数のディレクトリにある場合は、配列の順で最初のものが使われることを確認します。');
    const { reference } = givenStepSync('同じ名前の共有 YAML が 2 つのディレクトリにある', () => {
      write(project, '_common', 'props:\n  fromProject: {}\n');
      write(theme, '_common', 'props:\n  fromTheme: {}\n');
      const reference = { includes: ['_common'], props: { own: {} } };
      return { reference };
    });
    const { projectFirst, themeFirst } = whenStepSync('ディレクトリの順を変えて props を取る', () => ({
      projectFirst: getLayoutProps(reference, [project, theme]),
      themeFirst: getLayoutProps(reference, [theme, project]),
    }));
    thenStepSync('配列の順で最初に見つかった共有 YAML の props を使う', () => {
      assert.deepEqual(projectFirst, ['fromProject', 'own']);
      assert.deepEqual(themeFirst, ['fromTheme', 'own']);
    });
  });

  it('ディレクトリを渡さないと、includes を無視する', async () => {
    await explains('ディレクトリを渡さない場合に、`includes` が無視され、レイアウト自身の `props` だけが返ることを確認します。');
    const reference = givenStepSync('includes を持つ reference がある', () => ({ includes: ['_common'], props: { own: {} } }));
    const props = whenStepSync('ディレクトリを渡さずに props を取る', () => getLayoutProps(reference));
    thenStepSync('自身の props だけを返す', () => {
      assert.deepEqual(props, ['own']);
    });
  });
});
