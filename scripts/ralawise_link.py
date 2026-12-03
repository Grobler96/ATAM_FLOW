#!/usr/bin/env python3
"""Suggest Ralawise codes for the items Flow could not link by itself.

Flow Catalogue > Load a supplier's price file > "Download the list" gives a CSV of the items that carry a DecoNetwork number instead of the supplier's own code.
Ralawise's own code for each is in their customer data file (CustomerDataFull.csv, or the .zip it comes in). This reads both and fills in a
"Ralawise code" for every item it can match on style code + colour + size, saying how sure it is, so a person only has to look at the rest.

    python3 scripts/ralawise_link.py items-to-link.csv customerdatafull.zip -o linked.csv

Then pick linked.csv with "Ralawise codes file" in the same box. Nothing is changed in Flow by this script; it only reads two files and writes one.
Rules: a code is only filled in when exactly one Ralawise item matches the style, colour and size. When more than one could (or the colour is worded
differently) the cell is left empty and the possibilities are listed in "Other possible codes" for a person to choose.
"""
import argparse, csv, io, re, sys, zipfile
from collections import defaultdict

csv.field_size_limit(10 ** 9)
SIZE_WORDS = {'extra small': 'xs', 'x small': 'xs', 'xsmall': 'xs', 'small': 's', 'medium': 'm', 'large': 'l', 'extra large': 'xl', 'x large': 'xl', 'xlarge': 'xl',
              'xx large': '2xl', 'xxl': '2xl', '2x large': '2xl', 'xxx large': '3xl', 'xxxl': '3xl', '3x large': '3xl', 'xxxx large': '4xl', 'xxxxl': '4xl', '4x large': '4xl',
              'one size': 'one', 'onesize': 'one', 'os': 'one', 'one': 'one'}


def norm_size(s):
    t = re.sub(r'\s+', ' ', (s or '').strip().lower())
    return SIZE_WORDS.get(t, t.replace(' ', ''))


def norm_colour(c):
    t = (c or '').lower().replace('*', '').replace('&', 'and')
    t = re.sub(r'\s*/\s*', '/', t)
    return re.sub(r'\s+', ' ', t).strip()


def read_ralawise(path):
    """style -> list of (code, colour, size) from the customer data file (csv or zip containing it)."""
    if path.lower().endswith('.zip'):
        z = zipfile.ZipFile(path)
        name = next(n for n in z.namelist() if n.lower().endswith('.csv'))
        stream = io.TextIOWrapper(z.open(name), encoding='utf-8-sig', newline='')
    else:
        stream = open(path, encoding='utf-8-sig', newline='')
    by_style = defaultdict(list)
    for r in csv.DictReader(stream):
        if (r.get('Sku Status') or '').strip().lower() in ('discontinued', 'deleted'):
            continue
        by_style[(r.get('Style Code') or '').strip().upper()].append((r['Sku Code'].strip(), r.get('Colour Name') or '', r.get('Size Name') or ''))
    return by_style


def suggest(item, by_style):
    """Returns (code or '', how sure, other possibilities)."""
    style = (item.get('Style code') or '').strip().upper(); colour = norm_colour(item.get('Colour')); size = norm_size(item.get('Size'))
    cands = by_style.get(style, [])
    if not cands:
        return '', 'style not in the file', ''
    same_size = [c for c in cands if norm_size(c[2]) == size] if size else cands
    exact = [c for c in same_size if norm_colour(c[1]) == colour]
    if len(exact) == 1:
        return exact[0][0], 'exact', ''
    if len(exact) > 1:
        return '', 'more than one exact match', '; '.join(f'{c[0]} ({c[1]}, {c[2]})' for c in exact[:6])
    loose = [c for c in same_size if colour and (colour in norm_colour(c[1]) or norm_colour(c[1]) in colour or set(colour.split('/')) == set(norm_colour(c[1]).split('/')))]
    pool = loose or same_size
    return '', ('colour worded differently: check' if loose else 'no colour match: choose'), '; '.join(f'{c[0]} ({c[1]}, {c[2]})' for c in pool[:8])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('items'); ap.add_argument('ralawise'); ap.add_argument('-o', '--out', default='linked.csv')
    a = ap.parse_args(argv)
    by_style = read_ralawise(a.ralawise)
    rows = list(csv.DictReader(open(a.items, encoding='utf-8-sig', newline='')))
    fields = ['Item code', 'Style code', 'Colour', 'Size', 'Supplier', 'Ralawise code', 'How sure', 'Other possible codes']
    n = {'exact': 0}
    with open(a.out, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields); w.writeheader()
        for r in rows:
            if (r.get('Ralawise code') or '').strip():
                code, how, other = r['Ralawise code'].strip(), 'already filled in', ''
            elif (r.get('Supplier') or '').strip().lower() not in ('ralawise', ''):
                code, how, other = '', 'not a Ralawise item', ''
            else:
                code, how, other = suggest(r, by_style)
            n[how] = n.get(how, 0) + 1
            w.writerow({'Item code': r.get('Item code'), 'Style code': r.get('Style code'), 'Colour': r.get('Colour'), 'Size': r.get('Size'), 'Supplier': r.get('Supplier'), 'Ralawise code': code, 'How sure': how, 'Other possible codes': other})
    print(f'{len(rows)} items read from {a.items}; written to {a.out}')
    for k, v in sorted(n.items(), key=lambda kv: -kv[1]): print(f'  {v:4d}  {k}')


if __name__ == '__main__':
    main()
