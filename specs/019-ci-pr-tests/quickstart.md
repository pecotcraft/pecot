# Quickstart: PR ごとのテストとリリースを CI で確かめる

実装の後に、次の順で確かめる。workflow と ruleset の約束は [contracts/workflows.md](contracts/workflows.md) にある。

## 0. 準備（リポジトリの管理者が 1 回だけ行う）

| 手順 | 操作 |
|---|---|
| App を作る | Organization に GitHub App を作る。権限は [research.md](research.md) の R6 の表のとおり。pecotcraft/pecot にだけ入れる |
| 変数 | リポジトリの変数（Repository variables）`PECOT_RELEASE_APP_CLIENT_ID` に App の client id を置く。job の `if` で読むため、Environment の変数では空になり、2 つの job が skipped になる |
| Environment `release` | 作る。必須レビュアーにリリース担当者を入れ、deployment branch を `main` だけにする。起動者が承認者を兼ねるなら、「Prevent self-review」は切る |
| Environment `release-plan` | 作る。承認者は置かず、deployment branch を `main` だけにする |
| 秘密を置く | Environment の secret に、秘密鍵を `PECOT_RELEASE_APP_PRIVATE_KEY` で置く。Dependabot secrets には、App `pecot-dependabot-update` の client id を `PECOT_DEPENDABOT_UPDATE_APP_CLIENT_ID`、秘密鍵を `PECOT_DEPENDABOT_UPDATE_APP_PRIVATE_KEY` で置く。`dependabot-commit.yml` が dependabot の run で読むため |
| merge の方式 | リポジトリの設定で merge commit と rebase merge を切り、squash だけにする。merge commit では、元の commit の件名に `(#N)` が無く、リリースが止まるため |
| auto-merge | リポジトリの設定で Allow auto-merge を有効にする |
| イメージ | `devcontainer-image.yml` を手で 1 回起動し、GHCR のパッケージを public にする |
| ruleset | `gh api -X PUT repos/pecotcraft/pecot/rulesets/26538811 --input .github/rulesets/main.json` で適用する。bypass の App の id（`pecot-release` の 5676665）は JSON に入っている。適用後は `gh api repos/pecotcraft/pecot/rulesets/26538811` で規則を確かめる |

ruleset は最後に入れる。先に入れると、ruleset を入れる PR 自身が必須チェックを待って止まる。

## 1. PR の検証（US1）

| 確かめ方 | 期待 |
|---|---|
| pecot-tools の `cli/src` だけを変えた PR を開く | 変えたプラグインの `tests (<project>:<target>)` の job だけができ、`ci-result` が成功する |
| README だけを変えた PR を開く | `lanes` の count が 0 で `tests` の job が skipped になり、`ci-result` が `tests: 0 レーン (skipped)` を出して成功する |
| pecot-tools のテストを 1 件わざと落とした PR を開く | `ci-result` が失敗する。失敗したレーン名は、`ci-result` のログ（`tests (<lane>): failure`）と、そのレーンの `tests` の job の Summary に出る |
| 同じ PR に続けて 2 回 push する | 1 回目の run が cancel になる |
| PR をマージした後と、リリースの後の `main` | merge queue の run と `main` の push の run で `ci.yml` が動き、成功する |
| `.devcontainer/devcontainer.json` の版を変えた PR を開く | `.githooks/ci/dev-container.sh tag` が出す key と、job が GHCR から pull するか build した `def-<key>` が一致する。tag が無いときだけ job ごとに build する |

## 2. 手元のフック（US3）

```bash
time git push   # pre-push は秒単位で終わり、テストは動かない
pre-commit run --hook-stage manual nx-affected-tests --from-ref origin/main --to-ref HEAD   # 手で動かす
```

`.githooks/README.md` の役割の表と `.pre-commit-config.yaml` を照らし合わせ、表に無い hook が無いことを確かめる。
`.githooks/` の各ディレクトリの中身が、`.pre-commit-config.yaml` の stage と一致することも確かめる。
`grep -rn PECOT_BRAND_TERMS_FILE .` が specs の過去の記述にしか当たらないことも確かめる。

## 3. 自動マージ（US2）

| 確かめ方 | 期待 |
|---|---|
| dependabot の patch の PR が来るのを待つ（`@dependabot recreate` でも可） | 検証が通ると merge queue に入り、マージされる |
| dependabot の major の PR | 検証が通っても残る |
| 人の PR | 検証が通っても自動ではマージされない |

## 4. リリース（US4）

1. `pecot-tools` の実行時の依存を上げた dependabot の PR に、本文が `[dependabot skip]` の commit が付く。
   その commit が runtime-lock と version plan を足す。
   plan のファイル名は `<PR 番号>-dependabot-deps.md` である。
   2 つ以上の group に当たるときは `<PR 番号>-dependabot-deps-<group>.md` になる
2. その PR がマージされた状態で `release.yml` を起動する。artifact `release-plan` の `nx.log` に、pecot-tools の patch の bump と CHANGELOG の案が出る
3. Environment の承認をすると `release` が動き、release commit・tag・Release・npm の publish がそろう
4. pecot-tools の CHANGELOG に「`名前` を 旧版 から 新版 に更新。」の行があり、末尾に PR へのリンクが付く
5. 手元から push せず、読み取りで確かめる。
   - ruleset は `gh api repos/pecotcraft/pecot/rulesets/26538811` で読む。
     bypass が release の App だけで、enforcement が active であればよい。
   - main の履歴は `gh api "repos/pecotcraft/pecot/activity?ref=refs/heads/main"` で読む。
     人の `push`・`force_push` が無ければよい。

## 5. 文書（US5）

CLAUDE.md の「テスト・lint の実行」「リリース」の節を読み、手元で全量を動かす指示と `base/pecot` でリリースする指示が残っていないことを確かめる。
