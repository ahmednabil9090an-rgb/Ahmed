"""
Salem Bin Nisf - quantities from the "Mezanin Copper Pipes schedule",
unit prices and terms from quotation 0077-1/ACR/26/AN of 26-Nov-2026.
2 1/8" is not on 0077; Ahmed set it at 110.000 on 22-Dec-2026.
"""

import quote_template
import quote_xlsx

# size, wall, qty, unit price KD
LINES = [
    ('3/8"', "0.035", 10, 7.750),
    ('1/2"', "0.049", 53, 14.250),
    ('5/8"', "0.049", 43, 18.000),
    ('3/4"', "0.049", 30, 22.000),
    ('7/8"', "0.065", 74, 33.500),
    ('1 1/8"', "0.065", 27, 44.000),
    ('1 3/8"', "0.065", 23, 54.250),
    ('1 5/8"', "0.072", 20, 71.250),
    ('2 1/8"', "0.083", 14, 110.000),
]

QUOTE = {
    "to": "Salem Bin Nisf",
    "from": "AHMED NABIL",
    "ref": "0096/ACR/26/AN",
    "date": "12/22/2026",
    "delivery": "40% Ex-Stock - Balance within 2 Months",
    "items": [
        {"desc": [f'NWM COPPER PIPE {size}   OD X {wall}"WT', "X5.8 Mtr K"],
         "unit": "Nos", "qty": qty, "price": price}
        for size, wall, qty, price in LINES
    ],
}

if __name__ == "__main__":
    stem = "0096 - Salem Bin Nisf"
    total = quote_template.build(QUOTE, f"{stem}.pdf")
    quote_xlsx.build(QUOTE, f"{stem}.xlsx")
    print(f"{stem}   KD {total:.3f}")
