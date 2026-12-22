# Pocket ledger

Keeps a household ledger from the CSV files your bank lets you download, and adds it up by category. Python 3.11 or later; it needs no other packages.

## Try it

```bash
pip install .
printf 'date,payee,amount,category\n2026-03-01,Corner Shop,-12.40,food\n2026-03-02,Landlord,-900,rent\n' > march.csv
ledger import march.csv
ledger report --month 2026-03
```

That prints:

```
rent                     -900.00
food                      -12.40
total                    -912.40
average payment           456.20
```

## Use it

| Command | What it does |
|---|---|
| `ledger import CSV...` | Adds new entries. Exports may overlap: a payment already in the ledger isn't added again. One bad row refuses the import, and the message names the line. |
| `ledger report [--month YYYY-MM]` | Totals by category, biggest spending first; every month unless you give one |
| `--ledger FILE` | Before the command: which ledger to use (default `ledger.jsonl`) |

The CSV needs the columns `date` (2026-03-31), `payee`, `amount` and `category`. Amounts can be written `1,234.50`, `-20` or `(20.00)`. An empty category becomes `other`. Results go to standard output, problems go to standard error, and a problem exits with 1.

The ledger is one JSON entry per line, and it's replaced whole on every import, so a crash never leaves half a file. Run one import at a time.

## Work on it

`python -m unittest` runs the tests from this folder with nothing installed. `ruff check . && ruff format --check .` checks the style (`pip install ruff==0.8.4`).

Versions follow semantic versioning: the command line and the ledger file format change incompatibly only in a major version.
