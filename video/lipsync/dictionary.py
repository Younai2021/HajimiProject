"""Rebuild the offline default readings with ICU Han-Latin. No runtime ICU dependency."""
import json
import re
import shutil
import subprocess
import unicodedata
from pathlib import Path

letters = [chr(i) for i in range(0x3400, 0xa000)]
result = subprocess.check_output(
    [shutil.which("uconv") or "/opt/homebrew/opt/icu4c/bin/uconv", "-x", "Han-Latin"],
    input="\n".join(letters).encode()).decode().splitlines()
assert len(result) == len(letters)
groups = {}
for char, pron in zip(letters, result):
    base, tone = "", ""
    for c in unicodedata.normalize("NFD", pron):
        if c in "\u0304\u0301\u030c\u0300":
            tone = str(1 + "\u0304\u0301\u030c\u0300".index(c))
        elif c == "\u0308":
            base = base[:-1] + "v"
        elif c != "\u0302":
            base += c
    if re.fullmatch("[a-z]+", base):
        groups[base + tone] = groups.get(base + tone, "") + char
Path(__file__).with_name("readings.json").write_text(
    json.dumps(groups, ensure_ascii=False, sort_keys=True, indent=1) + "\n", encoding="utf8")
print(sum(map(len, groups.values())), "readings")
