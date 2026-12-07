"""Convert the Word Up 400 workbook to the Android app's offline course data."""
import argparse
import json
import re
from pathlib import Path

from openpyxl import load_workbook


def import_units(path):
    sheet = load_workbook(path, read_only=True, data_only=True)["Word Up 400"]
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
    return units


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    args = parser.parse_args()
    assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
    data = json.dumps(import_units(args.workbook), ensure_ascii=False, indent=2)
    (assets / "words.js").write_text(f"const units = {data};\n", encoding="utf-8")
