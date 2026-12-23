"""One-page Al Abrar summary (quotation number, total), plus all quotations in one PDF."""

from pypdf import PdfWriter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

import quote_items
import quote_template as t

SUMMARY = "Al Abrar Co - Quotation Summary.pdf"
COMBINED = "Al Abrar Co - All Quotations.pdf"
COLS = (41.5, 95.8, 250.0, 398.1, 507.6)


def row(c, top, h, cells, font="ArialB", size=10.0, col=t.black):
    for x0, x1, text in zip(COLS, COLS[1:], cells):
        t._centre(c, text, x0, x1, top + (h - size) / 2 + 1, font, size, col)
    for y in (top, top + h):
        t._rule(c, COLS[0], COLS[-1] + 0.95, y)
    for x in COLS:
        t._vrule(c, x, top, top + h)


def main():
    quotes = list(quote_items.all_quotes())
    c = canvas.Canvas(SUMMARY, pagesize=(t.PW, t.PH))
    t._background(c)
    for name, x, top, w, h in (("nwm.jpg", 39.0, 36.0, 122.7, 37.8),
                               ("fawaz_header.png", 364.1, 41.6, 135.1, 34.8)):
        c.drawImage(ImageReader(f"{t.ASSETS}/{name}"), x, t._y(top + h),
                    width=w, height=h, mask="auto")
    t._left(c, "To :  Al Abrar Co", 44.0, 100, "ArialB", 11)
    t._left(c, "Date :  12/23/2026", 400.0, 100, "ArialB", 11)
    t._left(c, "Subject :  Quotation Summary - Supply Copper", 44.0, 130, "ArialB", 11)

    top, h = 165.0, 28.0
    row(c, top, h, ["Sl.No.", "Quotation No.", "Project", "Total (KD)"])
    grand = 0.0
    for n, q in enumerate(quotes, 1):
        total = sum(i["qty"] * i["price"] for i in q["items"])
        grand += total
        name = q["to"].split(" - ", 1)[1]
        if name == "B3":
            name = "B3 (quantities x 2)"
        row(c, top + n * h, h, [str(n), q["ref"], name, f"{total:,.3f}"])
    end = top + (len(quotes) + 1) * h
    row(c, end, h, ["", "", "Grand Total (KD)", f"{grand:,.3f}"], size=11, col=t.RED)
    t._left(c, "Prices Ex works Kuwait.  Payment 30 Days of PO.  Validity 3 Days.",
            44.0, end + h + 20, "ArialB", 9.5)
    t._left(c, "Ahmed Nabil Mohamed Abdallah | Section Head-Sales",
            44.0, end + h + 55, "CalibriB", 11.5, t.BLUE)
    t._left(c, "Trading Division-Copper and Spare Parts",
            44.0, end + h + 71, "CalibriB", 10.6, t.GREY)
    c.showPage()
    c.save()

    w = PdfWriter()
    w.append(SUMMARY)
    for q in quotes:
        w.append(f"{q['ref'].split('/')[0]} - {q['to']}.pdf")
    w.write(COMBINED)
    print(f"grand total {grand:.3f}, combined pages {len(w.pages)}")


if __name__ == "__main__":
    main()
