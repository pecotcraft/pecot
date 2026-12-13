# common.sh の後に、BRANCH を決めて source する。Issue に紐づくブランチを origin に作り、切り替えておく。eval のサンドボックスは .git を読み取り専用にし、子は切り替えられないため

git checkout -q -b "$BRANCH"
git push -q -u origin "$BRANCH"
