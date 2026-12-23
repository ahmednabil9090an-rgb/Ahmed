"""
Fawaz Trading & Engineering Services - Copper quotation generator.

Rebuilds the house quotation layout (ref 0064/0065/ACR/26/AN) measured from the
original PDFs: same page geometry, same logos, same fonts, same wording.

Page 1 : logos + To/From block + item table + total line
Page 2 : Delivery/Payments/Validity box + conditions box + signature block
"""

import os

from reportlab.lib.colors import Color, black
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

# ----------------------------------------------------------------- constants

PW, PH = 595.2, 841.68                       # A4, as in the original file
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets")

RED = Color(1, 0, 0)
BLUE = Color(0.00784, 0.357, 0.663)          # Fawaz heading blue
CYAN = Color(0.0, 0.439, 0.753)              # "Best Regards"
TEAL = Color(0.275, 0.471, 0.525)            # box borders / links
GREY = Color(0.502, 0.502, 0.502)

# Arial-Bold -> Liberation Sans Bold, Calibri-Bold -> Carlito-Bold (metric twins)
_FONTS = {
    "ArialB": "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "Arial": "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "CalibriB": "/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf",
    "Calibri": "/usr/share/fonts/truetype/crosextra/Carlito-Regular.ttf",
}
for _name, _path in _FONTS.items():
    pdfmetrics.registerFont(TTFont(_name, _path))

# column edges of the item table (x, left to right)
C_SL, C_DESC, C_UNIT, C_QTY, C_PRICE, C_TOTAL, C_RIGHT = (
    41.5, 95.8, 289.6, 343.9, 398.1, 452.4, 507.6,
)
TBL_L, TBL_R = 41.5, 507.6

HDR_TOP, HDR_BOT = 83.9, 132.7               # To / From block
TBL_TOP = 230.1                              # item table header row
HDR_ROW_H = 19.2
ROW_H = 27.25                                # two-line description row
TOT_ROW_H = 16.9


def _y(top):
    """Convert a top-origin y (as measured in the original) to PDF space."""
    return PH - top


def _rule(c, x0, x1, top, h=0.95, col=black):
    c.setFillColor(col)
    c.rect(x0, _y(top) - h, x1 - x0, h, stroke=0, fill=1)


def _vrule(c, x, top, bottom, w=0.95, col=black):
    c.setFillColor(col)
    c.rect(x, _y(bottom), w, bottom - top, stroke=0, fill=1)


def _centre(c, text, x0, x1, top, font, size, col=black):
    c.setFont(font, size)
    c.setFillColor(col)
    c.drawCentredString((x0 + x1) / 2.0, _y(top) - size * 0.82, text)


def _left(c, text, x, top, font, size, col=black):
    c.setFont(font, size)
    c.setFillColor(col)
    c.drawString(x, _y(top) - size * 0.82, text)


def _fit(text, font, size, width):
    """Largest size <= `size` at which `text` fits in `width`."""
    while size > 5.5 and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 0.25
    return size


def _background(c):
    c.drawImage(ImageReader(os.path.join(ASSETS, "background.jpg")),
                -39.1, _y(14.4 + 953.3), width=672.0, height=953.3,
                mask=None)


def _footer(c, ref, page):
    _left(c, "Confidential", 17.4, 814, "CalibriB", 11.0)
    _centre(c, ref, 200, 400, 814, "CalibriB", 11.0)
    c.setFont("CalibriB", 11.0)
    c.setFillColor(black)
    c.drawRightString(578.0, _y(814) - 9.0, f"Page {page}")


# ----------------------------------------------------------------- page one

