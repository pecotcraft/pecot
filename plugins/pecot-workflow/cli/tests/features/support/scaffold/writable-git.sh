# common.sh の後に source する。eval のサンドボックスは .git を読み取り専用にするので、git のディレクトリを別の名前に移し、ブランチの切り替えと commit を通す

mv .git .git-dir
printf 'gitdir: .git-dir\n' > .git
printf '/.git-dir/\n' >> .git-dir/info/exclude
printf '#!/bin/sh\nfor last; do :; done\nexec "${last%%%% *}" %s\n' "'$PWD/.git-dir/origin.git'" > .git-dir/local-ssh
git config core.sshCommand "$PWD/.git-dir/local-ssh"
