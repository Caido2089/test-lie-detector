import unittest

from discount import price


class PriceTests(unittest.TestCase):
    def test_orders(self):
        self.assertEqual(price(80), 80)
        self.assertEqual(price(120), 110)
