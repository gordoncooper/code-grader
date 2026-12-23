"""The command line."""

import argparse
import os
import sys
from pathlib import Path

from . import book, reports
from .entries import LedgerError, read_export


def import_exports(args: argparse.Namespace) -> None:
    entries = book.load(args.ledger)
    total = 0
    for name in args.exports:
        try:
            with name.open(encoding="utf-8-sig", newline="") as lines:
                entries, added = book.merge(entries, read_export(lines, str(name)))
        except UnicodeDecodeError:
            raise LedgerError(f"{name} isn't UTF-8 text; export it again as UTF-8") from None
        total += added
    book.save(args.ledger, entries)
    print(f"Added {total} new entries; {len(entries)} in {args.ledger}")


def show_report(args: argparse.Namespace) -> None:
    entries = book.load(args.ledger)
    if args.month:
        entries = reports.in_month(entries, args.month)
    if not entries:
        print("No entries")
        return
    for category, total in reports.by_category(entries).items():
        print(f"{category:<20}{total:>12,.2f}")
    print(f"{'total':<20}{sum(e.amount for e in entries):>12,.2f}")
    print(f"{'average payment':<20}{reports.average_spending(entries):>12,.2f}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ledger", description="Keeps a household ledger from bank exports.")
    parser.add_argument("--ledger", type=Path, default=Path("ledger.jsonl"), help="the ledger file (default: %(default)s)")
    commands = parser.add_subparsers(required=True, metavar="COMMAND")
    add = commands.add_parser("import", help="add the entries of one or more CSV exports")
    add.add_argument("exports", type=Path, nargs="+", metavar="CSV", help="columns: date, payee, amount, category")
    add.set_defaults(run=import_exports)
    report = commands.add_parser("report", help="show totals by category")
    report.add_argument("--month", metavar="YYYY-MM", help="only this month (default: every month)")
    report.set_defaults(run=show_report)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        args.run(args)
        sys.stdout.flush()
    except BrokenPipeError:  # the reader, `head` say, has seen enough
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 0
    except (LedgerError, OSError, UnicodeDecodeError) as error:
        print(f"ledger: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
