# 引き継ぎの確認

Step 5 で、`pecot-handoff.yml` か w-handoff の変更を確かめるときに読む。

テスト環境には引き継ぎの写しもあるので、テスト環境で PR をマージすると、親 Epic に merge-diff が付く。
直した w-handoff と `pecot-handoff.yml` は、マージの前に、テスト環境の写しを一時的に替えて動かす。

1. 写しに、作業ブランチの SHA を `pecot-src` へ checkout する step を足す
2. claude-code-action の `plugin_marketplaces` を `./pecot-src` にする。`./` で始まる値は、ローカルのマーケットプレイスとして渡る。`#<ref>` を付けた URL は受けない
3. `plugins` は `pecot-w@pecot` のままにする
4. 写しをテスト環境の `main` に入れてから、テスト環境で PR をマージし、Epic と後続の Issue のコメントと実行の結果を読む
5. 確かめの後に、写しをこのリポの `main` の中身に戻す。方法は「sandbox-ops での比較と片付け」のページの「ワークフローの写しの更新」の表の「手で更新する方法」。その後、sandbox-ops の diff でずれが 0 件であることを確かめる
