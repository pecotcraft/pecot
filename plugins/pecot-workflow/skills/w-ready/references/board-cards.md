# ボードのカードを読む

Step 1 で親の Epic・Tracker を探すときと、Step 2 で同じ内容の Issue と列を確かめるときに読む。

1. ボードの owner と番号を、pecot-workflow の `project_list` で読む
2. `projects_list` で、ボードの欄（`list_project_fields`）を読む
3. `projects_list` で、カード（`list_project_items`）を全ページ読む。`fields` には、`pecot-status`・`Status`・`pecot-lane` の欄の ID を渡す

列は、カードの `pecot-status` の値で確かめる。
