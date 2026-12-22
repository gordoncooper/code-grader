import contextlib
import datetime as dt
import io
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path
from unittest import mock

from ledger import book, reports
from ledger.__main__ import main
from ledger.entries import Entry, LedgerError, parse_amount, read_export

HEADER = "date,payee,amount,category\n"


def entry(date: str, amount: str, category: str = "food", payee: str = "Shop") -> Entry:
    return Entry(dt.date.fromisoformat(date), payee, Decimal(amount), category)


class ReadingExports(unittest.TestCase):
    def test_amounts_as_banks_write_them(self):
        cases = {"1,234.50": "1234.50", "-20": "-20", "(20.00)": "-20.00", " 0 ": "0"}
        for text, expected in cases.items():
            self.assertEqual(parse_amount(text), Decimal(expected), text)

    def test_amounts_that_are_refused(self):
        for text in ("", "ten", "NaN", "Infinity", "1.005", "1e30", "12,40"):
            with self.assertRaises(LedgerError, msg=text):
                parse_amount(text)

    def test_a_bad_row_names_its_line_and_refuses_the_file(self):
        lines = [HEADER, "2026-03-01,Shop,-5,food\n", "31/03/2026,Shop,-5,food\n"]
        with self.assertRaisesRegex(LedgerError, r"bank.csv, line 3: '31/03/2026' isn't a date"):
            read_export(lines, "bank.csv")

    def test_a_missing_column_or_cell_is_named(self):
        with self.assertRaisesRegex(LedgerError, "no column called amount"):
            read_export(["date,payee,category\n"], "bank.csv")
        with self.assertRaisesRegex(LedgerError, "line 2: expected 4 columns"):
            read_export([HEADER, "2026-03-01,Shop\n"], "bank.csv")


class Merging(unittest.TestCase):
    def test_overlapping_exports_add_each_payment_once(self):
        old = [entry("2026-03-01", "-5"), entry("2026-03-02", "-6")]
        merged, added = book.merge(old, [entry("2026-03-02", "-6"), entry("2026-03-03", "-7")])
        self.assertEqual((added, [e.amount for e in merged]), (1, [Decimal(-5), Decimal(-6), Decimal(-7)]))

    def test_two_equal_payments_in_one_export_are_both_kept(self):
        _, added = book.merge([], [entry("2026-03-01", "-5"), entry("2026-03-01", "-5")])
        self.assertEqual(added, 2)


class Reporting(unittest.TestCase):
    def test_a_month_has_its_first_and_last_day_and_nothing_else(self):
        days = ["2026-02-28", "2026-03-01", "2026-03-31", "2026-04-01"]
        kept = reports.in_month([entry(d, "-1") for d in days], "2026-03")
        self.assertEqual([e.date.isoformat() for e in kept], ["2026-03-01", "2026-03-31"])

    def test_december_ends_the_year(self):
        self.assertEqual(reports.month_range("2026-12"), (dt.date(2026, 12, 1), dt.date(2027, 1, 1)))

    def test_totals_put_the_biggest_spending_first(self):
        entries = [entry("2026-03-01", "-5"), entry("2026-03-02", "-900", "rent"), entry("2026-03-03", "2000", "pay")]
        self.assertEqual(list(reports.by_category(entries)), ["rent", "food", "pay"])

    def test_the_average_counts_only_payments_out(self):
        self.assertEqual(
            reports.average_spending([entry("2026-03-01", "-5"), entry("2026-03-01", "-6"), entry("2026-03-01", "9")]),
            Decimal("5.50"),
        )
        self.assertEqual(reports.average_spending([]), Decimal("0.00"))


class CommandLine(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.ledger = self.folder / "ledger.jsonl"

    def run_ledger(self, *words: str) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--ledger", str(self.ledger), *words])
        return code, out.getvalue(), err.getvalue()

    def export(self, name: str, *rows: str) -> str:
        path = self.folder / name
        path.write_text(HEADER + "".join(f"{r}\n" for r in rows), encoding="utf-8")
        return str(path)

    def test_import_adds_to_the_ledger_and_report_sums_it(self):
        self.run_ledger("import", self.export("march.csv", "2026-03-01,Shop,-5.25,food"))
        self.run_ledger("import", self.export("april.csv", "2026-04-01,Shop,-4.75,food"))
        code, out, _ = self.run_ledger("report")
        self.assertEqual((code, out.split()), (0, ["food", "-10.00", "total", "-10.00", "average", "payment", "5.00"]))

    def test_a_refused_file_changes_nothing_and_fails(self):
        self.run_ledger("import", self.export("good.csv", "2026-03-01,Shop,-5,food"))
        before = self.ledger.read_text()
        code, out, err = self.run_ledger("import", self.export("bad.csv", "2026-03-02,Shop,oops,food"))
        self.assertEqual((code, out), (1, ""))
        self.assertIn("bad.csv, line 2: 'oops' isn't an amount", err)
        self.assertEqual(self.ledger.read_text(), before)

    def test_a_crash_while_saving_keeps_the_old_ledger(self):
        self.run_ledger("import", self.export("good.csv", "2026-03-01,Shop,-5,food"))
        before = self.ledger.read_text()
        with mock.patch("ledger.book.os.replace", side_effect=OSError("disk full")):
            code, _, err = self.run_ledger("import", self.export("more.csv", "2026-03-02,Shop,-5,food"))
        self.assertEqual((code, self.ledger.read_text()), (1, before))
        self.assertIn("disk full", err)

    def test_unusual_characters_in_a_payee_come_back_unchanged(self):
        self.run_ledger("import", self.export("odd.csv", "2026-03-01,Caf\u00e9\u2028Noir,-5,food"))
        self.assertEqual([e.payee for e in book.load(self.ledger)], ["Caf\u00e9\u2028Noir"])

    def test_a_damaged_ledger_is_reported_not_replaced(self):
        self.ledger.write_text("{broken\n")
        code, _, err = self.run_ledger("report")
        self.assertEqual(code, 1)
        self.assertIn("line 1 is damaged", err)


if __name__ == "__main__":
    unittest.main()
