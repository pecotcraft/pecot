"""zip のファイルを、ISA-L（isal）で並列に展開する。unzip と同じ配置にする。"""

import os
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

from isal import isal_zlib

CHUNK = 1 << 22


def extract(job: tuple[str, str, int, int, int, str]) -> str:
    archive, name, offset, size, method, dest = job
    with open(archive, "rb") as source:
        source.seek(offset)
        header = source.read(30)
        name_length = int.from_bytes(header[26:28], "little")
        extra_length = int.from_bytes(header[28:30], "little")
        source.seek(offset + 30 + name_length + extra_length)
        inflater = isal_zlib.decompressobj(-15) if method == zipfile.ZIP_DEFLATED else None
        left = size
        with open(os.path.join(dest, name), "wb") as target:
            while left:
                block = source.read(min(left, CHUNK))
                left -= len(block)
                target.write(inflater.decompress(block) if inflater else block)
            if inflater:
                target.write(inflater.flush())
    return name


def main(archive: str, dest: str) -> None:
    jobs = []
    for info in zipfile.ZipFile(archive).infolist():
        path = os.path.join(dest, info.filename)
        if not os.path.realpath(path).startswith(os.path.realpath(dest) + os.sep):
            raise SystemExit(f"展開先の外を指すファイルがあります: {info.filename}")
        if info.is_dir():
            os.makedirs(path, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        jobs.append((archive, info.filename, info.header_offset, info.compress_size, info.compress_type, dest))
    jobs.sort(key=lambda job: -job[3])
    with ProcessPoolExecutor(max_workers=os.cpu_count()) as pool:
        list(pool.map(extract, jobs))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
