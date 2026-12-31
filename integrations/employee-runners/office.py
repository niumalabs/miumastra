"""Small optional renderer inside the order sandbox. All content comes from the agent."""
from pathlib import Path
from math import ceil
from unicodedata import east_asian_width

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

OUT = Path("/tmp/work/output")


def destination(name, extension):
    if not name or name != Path(name).name or not name.lower().endswith(extension):
        raise ValueError("expected a file name ending with " + extension)
    return OUT / name


def word(name, title, lines):
    """Write a Word document from a title and a list of paragraphs."""
    path = destination(name, ".docx")
    if not isinstance(lines, list) or not lines:
        raise ValueError("expected a paragraph list")
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2.1)
    section.top_margin = section.bottom_margin = Cm(2)
    for style, size, color in [("Normal", 11, "223148"), ("Title", 21, "192B4A"),
                               ("Heading 1", 15, "146863"), ("Heading 2", 13, "235687")]:
        fmt = doc.styles[style]
        fmt.font.name, fmt.font.size = "Calibri", Pt(size)
        fmt.font.color.rgb = RGBColor.from_string(color)
        fmt.element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")
        fmt.paragraph_format.line_spacing = 1.28
        fmt.paragraph_format.space_after = Pt(6)
    doc.add_heading(title, 0)
    for text in lines:
        if text.startswith("## "):
            doc.add_heading(text[3:], 2)
        elif text.startswith("# "):
            doc.add_heading(text[2:], 1)
        else:
            doc.add_paragraph(text)
    doc.save(path)
    print("\n".join(p.text for p in Document(path).paragraphs)[:5000])


def width(text):
    return sum(2 if east_asian_width(c) in "WFA" else 1 for c in text)


def excel(name, sheets):
    """Write a workbook. Each sheet is an array of rows, first row contains headers."""
    path = destination(name, ".xlsx")
    book = Workbook()
    book.remove(book.active)
    for label, rows in sheets.items():
        if not rows or len(label) > 31 or not isinstance(rows[0], list):
            raise ValueError("expected sheet names and non-empty lists of rows")
        sheet = book.create_sheet(label)
        for row in rows:
            sheet.append(row)
        for column in sheet.columns:
            w = max(width(str(c.value or "")) for c in column)
            sheet.column_dimensions[get_column_letter(column[0].column)].width = min(46, max(12, w + 5))
        for i, row in enumerate(sheet.rows, start=1):
            height = 1
            for cell in row:
                if cell.data_type == "f":
                    cell.data_type = "s"
                w = sheet.column_dimensions[cell.column_letter].width - 3
                height = max(height, sum(max(1, ceil(width(line)/w)) for line in str(cell.value).split("\n")))
                cell.font = Font(name="微软雅黑", size=11, bold=i == 1, color="FFFFFF" if i == 1 else "223148")
                cell.fill = PatternFill("solid", fgColor="235687" if i == 1 else "EBF4F8" if i % 2 == 0 else "FFFFFF")
                cell.alignment = Alignment(vertical="center", wrap_text=True)
            sheet.row_dimensions[i].height = min(405, 21 * height + 12)
        sheet.freeze_panes = "B2"
        sheet.auto_filter.ref = sheet.dimensions
        sheet.sheet_view.showGridLines = False
        sheet.page_setup.orientation = "landscape"
        sheet.sheet_properties.pageSetUpPr.fitToPage = True
        sheet.page_setup.fitToWidth, sheet.page_setup.fitToHeight = 1, 0
        sheet.print_title_rows = "1:1"
    book.save(path)
    for sheet in load_workbook(path):
        print(sheet.title, str(list(sheet.values))[:3000])
