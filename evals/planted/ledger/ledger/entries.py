"""What a ledger entry is, and how to read one from a bank's CSV export."""

import csv
import datetime as dt
import re
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

COLUMNS = ("date", "payee", "amount", "category")
AMOUNT = re.compile(r"[+-]?(\d{1,12}|\d{1,3}(,\d{3}){1,3})(\.\d{1,2})?", re.ASCII)


class LedgerError(Exception):
    """Something the user can fix. The message says what and where."""


@dataclass(frozen=True)
class Entry:
    date: dt.date
    payee: str
    amount: Decimal  # money out is negative
    category: str


def parse_amount(text: str) -> Decimal:
    """Read an amount as banks write it: 1,234.50, -20, or (20.00) for money out."""
    clean = text.strip()
    if clean.startswith("(") and clean.endswith(")"):
        clean = "-" + clean[1:-1]
    if not AMOUNT.fullmatch(clean):
        raise LedgerError(f"{text!r} isn't an amount like 1,234.50")
    return Decimal(clean.replace(",", ""))


def parse_row(row: dict[str, str]) -> Entry:
    try:
        date = dt.date.fromisoformat(row["date"].strip())
    except ValueError:
        raise LedgerError(f"{row['date']!r} isn't a date like 2026-03-31") from None
    if not row["payee"].strip():
        raise LedgerError("the payee is empty")
    return Entry(date, row["payee"].strip(), parse_amount(row["amount"]), row["category"].strip() or "other")


def read_export(lines: Iterable[str], name: str) -> list[Entry]:
    """Read a whole export. One bad row refuses the file, so nothing is half imported."""
    reader = csv.DictReader(lines)
    missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
    if missing:
        raise LedgerError(f"{name} has no column called {' or '.join(missing)}")
    entries = []
    for row in reader:
        if None in row or None in row.values():
            raise LedgerError(f"{name}, line {reader.line_num}: expected {len(reader.fieldnames)} columns")
        try:
            entries.append(parse_row(row))
        except LedgerError as error:
            raise LedgerError(f"{name}, line {reader.line_num}: {error}") from None
    return entries
