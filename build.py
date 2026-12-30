"""Bundle local JS/CSS assets into a file that also opens without a server."""
from pathlib import Path
import re
from hashlib import sha256

ROOT = Path(__file__).resolve().parent
index = ROOT / 'index.html'
doc = index.read_text(encoding='utf-8')
license_text = (ROOT / 'LICENSE').read_text(encoding='utf-8').rstrip()
before, begin, tail = doc.partition('<!-- BEGIN LICENSE\n')
_, end, after = tail.partition('\nEND LICENSE -->')
if not (begin and end and license_text) or '-->' in license_text:
    raise ValueError('Check LICENSE and the license comment in index.html')
updated = before + begin + license_text + end + after
if updated != doc:
    index.write_text(updated, encoding='utf-8', newline='\n')
    doc = updated

def inline(m):
    tag = 'style' if m[1] else 'script'
    asset = (ROOT / (m[1] or m[2])).read_text(encoding='utf-8')
    assert ('</' + tag) not in asset.lower()
    return '<' + tag + '>\n' + asset + '\n</' + tag + '>'

doc = re.sub(r'<link rel="stylesheet" href="(src/[\w.-]+)">|<script src="(src/[\w.-]+)"></script>', inline, doc)
assert '"src/' not in doc
out = ROOT / '慢光实验场.html'
out.write_text(doc, encoding='utf-8', newline='\n')
print(str(out),out.stat().st_size,sha256(out.read_bytes()).hexdigest())