def _page_one(c, q):
    _background(c)
    c.drawImage(ImageReader(os.path.join(ASSETS, "nwm.jpg")),
                39.0, _y(36.0 + 37.8), width=122.7, height=37.8)
    c.drawImage(ImageReader(os.path.join(ASSETS, "fawaz_header.png")),
                364.1, _y(41.6 + 34.8), width=135.1, height=34.8, mask="auto")

    # --- To / From block -------------------------------------------------
    for top in (83.9, 99.8, 115.8, 131.8):
        _rule(c, 41.5, 507.6, top)
    for x in (41.5, 95.8, 289.6, 343.9, 507.6):
        _vrule(c, x, HDR_TOP, HDR_BOT)

    rows = [
        ("To", q["to"], "From", q["from"]),
        ("Attn.", q.get("attn", ""), "Our Ref.", q["ref"]),
        ("Email", q.get("email", ""), "Date", q["date"]),
    ]
    for i, (l1, v1, l2, v2) in enumerate(rows):
        top = 83.9 + i * 16.0
        _left(c, l1, 43.8, top + 2.0, "ArialB", 9.5)
        _centre(c, v1, C_DESC, C_UNIT, top + 4.0, "ArialB", 9.5)
        _centre(c, l2, C_UNIT, C_QTY, top + 2.0, "ArialB", 9.5)
        _centre(c, v2, C_QTY, C_RIGHT, top + 4.0, "ArialB", 9.5)

    # --- intro -----------------------------------------------------------
    subject = "Subject :  " + q.get("subject", "Supply Copper")
    _left(c, subject, 44.0, 152, "ArialB", 10.6)
    c.setFillColor(black)
    c.setLineWidth(1.0)
    c.line(44.0, _y(162.0),
           44.0 + pdfmetrics.stringWidth(subject, "ArialB", 10.6), _y(162.0))
    _left(c, "Dear Sir,", 47.5, 185, "ArialB", 10.6)
    _left(c, "Thank you for your enquiry , we are pleased to quote as follows:-",
          124.3, 202, "CalibriB", 11.5)

    # --- item table ------------------------------------------------------
    items = q["items"]
    body_top = TBL_TOP + HDR_ROW_H
    body_bot = body_top + len(items) * ROW_H
    tbl_bot = body_bot + TOT_ROW_H

    for top in [TBL_TOP, body_top] + [body_top + (i + 1) * ROW_H
                                      for i in range(len(items))] + [tbl_bot]:
        _rule(c, TBL_L + 1.0, C_RIGHT, top)
    for x in (C_SL, C_RIGHT):
        _vrule(c, x, TBL_TOP, tbl_bot)
    for x in (C_DESC, C_UNIT, C_QTY, C_PRICE):
        _vrule(c, x, TBL_TOP, body_bot)
    _vrule(c, C_TOTAL, TBL_TOP, tbl_bot)

    _centre(c, "Sl.No.", C_SL, C_DESC, TBL_TOP + 6.0, "ArialB", 10.6)
    _centre(c, "Item Description", C_DESC, C_UNIT, TBL_TOP + 6.0, "ArialB", 10.6)
    _centre(c, "UNIT", C_UNIT, C_QTY, TBL_TOP + 7.0, "ArialB", 7.3)
    _centre(c, "Qty", C_QTY, C_PRICE, TBL_TOP + 7.0, "ArialB", 7.3)
    _centre(c, "U.Price", C_PRICE, C_TOTAL, TBL_TOP + 7.0, "ArialB", 7.3)
    _centre(c, "T. Price (KD)", C_TOTAL, C_RIGHT, TBL_TOP + 7.0, "ArialB", 7.3)

    grand = 0.0
    for i, it in enumerate(items):
        top = body_top + i * ROW_H
        # price None -> price not settled yet: the two money cells stay empty
        # and the line is left out of the total.
        price = it.get("price")
        line_total = None if price is None else it["qty"] * price
        if line_total is not None:
            grand += line_total

        desc = it["desc"]
        lines = desc if isinstance(desc, (list, tuple)) else [desc]
        size = min(_fit(ln, "CalibriB", 10.6, C_UNIT - C_DESC - 8) for ln in lines)
        block = len(lines) * (size + 2.6)
        first = top + (ROW_H - block) / 2.0 + 0.6
        for j, ln in enumerate(lines):
            _centre(c, ln, C_DESC, C_UNIT, first + j * (size + 2.6),
                    "CalibriB", size)

        mid = top + (ROW_H - 9.5) / 2.0 + 0.5
        _centre(c, str(i + 1), C_SL, C_DESC, mid, "ArialB", 9.5)
        _centre(c, it.get("unit", "Nos"), C_UNIT, C_QTY, mid, "ArialB", 9.5)
        _centre(c, f"{it['qty']:g}", C_QTY, C_PRICE, mid - 1.0, "ArialB", 11.5)
        if price is not None:
            _centre(c, f"{price:.3f}", C_PRICE, C_TOTAL, mid, "ArialB", 9.5)
            _centre(c, f"{line_total:.3f}", C_TOTAL, C_RIGHT, mid, "ArialB", 9.5)

    # --- total line ------------------------------------------------------
    c.setFont("ArialB", 9.5)
    c.setFillColor(RED)
    c.drawRightString(C_TOTAL - 5.0, _y(tbl_bot - TOT_ROW_H + 4.5) - 7.8,
                      "Total Price Ex works Kuwait  : KD")
    _centre(c, f"{grand:.3f}", C_TOTAL, C_RIGHT,
            tbl_bot - TOT_ROW_H + 4.5, "ArialB", 9.5, RED)

    disc = q.get("discount")
    if disc:
        # two more rows under the item total, as on quotation 0091
        top = tbl_bot
        for label, value in (("Discount  : KD", disc),
                             ("Net Total Price  : KD", grand - disc)):
            _rule(c, TBL_L, C_RIGHT, top + TOT_ROW_H)
            for x in (TBL_L, C_TOTAL, C_RIGHT):
                _vrule(c, x, top, top + TOT_ROW_H + 0.95)
            c.setFont("ArialB", 9.5)
            c.setFillColor(RED)
            c.drawRightString(C_TOTAL - 5.0, _y(top + 4.5) - 7.8, label)
            _centre(c, f"{value:.3f}", C_TOTAL, C_RIGHT, top + 4.5,
                    "ArialB", 9.5, RED)
            top += TOT_ROW_H
        grand -= disc

    _footer(c, q["ref"], 1)
    return grand


