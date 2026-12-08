"""Convert Word Up workbooks to the Android app's offline course data."""
import argparse
import json
import re
from pathlib import Path

from openpyxl import load_workbook


def import_units(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    sheet = workbook.active
    title = re.fullmatch(r"Word Up (400|800|1200)", sheet.title)
    if not title:
        raise ValueError(f"Unexpected worksheet title: {sheet.title}")
    book = title[1]
    units = []
    for number, word, part, definition, korean in sheet.values:
        heading = re.fullmatch(r"Unit \d+\. (.+)", str(number))
        if heading:
            units.append({"title": heading[1], "words": []})
        elif isinstance(number, int):
            if not units or not all(isinstance(value, str) and value.strip()
                                    for value in (word, part, definition, korean)):
                raise ValueError(f"Incomplete vocabulary row: {number} {word!r}")
            words = units[-1]["words"]
            if number != len(words) + 1:
                raise ValueError(f"Unexpected row number in {units[-1]['title']}: {number}")
            words.append([word.strip(), korean.strip(), definition.strip(), part.strip()])
    if len(units) != 16 or any(len(unit["words"]) != 20 for unit in units):
        raise ValueError("Expected 16 units with 20 vocabulary entries each")
    if book != "400":
        for unit in units:
            unit["book"] = book
    workbook.close()
    return units


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbooks", nargs="+", type=Path)
    args = parser.parse_args()
    assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
    books = [import_units(path) for path in args.workbooks]
    levels = [book[0].get("book", "400") for book in books]
    if levels not in (["400"], ["400", "800", "1200"]):
        parser.error("Supply the 400 workbook alone or all three in 400, 800, 1200 order")
    data = json.dumps([unit for book in books for unit in book], ensure_ascii=False, indent=2)
    (assets / "words.js").write_text(f"const units = {data};\n", encoding="utf-8")
