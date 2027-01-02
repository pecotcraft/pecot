/**
@module-tag component
*/
// toPosixPath の変換規則 (#1094)。env は基本的に引数で渡し、既定引数のルートを見る 1 件だけ vi.stubEnv + afterEach(vi.unstubAllEnvs) で隔離する。
// process.env を直接汚すと、同一プロセスで動く他のテスト (contract / 各ツール) の mount root まで動かしうる。

import { afterEach, describe, expect, it, vi } from 'vitest'

import { toPosixPath } from '../windows-path.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

/**
WSL 実機で実行しても `/mnt` を掴まないよう、既定と違う合成パスを注入する。
*/
const TEST_ENV = { PECOTV_WSL_MOUNT_ROOT: '/pecotv-mount', WSL_DISTRO_NAME: 'Ubuntu-24.04' }

describe('toPosixPath', () => {
  it('バックスラッシュで書いたドライブレターのパスは、マウントルートの配下のパスに変換する', async () => {
    await explains('Windows 形式のパスを WSL のパスに変換する `toPosixPath` のテストです。`C:\\Users\\alice\\deck` のように、バックスラッシュで書いたパスが、`/pecotv-mount/c/Users/alice/deck` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('バックスラッシュのドライブレターのパスを変換する', () => toPosixPath(String.raw`C:\Users\alice\deck`, environment))
    thenStepSync('マウントルート配下のパスになる', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/pecotv-mount/c/Users/alice/deck' })
    })
  })

  it('スラッシュで書いたドライブレターのパスも、同じように変換する', async () => {
    await explains('`C:/Users/alice/deck` のように、スラッシュで書いたドライブレターのパスを渡した場合のテストです。バックスラッシュで書いた場合と同じく、`/pecotv-mount/c/Users/alice/deck` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('スラッシュのドライブレターのパスを変換する', () => toPosixPath('C:/Users/alice/deck', environment))
    thenStepSync('バックスラッシュと同じ変換結果になる', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/pecotv-mount/c/Users/alice/deck' })
    })
  })

  it('ドライブレターは小文字に変換する', async () => {
    await explains('大文字と小文字のドライブレター（`D:` と `d:`）を渡した場合のテストです。どちらもマウント先のディレクトリ名と同じ小文字の `d` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('大文字と小文字のドライブレターのパスを変換する', () => ({
      upper: toPosixPath(String.raw`D:\work`, environment),
      lower: toPosixPath(String.raw`d:\work`, environment),
    }))
    thenStepSync('どちらも小文字の d になる', () => {
      expect(conversions.upper).toEqual({ kind: 'converted', path: '/pecotv-mount/d/work' })
      expect(conversions.lower).toEqual({ kind: 'converted', path: '/pecotv-mount/d/work' })
    })
  })

  it('ドライブ直下のパスと、末尾の区切り文字を保つ', async () => {
    await explains('`C:\\` と `C:\\work\\` を渡した場合のテストです。ドライブ直下のパスと、末尾の区切り文字（`/`）が、変換後も保たれることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('ドライブ直下と末尾に区切りのあるパスを変換する', () => ({
      root: toPosixPath('C:\\', environment),
      trailing: toPosixPath('C:\\work\\', environment),
    }))
    thenStepSync('末尾の / が保たれる', () => {
      expect(conversions.root).toEqual({ kind: 'converted', path: '/pecotv-mount/c/' })
      expect(conversions.trailing).toEqual({ kind: 'converted', path: '/pecotv-mount/c/work/' })
    })
  })

  it('`..` と連続した区切り文字を正規化し、マウントルートの外へも出られる', async () => {
    await explains('`..` や連続した区切り文字を含むパスを渡した場合のテストです。パスが正規化され、`..` がマウントルートの外まで遡る場合も拒否されず、`/etc/passwd` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('.. と連続した区切りを含むパスを変換する', () => ({
      parent: toPosixPath(String.raw`C:\work\..\deck`, environment),
      doubled: toPosixPath(String.raw`C:\\work\\deck`, environment),
      escaping: toPosixPath(String.raw`C:\..\..\..\etc\passwd`, environment),
    }))
    thenStepSync('パスが正規化され、マウントルートの外へ出るパスも変換される', () => {
      expect(conversions.parent).toEqual({ kind: 'converted', path: '/pecotv-mount/c/deck' })
      expect(conversions.doubled).toEqual({ kind: 'converted', path: '/pecotv-mount/c/work/deck' })
      // サンドボックス境界ではないので mount root の外へ抜ける入力も拒否しない。
      expect(conversions.escaping).toEqual({ kind: 'converted', path: '/etc/passwd' })
    })
  })

  it('自分のディストリビューションを指す UNC パスは、WSL 内の絶対パスに変換する', async () => {
    await explains('`\\\\wsl$\\` と `\\\\wsl.localhost\\` で始まる、自分のディストリビューションを指す UNC パスを渡した場合のテストです。どちらも `/home/alice/deck` のような WSL 内の絶対パスに変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('wsl$ と wsl.localhost の UNC パスを変換する', () => ({
      dollar: toPosixPath(String.raw`\\wsl$\Ubuntu-24.04\home\alice\deck`, environment),
      localhost: toPosixPath(String.raw`\\wsl.localhost\Ubuntu-24.04\home\alice\deck`, environment),
    }))
    thenStepSync('どちらも WSL 内の絶対パスになる', () => {
      expect(conversions.dollar).toEqual({ kind: 'converted', path: '/home/alice/deck' })
      expect(conversions.localhost).toEqual({ kind: 'converted', path: '/home/alice/deck' })
    })
  })

  it('UNC パスのディストリビューション名は、大文字と小文字を区別せずに比較する', async () => {
    await explains('ディストリビューション名を小文字で書いた UNC パスを渡した場合のテストです。大文字と小文字を区別せずに一致と判定され、`/home/alice` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('小文字のディストリビューション名の UNC パスを変換する', () => toPosixPath(String.raw`\\wsl.localhost\ubuntu-24.04\home\alice`, environment))
    thenStepSync('一致と判定され、/home/alice に変換される', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/home/alice' })
    })
  })

  it('UNC パスのホスト名（wsl$ と wsl.localhost）も、大文字と小文字を区別しない', async () => {
    await explains('ホスト名を大文字で書いた UNC パス（`\\\\WSL$\\` と `\\\\WSL.LOCALHOST\\`）を渡した場合のテストです。どちらも `/home/alice` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    // Windows のホスト名は大文字小文字を区別しない。distro 名の一致確認 (toLowerCase) と
    // 非対称にならないよう、接頭辞の一致も case-insensitive にする。
    const conversions = whenStepSync('大文字のホスト名の UNC パスを変換する', () => ({
      dollar: toPosixPath(String.raw`\\WSL$\Ubuntu-24.04\home\alice`, environment),
      localhost: toPosixPath(String.raw`\\WSL.LOCALHOST\Ubuntu-24.04\home\alice`, environment),
    }))
    thenStepSync('どちらも /home/alice になる', () => {
      expect(conversions.dollar).toEqual({ kind: 'converted', path: '/home/alice' })
      expect(conversions.localhost).toEqual({ kind: 'converted', path: '/home/alice' })
    })
  })

  it('ディストリビューション名の後ろの区切り文字が混在していても、変換できる', async () => {
    await explains('ディストリビューション名の後ろだけスラッシュで書いた UNC パスを渡した場合のテストです。ディストリビューション名に後続のパスが含まれず、`/home/alice` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    // ドライブレター形式は `[/\\]` で両区切りを受理している。
    // distro 名の後ろだけバックスラッシュ限定だと、混在表記で巻き込みが起きる。
    // 例は `\\wsl.localhost\Ubuntu-24.04/home/alice` で、distro 名に `/home/alice` まで含まれてしまう。
    const conversion = whenStepSync('区切りが混在した UNC パスを変換する', () => toPosixPath(String.raw`\\wsl.localhost\Ubuntu-24.04/home/alice`, environment))
    thenStepSync('ディストリビューション名に後続が含まれず /home/alice になる', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/home/alice' })
    })
  })

  it('スラッシュで書いた WSL の UNC パスも、バックスラッシュで書いた場合と同じように変換する', async () => {
    await explains('`//wsl.localhost/` と `//wsl$/` で始まる UNC パスを渡した場合のテストです。バックスラッシュで書いた場合と同じく、`/home/alice` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('スラッシュで書いた wsl.localhost と wsl$ の UNC パスを変換する', () => ({
      localhost: toPosixPath('//wsl.localhost/Ubuntu-24.04/home/alice', environment),
      dollar: toPosixPath('//wsl$/Ubuntu-24.04/home/alice', environment),
    }))
    thenStepSync('どちらも /home/alice になる', () => {
      expect(conversions.localhost).toEqual({ kind: 'converted', path: '/home/alice' })
      expect(conversions.dollar).toEqual({ kind: 'converted', path: '/home/alice' })
    })
  })

  it('スラッシュで書いた WSL 以外の UNC パスも、変換できないものとして扱う', async () => {
    await explains('WSL 以外のサーバーを指す UNC パス（`//fileserver/share/deck`）を渡した場合のテストです。変換できない（`unsupported`）と判定され、その理由に `UNC` が含まれることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('WSL 以外のサーバを指すスラッシュの UNC パスを変換する', () => toPosixPath('//fileserver/share/deck', environment))

    thenStepSync('unsupported で理由に UNC が含まれる', () => {
      expect(conversion.kind).toBe('unsupported')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain('UNC')
    })
  })

  it('ディストリビューションのルートだけを指す UNC パスは、/ に変換する', async () => {
    await explains('ディストリビューション名だけの UNC パス（`\\\\wsl$\\Ubuntu-24.04`）を渡した場合のテストです。`/` に変換されることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('ディストリビューション名だけの UNC パスを変換する', () => toPosixPath(String.raw`\\wsl$\Ubuntu-24.04`, environment))
    thenStepSync('/ になる', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/' })
    })
  })

  it('ほかのディストリビューションを指す UNC パスは、理由を付けて変換できないものとして扱う', async () => {
    await explains('自分とは別のディストリビューション（`Debian`）を指す UNC パスを渡した場合のテストです。変換できない（`unsupported`）と判定され、その理由に自分のディストリビューション名と `Debian` が含まれることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('別のディストリビューションを指す UNC パスを変換する', () => toPosixPath(String.raw`\\wsl.localhost\Debian\home\alice`, environment))

    thenStepSync('unsupported で理由に両方のディストリビューション名が含まれる', () => {
      expect(conversion.kind).toBe('unsupported')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain('Ubuntu-24.04')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain('Debian')
    })
  })

  it('WSL_DISTRO_NAME が設定されていない場合は、UNC パスを変換できないものとして扱う', async () => {
    await explains('環境変数 `WSL_DISTRO_NAME` を設定していない状態で、UNC パスを渡した場合のテストです。変換できない（`unsupported`）と判定され、その理由に `unset` が含まれることを確認します。')
    const environment = givenStepSync('WSL_DISTRO_NAME を設定していない環境がある', () => ({ PECOTV_WSL_MOUNT_ROOT: '/pecotv-mount' }))
    const conversion = whenStepSync('UNC パスを変換する', () => toPosixPath(String.raw`\\wsl$\Ubuntu-24.04\home`, environment))

    thenStepSync('unsupported で理由に unset が含まれる', () => {
      expect(conversion.kind).toBe('unsupported')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain('unset')
    })
  })

  it('ドライブ相対のパスは、変換できないものとして扱う', async () => {
    await explains('`C:relative\\deck` のような、ドライブ相対のパスを渡した場合のテストです。変換できない（`unsupported`）と判定され、その理由に渡したパスが含まれることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('ドライブ相対のパスを変換する', () => toPosixPath(String.raw`C:relative\deck`, environment))

    thenStepSync('unsupported で理由に渡したパスが含まれる', () => {
      expect(conversion.kind).toBe('unsupported')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain(String.raw`C:relative\deck`)
    })
  })

  it('WSL 以外の UNC パスは、変換できないものとして扱う', async () => {
    await explains('WSL 以外のサーバーを指す UNC パス（`\\\\fileserver\\share\\deck`）を渡した場合のテストです。変換できない（`unsupported`）と判定され、その理由に `UNC` が含まれることを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('WSL 以外のサーバを指す UNC パスを変換する', () => toPosixPath(String.raw`\\fileserver\share\deck`, environment))

    thenStepSync('unsupported で理由に UNC が含まれる', () => {
      expect(conversion.kind).toBe('unsupported')
      expect(conversion.kind === 'unsupported' ? conversion.reason : '').toContain('UNC')
    })
  })

  it('POSIX の絶対パスは、変換しない', async () => {
    await explains('`/home/alice/deck` のような POSIX の絶対パスを渡した場合のテストです。変換せずに、`unchanged` を返すことを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversion = whenStepSync('POSIX の絶対パスを変換する', () => toPosixPath('/home/alice/deck', environment))
    thenStepSync('unchanged になる', () => {
      expect(conversion).toEqual({ kind: 'unchanged' })
    })
  })

  it('相対パスは、変換しない', async () => {
    await explains('`deck/slides.md` や `./deck`、ルート相対の Windows 形式のパスを渡した場合のテストです。ドライブが決まらないため変換せず、すべて `unchanged` を返すことを確認します。')
    const environment = givenStepSync('WSL のマウントルートとディストリビューション名を設定した環境がある', () => TEST_ENV)
    const conversions = whenStepSync('相対パスとルート相対の Windows 形式のパスを変換する', () => ({
      relative: toPosixPath('deck/slides.md', environment),
      dotted: toPosixPath('./deck', environment),
      rootRelative: toPosixPath(String.raw`\deck\slides.md`, environment),
    }))
    thenStepSync('すべて unchanged になる', () => {
      expect(conversions.relative).toEqual({ kind: 'unchanged' })
      expect(conversions.dotted).toEqual({ kind: 'unchanged' })
      // ルート相対の Windows 表記もドライブが決まらないため変換しない。
      expect(conversions.rootRelative).toEqual({ kind: 'unchanged' })
    })
  })

  it('PECOTV_WSL_MOUNT_ROOT が設定されていない、空、または絶対パスでない場合は、/mnt をマウントルートにする', async () => {
    await explains('環境変数 `PECOTV_WSL_MOUNT_ROOT` が、未設定、空、相対パスのいずれかである場合のテストです。どの場合も、マウントルートが `/mnt` になり、`/mnt/c/work` に変換されることを確認します。')
    const environments = givenStepSync('マウントルートが未設定・空・相対の 3 つの環境がある', () => ({
      unset: { WSL_DISTRO_NAME: 'Ubuntu' },
      empty: { PECOTV_WSL_MOUNT_ROOT: '' },
      relative: { PECOTV_WSL_MOUNT_ROOT: 'relative/mnt' },
    }))
    const conversions = whenStepSync('それぞれの環境でドライブレターのパスを変換する', () => ({
      unset: toPosixPath(String.raw`C:\work`, environments.unset),
      empty: toPosixPath(String.raw`C:\work`, environments.empty),
      relative: toPosixPath(String.raw`C:\work`, environments.relative),
    }))
    thenStepSync('どれも /mnt 配下になる', () => {
      expect(conversions.unset).toEqual({ kind: 'converted', path: '/mnt/c/work' })
      expect(conversions.empty).toEqual({ kind: 'converted', path: '/mnt/c/work' })
      expect(conversions.relative).toEqual({ kind: 'converted', path: '/mnt/c/work' })
    })
  })

  it('PECOTV_WSL_MOUNT_ROOT の末尾の区切り文字は、正規化して取り除く', async () => {
    await explains('環境変数 `PECOTV_WSL_MOUNT_ROOT` の末尾に `/` が付いている場合のテストです。区切り文字が重複せず、`/pecotv-mount/c/work` に変換されることを確認します。')
    const environment = givenStepSync('末尾に / の付いたマウントルートを設定した環境がある', () => ({ PECOTV_WSL_MOUNT_ROOT: '/pecotv-mount/' }))
    const conversion = whenStepSync('ドライブレターのパスを変換する', () => toPosixPath(String.raw`C:\work`, environment))
    thenStepSync('区切りが重複しない', () => {
      expect(conversion).toEqual({ kind: 'converted', path: '/pecotv-mount/c/work' })
    })
  })

  describe('env 省略時', () => {
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('第 2 引数を省略した場合は、現在の環境変数を使う', async () => {
      await explains('`toPosixPath` の第 2 引数（環境変数）を省略した場合のテストです。`PECOTV_WSL_MOUNT_ROOT` に設定した値が、変換後のパスのマウントルートとして使われることを確認します。')
      // 既定引数 (第 2 引数省略) のルートそのものを確認する。stub した値が変換後パスへ
      // そのまま出ることを見て、既定引数がテスト用の値の {} 等で通っていないことを保証する。
      givenStepSync('マウントルートを環境変数に設定してある', () => {
        vi.stubEnv('PECOTV_WSL_MOUNT_ROOT', '/pecotv-mount-environment-default')
      })

      const conversion = whenStepSync('第 2 引数を省略してパスを変換する', () => toPosixPath(String.raw`C:\work`))

      thenStepSync('環境変数のマウントルートが使われる', () => {
        expect(conversion).toEqual({ kind: 'converted', path: '/pecotv-mount-environment-default/c/work' })
      })
    })
  })
})
