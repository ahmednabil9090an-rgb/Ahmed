"""
Al Abrar Co - Kumar's enquiry of 20-Dec-2026.
Three separate quotations, one per basement, Type K pipe.

Unit prices
-----------
Pipe        : as quoted to Al Abrar on 22-Nov-2026 (ref 0064/0065).
              1/2" K is not on those two quotations - taken at the same
              basis as the other three, landed cost (NW-261006A) x 1.25.
Elbow /     : list prices from quotation 0091/ACR/26/AN of 15-Dec-2026
Coupling      (Specialities Kumex), before the lump-sum discount.
              3/8" is not on that list - set one step below 1/2".
"""

import quote_template as qt

DATE = "12/20/2026"
SELLER = "AHMED NABIL"

# ----------------------------------------------------------------- prices
P = {
    # pipe, Type K ACR, 5.8 m
    "pipe78": 37.000,   # 0064 / 0065
    "pipe58": 20.600,   # 0064 / 0065
    "pipe12": 15.600,   # derived: landed 12.438 x 1.25  -> CONFIRM
    "pipe38": 8.500,    # 0064 / 0065
    # elbows 90 deg
    "elb78": 0.400,     # 0091
    "elb58": 0.250,     # 0091
    "elb38": 0.160,     # derived from the 0091 ladder  -> CONFIRM
    # couplings (sockets)
    "cpl78": 0.350,     # 0091
    "cpl58": 0.220,     # 0091
    "cpl38": 0.160,     # derived from the 0091 ladder  -> CONFIRM
}

D = {
    "pipe78": ['NWM COPPER PIPE 7/8"   OD X 0.065"WT', "X5.8 Mtr K"],
    "pipe58": ['NWM COPPER PIPE 5/8"   OD X 0.049"WT', "X5.8 Mtr K"],
    "pipe12": ['NWM COPPER PIPE 1/2"   OD X 0.049"WT', "X5.8 Mtr K"],
    "pipe38": ['NWM COPPER PIPE 3/8"   OD X 0.035"WT', "X5.8 Mtr K"],
    "elb78": ['Copper Elbow 7/8"  90\u2070'],
    "elb58": ['Copper Elbow 5/8"  90\u2070'],
    "elb38": ['Copper Elbow 3/8"  90\u2070'],
    "cpl78": ['Copper Coupling 7/8"'],
    "cpl58": ['Copper Coupling 5/8"'],
    "cpl38": ['Copper Coupling 3/8"'],
}


def line(key, qty):
    return {"desc": D[key], "unit": "Nos", "qty": qty, "price": P[key]}


# ----------------------------------------------------------------- enquiry
BASEMENTS = [
    ("B1", "0092/ACR/26/AN", [
        ("pipe78", 19), ("pipe58", 16), ("pipe38", 34),
        ("elb78", 15), ("elb58", 10),
        ("cpl78", 15), ("cpl58", 10), ("cpl38", 20),
    ]),
    ("B2", "0093/ACR/26/AN", [
        ("pipe78", 6), ("pipe58", 15), ("pipe38", 23),
        ("elb78", 15), ("elb58", 10),
        ("cpl78", 5), ("cpl58", 10), ("cpl38", 15),
    ]),
    ("B3", "0094/ACR/26/AN", [
        ("pipe78", 10), ("pipe58", 11), ("pipe38", 18), ("pipe12", 4),
        ("elb78", 10), ("elb58", 10), ("elb38", 10),
        ("cpl78", 7), ("cpl58", 8), ("cpl38", 15),
    ]),
]


def main():
    for tag, ref, rows in BASEMENTS:
        quote = {
            "to": f"Al Abrar Co - {tag}",
            "attn": "",
            "email": "",
            "from": SELLER,
            "ref": ref,
            "date": DATE,
            "items": [line(k, q) for k, q in rows],
        }
        out = f"{ref.split('/')[0]} - Al Abrar Co - {tag}.pdf"
        total = qt.build(quote, out)
        print(f"{out:45s}  {len(rows):2d} lines   KD {total:10.3f}")


if __name__ == "__main__":
    main()
