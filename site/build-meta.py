#!/usr/bin/env python3
"""Writes the reader's data files.

public/assets/translations.json  {code: [language, licence, blanks]}, from sources/<lang>/<code>/
                                 blanks: {book: 0 (no text at all) or [blank chapters]}, or null when
                                 the whole translation is blank
public/assets/notes-AOV.json     the AOV's footnotes and translator's notes for each chapter
"""
import json, pathlib, re

here = pathlib.Path(__file__).resolve().parent
meta = {}
for folder in sorted((here.parent / "sources").glob("*/*")):
    if not folder.is_dir() or folder.parent.name == "extras":
        continue
    readme = folder / "README.md"
    text = readme.read_text(encoding="utf-8") if readme.exists() else ""
    found = re.search(r"\*\*License:\*\*[ \t]*(.*)", text)
    licence = found.group(1).replace("**License**:", "").strip() if found else ""
    if licence.lower() in ("", "null"):
        licence = "Not stated"
    if licence.startswith("Proprietary"):
        licence = "Proprietary"
    meta[folder.name] = [folder.parent.name, licence]
# WEBBE is in formats/ but has no source folder.
meta.setdefault("WEBBE", ["en", "Public Domain"])


def canonical(name):
    """The reader's spelling of a book: "I Samuel" is "1 Samuel"."""
    name = re.sub(r"^(I{1,3}) ", lambda m: f"{len(m.group(1))} ", name)
    return "Revelation" if name == "Revelation of John" else name


# Some source texts have books and chapters with every verse empty. The reader hides them.
for code, entry in meta.items():
    found = sorted(here.parent.glob(f"sources/*/{code}/{code}.json")) or sorted(here.parent.glob(f"formats/json/{code}.json"))
    if not found:
        continue
    blanks, has_text = {}, False
    for book in json.loads(found[0].read_text(encoding="utf-8"))["books"]:
        empty = [c["chapter"] for c in book["chapters"] if not any(v["text"].strip() for v in c["verses"])]
        if len(empty) == len(book["chapters"]):
            blanks[canonical(book["name"])] = 0
        else:
            has_text = True
            if empty:
                blanks[canonical(book["name"])] = empty
    entry.append(blanks if has_text else None)

(here / "public/assets/translations.json").write_text(json.dumps(meta, separators=(",", ":")) + "\n")
print(len(meta), "translations")

# AOV notes. Reader footnotes come from the generated sidecar. Translator's notes are taken whole from
# the editorial markdown, because the sidecar keeps only the paragraphs that start in bold.
repo = here.parent
notes = {}
for chapter_file in sorted((repo / "afrikaans-bible/completed").glob("*/*.md")):
    slug, number = chapter_file.stem.rsplit("-", 1)
    book = " ".join(w if w == "of" else w.capitalize() for w in slug.split("-"))
    section, inside = [], False
    for line in chapter_file.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            inside = line[3:].strip().lower().startswith("translator")
        elif inside:
            section.append(line)
    notes[f"{book} {int(number)}"] = {"reader": [], "translator": "\n".join(section).strip().strip("-").strip()}

for note in json.loads((repo / "sources/af/AOV/AOV.footnotes.json").read_text(encoding="utf-8"))["footnotes"]:
    if note["type"] != "reader":
        continue
    book = re.sub(r"^(I{1,3}) ", lambda m: f"{len(m.group(1))} ", note["book"])
    entry = notes.get(f"{book} {note['chapter']}")
    if entry:
        entry["reader"].append([note["verse"], note["verse_end"], note["text"]])

(here / "public/assets/notes-AOV.json").write_text(json.dumps(notes, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print(len(notes), "AOV chapters with notes")
