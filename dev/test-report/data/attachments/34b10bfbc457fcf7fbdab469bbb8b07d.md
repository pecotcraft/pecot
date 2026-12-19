# cx 計測比較: config-measure.txt → config-measure.txt

- before: `/tmp/bats-run-EHNZJs/test/5/config-measure.txt`
- after: `/tmp/bats-run-EHNZJs/test/5/config-measure.txt`
- config: `/workspaces/base/pecot/plugins/pecot-visual/scripts/pptx-compare/tests/fixtures/cx-config.yml`

## 判定

結果: PASS（cx が減少した spec なし）

- spec 数: before 3 / after 3（両側 3 / before 固有 0 / after 固有 0）
- cx 減少: 0 件
- cx 欠測（matched 0）: 0 件
- config の spec 数: 3

## spec 別

| spec | before cx | after cx | 差 | min_cx_emu | 余裕 | matched b/a | algn/anchor/wrap |
|---|---:|---:|---:|---:|---|---|---|
| footer-note | 2286000 | 2286000 | 0 | 2286000 | +0 (0.00%) | 1/1 | 同一 (l/t/square) |
| heading-auto | 2286000 | 2286000 | 0 | 4696301 | -2410301 (-51.32%) | 1/1 | 同一 (l/t/square) |
| caption-overlay | 2286000 | 2286000 | 0 | 1714500 | +571500 (33.33%) | 1/1 | 同一 (l/t/square) |

## 片側にだけある spec

なし。

