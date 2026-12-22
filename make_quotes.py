"""Build the four Al Abrar quotations, PDF and XLSX, from quote_items.py."""

import quote_items
import quote_template
import quote_xlsx


def main():
    for q in quote_items.all_quotes():
        stem = f"{q['ref'].split('/')[0]} - {q['to']}"
        total = quote_template.build(q, f"{stem}.pdf")
        quote_xlsx.build(q, f"{stem}.xlsx")

        open_rows = [i["desc"][0] for i in q["items"] if i["price"] is None]
        note = f"   pending: {len(open_rows)}" if open_rows else ""
        print(f"{stem:32s} {len(q['items']):2d} lines   "
              f"KD {total:9.3f}{note}")


if __name__ == "__main__":
    main()
