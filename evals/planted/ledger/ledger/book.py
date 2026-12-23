"""The ledger file: one JSON entry per line, only ever replaced whole."""

import datetime as dt
import json
import os
from collections import Counter
from decimal import Decimal
from pathlib import Path

from .entries import Entry, LedgerError


def load(path: Path) -> list[Entry]:
    if not path.exists():
        return []
    entries = []
    for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if not line:
            continue
        try:
            raw = json.loads(line)
            entries.append(Entry(dt.date.fromisoformat(raw["date"]), raw["payee"], Decimal(raw["amount"]), raw["category"]))
        except (ValueError, KeyError, TypeError, ArithmeticError) as error:
            raise LedgerError(f"{path}, line {number} is damaged: {error}") from error
    return entries


def save(path: Path, entries: list[Entry]) -> None:
    """Write to a draft and swap it in, so a crash leaves the old file or the new one, never half of one."""
    draft = path.with_name(path.name + ".draft")
    with draft.open("w", encoding="utf-8") as file:
        for e in entries:
            record = {"date": e.date.isoformat(), "payee": e.payee, "amount": str(e.amount), "category": e.category}
            file.write(json.dumps(record, ensure_ascii=False) + "\n")
        file.flush()
        os.fsync(file.fileno())
    os.replace(draft, path)


def merge(old: list[Entry], new: list[Entry]) -> tuple[list[Entry], int]:
    """Add the entries that aren't in the ledger yet, and say how many that was.

    Banks repeat rows when exports overlap. Two equal rows inside one export are two real payments, though, so
    entries are counted rather than put in a set.
    """
    added = list((Counter(new) - Counter(old)).elements())
    return sorted(old + added, key=lambda e: e.date), len(added)
