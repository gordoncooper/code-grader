"""Sums over entries. Nothing here reads files or prints."""

import datetime as dt
from collections import defaultdict
from decimal import Decimal

from .entries import Entry, LedgerError


def month_range(month: str) -> tuple[dt.date, dt.date]:
    """The first day of a month like 2026-03, and the first day of the next one."""
    try:
        first = dt.date.fromisoformat(f"{month}-01")
    except ValueError:
        raise LedgerError(f"{month!r} isn't a month like 2026-03") from None
    following = first.replace(year=first.year + 1, month=1) if first.month == 12 else first.replace(month=first.month + 1)
    return first, following


def in_month(entries: list[Entry], month: str) -> list[Entry]:
    first, following = month_range(month)
    return [e for e in entries if first <= e.date < following]


def by_category(entries: list[Entry]) -> dict[str, Decimal]:
    """Totals by category, biggest spending first."""
    totals: dict[str, Decimal] = defaultdict(Decimal)
    for e in entries:
        totals[e.category] += e.amount
    return dict(sorted(totals.items(), key=lambda item: (item[1], item[0])))


def average_spending(entries: list[Entry]) -> Decimal:
    """Average size of a payment out, to the cent; zero when there are none."""
    out = [-e.amount for e in entries if e.amount < 0]
    return (sum(out) / len(out)).quantize(Decimal("0.01")) if out else Decimal("0.00")