# ----------------------------------------------------------------- page two

def _page_two(c, q):
    _background(c)

    c.setStrokeColor(TEAL)
    c.setLineWidth(1.05)
    c.rect(42.5, _y(112.4), 506.5 - 42.5, 112.4 - 64.6, stroke=1, fill=0)
    for i, (lab, val) in enumerate((("Delivery", q.get("delivery", "Ex Stock")),
                                    ("Payments", q.get("payments", "30 Days of PO")),
                                    ("Validity", q.get("validity", "3 Days")))):
        top = 71.0 + i * 14.0
        _left(c, lab, 50.1, top, "CalibriB", 11.6, RED)
        _left(c, val, 125.7, top, "CalibriB", 11.6, RED)

    c.setStrokeColor(TEAL)
    c.setLineWidth(1.05)
    c.rect(41.5, _y(189.3), 506.5 - 41.5, 189.3 - 136.9, stroke=1, fill=0)
    if q.get("note"):
        for k, text in enumerate(q["note"]):
            _left(c, text, 49.1, 143 + k * 14, "CalibriB", 11.0)
    else:
        _left(c, "It\u2019s a condition of this quotation that all materials should "
                 "be delivered within", 49.1, 143, "CalibriB", 11.6)
        _left(c, "one month from the costumer PO.", 49.1, 157, "CalibriB", 11.6, RED)
        _left(c, "This offer depend on LME today ", 49.1, 171, "CalibriB", 10.5)
        w = pdfmetrics.stringWidth("This offer depend on LME today  ", "CalibriB", 10.5)
        _left(c, "(International Price for Copper)", 49.1 + w, 171, "CalibriB", 10.5, RED)
        w += pdfmetrics.stringWidth("(International Price for Copper) ", "CalibriB", 10.5)
        _left(c, "pipe it will be change with LME", 49.1 + w, 171, "CalibriB", 10.5)

    # --- signature -------------------------------------------------------
    _left(c, "Best Regards", 43.8, 215, "ArialB", 9.5, CYAN)
    _left(c, "Ahmed Nabil Mohamed Abdallah | Section Head-Sales",
          44.0, 230, "CalibriB", 11.5, BLUE)
    _left(c, "Trading Division-Copper and Spare Parts",
          43.9, 247, "CalibriB", 10.6, GREY)
    c.drawImage(ImageReader(os.path.join(ASSETS, "fawaz_50.png")),
                41.5, _y(258.5 + 31.3), width=162.7, height=31.3, mask="auto")
    _left(c, "Fawaz Trading & Engneering Services Co. W.L.L\u2019.",
          44.0, 295, "ArialB", 10.6, BLUE)
    _left(c, "P.O. Box 20423, Safat 13065, Kuwait", 43.9, 311, "Calibri", 10.6)

    x = 43.9
    for txt, col in (("(T)", BLUE), (" +965 2294 2000 ", black), ("(ext", BLUE),
                     (" 2537)", black), (" | ", black), ("(F)", BLUE),
                     (" +965 2434 2633", black), (" | ", black), ("(M)", BLUE),
                     (" +965 65589800", black)):
        _left(c, txt, x, 326, "Calibri", 10.6, col)
        x += pdfmetrics.stringWidth(txt, "Calibri", 10.6)

    for i, link in enumerate(("ahmed.abdallah@fawaz.com", "www.fawaz.com")):
        top = 343 + i * 16
        _left(c, link, 44.0, top, "Calibri", 11.5, TEAL)
        c.setFillColor(TEAL)
        c.rect(44.0, _y(top + 12.6), pdfmetrics.stringWidth(link, "Calibri", 11.5),
               0.6, stroke=0, fill=1)

    _footer(c, q["ref"], 2)


# ----------------------------------------------------------------- public

def build(quote, path):
    """Write `quote` to `path` and return the grand total."""
    c = canvas.Canvas(path, pagesize=(PW, PH))
    c.setTitle(quote["ref"])
    total = _page_one(c, quote)
    c.showPage()
    _page_two(c, quote)
    c.showPage()
    c.save()
    return total
