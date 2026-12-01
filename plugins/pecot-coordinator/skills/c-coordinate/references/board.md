# リポとボード

| 値 | 読む場所 |
|---|---|
| リポ | claude.ai のプロジェクトにつないだリポ |
| ボード | 各リポの既定のブランチの `.pecot/config/projects/*.json` のうち、`repositories` にそのリポを含むものすべて。`owner` と `project.number` を読む |

- 割り振るのは、該当する設定の JSON と `.github/workflows/pecot-github-ops.yml` があるリポの Issue だけ。直し方は [準備の確認](setup.md) にある
- つないだリポが無ければ、プロジェクトの設定でリポをつなぐよう利用者に頼む
