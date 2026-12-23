"""Ahmadiah Contracting - M.R. 218660 of 20-Dec-2026, AC tube rubber insulation."""

import quote_template

QUOTE = {
    "to": "Ahmadiah Contracting & Trading Co.",
    "attn": "22 - MEP Division",
    "from": "AHMED NABIL",
    "ref": "0097/ACR/26/AN",
    "date": "12/23/2026",
    "discount": 0.360,
    "subject": "Rubber insulation for AC pipes - MR 218660, MEP Khiran Sportsplex",
    "delivery": "Ex Stock, subject to availability",
    "items": [{"desc": ["AC Tube Rubber Insulation", '1 5/8" x 19 mm x 1.8 m'],
               "unit": "Nos", "qty": 167, "price": 1.080}],
    "note": [
        "Technical note: your requisition asks for 25 mm thick Armaflex. The item",
        "offered is 19 mm thick, proposed as an alternative, subject to your",
        "technical approval before order.",
    ],
}

if __name__ == "__main__":
    total = quote_template.build(QUOTE, "0097 - Ahmadiah - MR 218660.pdf")
    print(f"KD {total:.3f}")
