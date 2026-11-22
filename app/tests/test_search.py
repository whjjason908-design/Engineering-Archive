import unittest

from ea_stage_a.search import candidate_needles, matches_term, norm, query_terms


class QuantityTests(unittest.TestCase):
    def test_measured_values_compare_exactly_with_spacing_and_micro_symbols(self):
        for left, right in (("30 mA", "30mA"), ("3e1\u202fmA", "30mA"), ("１０ µH", "10uH"),
                            ("10 μH", "10 µH"), ("4.7 mOhm", "4.7mΩ"), ("28.00V", "28 V")):
            with self.subTest(value=left, term=right):
                self.assertTrue(matches_term(left, right))
                self.assertTrue(any(n in norm(left) for n in candidate_needles(right)))

    def test_magnitudes_and_prefixes_do_not_collide(self):
        for value in ("0.30mA", ".30mA", "130 mA", "-30mA", "130.0mA", "30MA", "30mAh", "Model30mA"):
            with self.subTest(value=value):
                self.assertFalse(matches_term(value, "30mA"))
        self.assertFalse(matches_term("NACK", "ACK"))
        self.assertFalse(matches_term("TPS610460", "TPS61046"))
        self.assertTrue(matches_term("TPS61046", "TPS610*"))

    def test_query_keeps_quantity_pairs_and_free_text(self):
        self.assertEqual(query_terms("10 µH、30 mA, Voltage Drop"),
                         ["10uH", "30mA", "voltage", "drop"])


class FirstPassTests(unittest.TestCase):
    def test_commas_split_words_but_not_numbers(self):
        self.assertEqual(query_terms("1,000"), ["1,000"])
        self.assertEqual(query_terms("3,3V"), ["3,3v"])
        self.assertEqual(query_terms("R1,R2"), ["r1", "r2"])
        self.assertEqual(query_terms("電源, 溫升、紀錄"), ["電源", "溫升", "紀錄"])

    def test_a_number_with_a_unit_needs_both_in_the_first_pass(self):
        from ea_stage_a.search import needle_groups
        self.assertEqual(needle_groups("30mA"), [("ma",), ("30",)])
        self.assertEqual(needle_groups("0.5mA"), [("ma",), ("5",)])
        for text, term in (("30 mA", "30mA"), ("30.0mA", "30mA"), ("I = 30 mA max", "30mA"), ("0.50 mA", "0.5mA")):
            self.assertTrue(matches_term(text, term), text)
            self.assertTrue(all(any(n in norm(text) for n in g) for g in needle_groups(term)), text)


if __name__ == "__main__":
    unittest.main()
