# b-push-target.sh の後に source する。push 先の名前のブランチを、origin にも置く
git commit -q --allow-empty -m 'chore: セッションの最初の commit'
git push -q -u origin claude/project-thread-xnr2k9
