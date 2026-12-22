"""
Write a quotation to .xlsx, laid out like the PDF and live:

  * T. Price is =Qty*U.Price, the total is =SUM(...), so any price you
    change re-totals itself.
  * A price that is not settled yet is an empty yellow cell.  Type the
    number in and that line joins the total on its own.
  * One page wide on A4 portrait, so File > Print gives the same sheet.
"""

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

THIN = Side(style="thin", color="000000")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)

RED = Font(name="Arial", size=9, bold=True, color="FF0000")
HDR = Font(name="Arial", size=9, bold=True)
SMALL = Font(name="Arial", size=7, bold=True)
DESC = Font(name="Calibri", size=10, bold=True)
BODY = Font(name="Arial", size=9, bold=True)
TITLE = Font(name="Arial", size=10, bold=True, underline="single")
INTRO = Font(name="Calibri", size=11, bold=True)

YELLOW = PatternFill("solid", fgColor="FFF2CC")
CTR = Alignment(horizontal="center", vertical="center", wrap_text=True)
LEFT = Alignment(horizontal="left", vertical="center")
RIGHT = Alignment(horizontal="right", vertical="center")

WIDTHS = {"A": 8.0, "B": 34.0, "C": 8.5, "D": 8.5, "E": 10.0, "F": 12.5}


def _put(ws, cell, value, font=BODY, align=CTR, border=True, fill=None,
         fmt=None):
    c = ws[cell]
    c.value = value
    c.font = font
    c.alignment = align
    if border:
        c.border = BOX
    if fill:
        c.fill = fill
    if fmt:
        c.number_format = fmt
    return c


def build(quote, path):
    wb = Workbook()
    ws = wb.active
    ws.title = "Quotation"

    for col, w in WIDTHS.items():
        ws.column_dimensions[col].width = w

    # --- To / From block -------------------------------------------------
    for i, (l1, v1, l2, v2) in enumerate((
            ("To", quote["to"], "From", quote["from"]),
            ("Attn.", quote.get("attn", ""), "Our Ref.", quote["ref"]),
            ("Email", quote.get("email", ""), "Date", quote["date"]))):
        r = 2 + i
        ws.row_dimensions[r].height = 17
        _put(ws, f"A{r}", l1, HDR, LEFT)
        _put(ws, f"B{r}", v1, HDR)
        _put(ws, f"C{r}", l2, HDR)
        ws.merge_cells(f"D{r}:F{r}")
        _put(ws, f"D{r}", v2, HDR)
        for col in "EF":
            ws[f"{col}{r}"].border = BOX

    _put(ws, "A6", "Subject :  Supply Copper", TITLE, LEFT, border=False)
    _put(ws, "A8", "Dear Sir,", HDR, LEFT, border=False)
    _put(ws, "B9", "Thank you for your enquiry , we are pleased to quote as "
                   "follows:-", INTRO, LEFT, border=False)

    # --- item table ------------------------------------------------------
    head = 11
    ws.row_dimensions[head].height = 20
    for cell, text, font in (("A", "Sl.No.", HDR), ("B", "Item Description", HDR),
                             ("C", "UNIT", SMALL), ("D", "Qty", SMALL),
                             ("E", "U.Price", SMALL), ("F", "T. Price (KD)", SMALL)):
        _put(ws, f"{cell}{head}", text, font)

    first = head + 1
    for i, it in enumerate(quote["items"]):
        r = first + i
        ws.row_dimensions[r].height = 28
        desc = it["desc"]
        text = " ".join(desc) if isinstance(desc, (list, tuple)) else desc

        _put(ws, f"A{r}", i + 1)
        _put(ws, f"B{r}", text, DESC)
        _put(ws, f"C{r}", it.get("unit", "Nos"))
        _put(ws, f"D{r}", it["qty"])
        if it["price"] is None:
            _put(ws, f"E{r}", None, fill=YELLOW, fmt="0.000")
        else:
            _put(ws, f"E{r}", it["price"], fmt="0.000")
        _put(ws, f"F{r}", f"=IF(E{r}=\"\",\"\",D{r}*E{r})", fmt="0.000")

    last = first + len(quote["items"]) - 1

    tot = last + 1
    ws.row_dimensions[tot].height = 18
    ws.merge_cells(f"A{tot}:E{tot}")
    _put(ws, f"A{tot}", "Total Price Ex works Kuwait  : KD", RED, RIGHT)
    for col in "BCDE":
        ws[f"{col}{tot}"].border = BOX
    _put(ws, f"F{tot}", f"=SUM(F{first}:F{last})", RED, fmt="0.000")

    # --- terms -----------------------------------------------------------
    t = tot + 3
    for i, (lab, val) in enumerate((("Delivery", quote.get("delivery", "Ex Stock")),
                                    ("Payments", "30 Days of PO"),
                                    ("Validity", "3 Days"))):
        _put(ws, f"A{t + i}", lab, RED, LEFT, border=False)
        _put(ws, f"B{t + i}", val, RED, LEFT, border=False)

    n = t + 4
    wrap = Alignment(horizontal="left", vertical="center", wrap_text=True)
    for i, (text, font) in enumerate((
            ("It\u2019s a condition of this quotation that all materials should "
             "be delivered within", INTRO),
            ("one month from the costumer PO.", INTRO),
            ("This offer depend on LME today (International Price for Copper) "
             "pipe it will be change with LME",
             Font(name="Calibri", size=10, bold=True)))):
        ws.merge_cells(f"A{n + i}:F{n + i}")
        ws.row_dimensions[n + i].height = 15
        _put(ws, f"A{n + i}", text, font, wrap, border=False)

    s = n + 5
    for i, (text, font) in enumerate((
            ("Best Regards", Font(name="Arial", size=9, bold=True, color="0070C0")),
            ("Ahmed Nabil Mohamed Abdallah | Section Head-Sales",
             Font(name="Calibri", size=11, bold=True, color="025BA9")),
            ("Trading Division-Copper and Spare Parts",
             Font(name="Calibri", size=10, bold=True, color="808080")),
            ("Fawaz Trading & Engneering Services Co. W.L.L\u2019.",
             Font(name="Arial", size=10, bold=True, color="025BA9")),
            ("P.O. Box 20423, Safat 13065, Kuwait", Font(name="Calibri", size=10)),
            ("(T) +965 2294 2000 (ext 2537) | (F) +965 2434 2633 | "
             "(M) +965 65589800", Font(name="Calibri", size=10)),
            ("ahmed.abdallah@fawaz.com", Font(name="Calibri", size=11,
                                              color="46787F")),
            ("www.fawaz.com", Font(name="Calibri", size=11, color="46787F")))):
        ws.merge_cells(f"A{s + i}:F{s + i}")
        _put(ws, f"A{s + i}", text, font, LEFT, border=False)

    # --- print setup -----------------------------------------------------
    ws.page_setup.orientation = "portrait"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = f"A1:{get_column_letter(6)}{s + 7}"
    ws.sheet_view.showGridLines = False

    wb.save(path)
    return last, first
