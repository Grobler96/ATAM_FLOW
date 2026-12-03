import csv, os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import ralawise_link as rl

DATA = {'JH501': [('JH501NFNAM', 'New French Navy', 'M'), ('JH501NFNAL', 'New French Navy', 'L'), ('JH501BLCKM', 'Black*', 'M'), ('JH501BLCKL', 'Black*', 'L'), ('JH501JETBM', 'Jet Black', 'M')],
        'WM710': [('WM710WHIT', 'White', 'One Size')]}

class Suggest(unittest.TestCase):
    def s(self, style, colour, size): return rl.suggest({'Style code': style, 'Colour': colour, 'Size': size}, DATA)
    def test_exact_with_size_words(self): self.assertEqual(self.s('JH501', 'New French Navy', 'Medium')[:2], ('JH501NFNAM', 'exact'))
    def test_star_in_colour_is_ignored(self): self.assertEqual(self.s('JH501', 'Black', 'Large')[0], 'JH501BLCKL')
    def test_one_size(self): self.assertEqual(self.s('WM710', 'White', 'ONE SIZE')[0], 'WM710WHIT')
    def test_never_guesses_when_colour_differs(self):
        code, how, other = self.s('JH501', 'Navy', 'Medium')
        self.assertEqual(code, ''); self.assertIn('JH501NFNAM', other)
    def test_unknown_style(self): self.assertEqual(self.s('ZZ1', 'Black', 'M')[:2], ('', 'style not in the file'))

class Run(unittest.TestCase):
    def test_end_to_end(self):
        d = tempfile.mkdtemp(); src = os.path.join(d, 'c.csv'); items = os.path.join(d, 'i.csv'); out = os.path.join(d, 'o.csv')
        with open(src, 'w', newline='') as f:
            w = csv.writer(f); w.writerow(['Sku Code', 'Style Code', 'Colour Name', 'Size Name', 'Sku Status'])
            for st, rows in DATA.items():
                for c, col, sz in rows: w.writerow([c, st, col, sz, 'Live'])
        with open(items, 'w', newline='') as f:
            w = csv.writer(f); w.writerow(['Item code', 'Style code', 'Colour', 'Size', 'Supplier', 'Ralawise code'])
            w.writerow(['1_1', 'JH501', 'New French Navy', 'Medium', 'Ralawise', '']); w.writerow(['1_2', 'JH501', 'Navy', 'Large', 'Ralawise', '']); w.writerow(['1_3', 'C496', 'Yellow', 'Large', 'Portwest', ''])
        rl.main([items, src, '-o', out])
        rows = list(csv.DictReader(open(out)))
        self.assertEqual([r['Ralawise code'] for r in rows], ['JH501NFNAM', '', ''])
        self.assertEqual(rows[2]['How sure'], 'not a Ralawise item')

if __name__ == '__main__': unittest.main()
