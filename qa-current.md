## 今の形（Spec Kit と同じ 1 行）

- Q: 計画の節の見出しを、どの形にしますか → A: 節ごとに h2 を置く（利用者がカードで選択）
- Q: 見出しの後ろに `—` の要約を付けますか → A: 付けない。見出しは `## Story`・`## Rules`・`## Approach`・`## Questions`・`## Verification` の名前だけにする（利用者の指示）
- Q: 合意したシナリオを、どこに残しますか → A: すべて Gherkin の `.feature` に残し、判断の入る Example は `@e2e @eval` にする（#1139 で利用者がカードで選択）
- Q: 計画の Questions の節を、どの形にしますか → A: 解消した質問と答えだけを、Spec Kit の clarify と同じ `- Q: → A:` の 1 行で書く（利用者がカードで選択と指示）
- Q: 計画の Questions に前提の項目を置きますか → A: 置かない。事実は Approach に書く（利用者がカードで選択）
- Q: Approach に変更するファイルの一覧を書きますか → A: 書かない。ファイルは PR で見る（利用者の指示）
- Q: Questions の書き方を、issue_comment_check で止めますか → A: 止めない。書き方の検証は減らしていく（利用者の指示）
