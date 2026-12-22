"""WN-LMF の XML（omw-ja）から、動詞の見出しと語義の索引を JSON に書き出す。

使い方: python3 -I wordnet-index.py <WN-LMF の XML> <出力の JSON>
"""

import json
import sys
import xml.etree.ElementTree as ET


def build_index(source: str) -> dict:
    root = ET.parse(source).getroot()
    senses: dict[str, list[str]] = {}
    # Synset の members は Sense の ID なので、Sense の ID から見出しを引けるようにする
    sense_forms: dict[str, str] = {}
    for entry in root.iter("LexicalEntry"):
        lemma = entry.find("Lemma")
        if lemma is None:
            continue
        form = lemma.get("writtenForm", "")
        for sense in entry.iter("Sense"):
            sense_forms[sense.get("id", "")] = form
        if lemma.get("partOfSpeech") != "v":
            continue
        synset_ids = senses.setdefault(form, [])
        for sense in entry.iter("Sense"):
            synset_id = sense.get("synset", "")
            if synset_id not in synset_ids:
                synset_ids.append(synset_id)

    referenced = {synset_id for synset_ids in senses.values() for synset_id in synset_ids}
    synsets: dict[str, dict] = {}
    for synset in root.iter("Synset"):
        synset_id = synset.get("id", "")
        if synset_id not in referenced:
            continue
        # omw-ja は英語の定義を「;」で分けて訳し、Definition を複数持つ Synset がある（動詞の約 1 割）
        definition = "; ".join(element.text or "" for element in synset.findall("Definition"))
        lemmas: list[str] = []
        for member in synset.get("members", "").split():
            form = sense_forms.get(member)
            if form is not None and form not in lemmas:
                lemmas.append(form)
        synsets[synset_id] = {"definition": definition, "lemmas": lemmas}
    return {"senses": senses, "synsets": synsets}


def main() -> None:
    if len(sys.argv) != 3:
        print("error: usage: wordnet-index.py <WN-LMF XML> <output JSON>", file=sys.stderr)
        sys.exit(2)
    index = build_index(sys.argv[1])
    with open(sys.argv[2], "w", encoding="utf-8") as output:
        json.dump(index, output, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
