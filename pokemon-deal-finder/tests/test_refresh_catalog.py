"""Catalog mode of the background price refresh (dealfinder/refresh.py stale_graded): only graded values are kept fresh."""
import unittest
from unittest import mock

from dealfinder import refresh


class StaleGradedTest(unittest.TestCase):
    def run_with(self, wanted, ages, max_age=22, slow=72, limit=10):
        keys = {}

        def fake_run(sql, params=(), fetch=False):
            if "FROM wanted" in sql:
                return wanted
            if "FROM catalog_cache" in sql:
                out = []
                for (pid, kind), hours in ages.items():
                    out.append((refresh.keys_for(pid)[kind], hours, True))
                return out
            return None

        with mock.patch.object(refresh.shared, "_run", side_effect=fake_run):
            return refresh.stale_graded(max_age, slow, limit)

    def test_owned_slabs_daily_others_every_three_days(self):
        wanted = [  # product, value, owners, owned graded?, catalog language
            ("1", 500, 1, True, "english"),
            ("2", 100, 1, False, "english"),
            ("3", 50, 1, False, "japanese"),
        ]
        ages = {("1", "english"): 30, ("2", "english"): 30, ("3", "japanese"): 80}
        self.assertEqual(self.run_with(wanted, ages), [("1", "english"), ("3", "japanese")])

    def test_never_looked_up_card_in_catalog_is_looked_up(self):
        self.assertEqual(self.run_with([("9", 10, 1, False, "english")], {}), [("9", "english")])

    def test_not_in_catalog_keeps_old_rule(self):
        wanted = [("7", 10, 1, False, None), ("8", 10, 1, False, None)]
        ages = {("7", "japanese"): 100}
        self.assertEqual(self.run_with(wanted, ages), [("7", "japanese")])  # 8 was never looked up: left to the website

    def test_limit(self):
        wanted = [(str(i), 10, 1, False, "english") for i in range(5)]
        self.assertEqual(len(self.run_with(wanted, {}, limit=2)), 2)


if __name__ == "__main__":
    unittest.main()
