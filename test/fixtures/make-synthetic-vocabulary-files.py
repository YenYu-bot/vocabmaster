"""Optional parser QA fixtures; contains only original three vocabulary pairs.
Run: python test/fixtures/make-synthetic-vocabulary-files.py /tmp/material-parser
Requires python-docx and headless LibreOffice. CDN bytes must be supplied
separately (exact hashes from modules/vocab-file-readers.js).
"""
import pathlib, subprocess, sys
from docx import Document
from docx.oxml.ns import qn
from docx.shared import Pt
out = pathlib.Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
doc = Document()
doc.add_paragraph("Unit 1")
table = doc.add_table(rows=0, cols=3)
table.style = "Table Grid"
for i, (zh, en) in enumerate([("蘋果", "apple"), ("香蕉", "banana"), ("橘子", "orange")], 1):
    for cell, text in zip(table.add_row().cells, [str(i), zh, en]):
        run = cell.paragraphs[0].add_run(text)
        run.font.name = "Noto Sans CJK TC"
        run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Noto Sans CJK TC")
        run.font.size = Pt(14)
source = out / "fixture.docx"
doc.save(source)
for fmt in ("doc:MS Word 97", "pdf"):
    subprocess.run(["soffice", "-env:UserInstallation=" + (out / "lo").as_uri(), "--headless", "--convert-to", fmt, "--outdir", str(out), str(source)], check=True, timeout=30)
