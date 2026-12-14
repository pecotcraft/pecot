# common.sh の後に、branch を決めて source する。Issue に紐づくブランチを origin に作り、切り替えておく。eval のサンドボックスは .git を読み取り専用にし、子は切り替えられないため

git checkout -q -b "$branch"
git push -q -u origin "$branch"
