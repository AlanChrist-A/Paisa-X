"""
WHAT: writes the settings and saved results that the public Control Room needs, into demo/src/control/saved.json.
WHY: the public page has no server. Exporting from the real files means no number is typed twice.
RUN: uv run python -m demo.export   (after changing catalog.toml, the failures in control.py, or docs/results)
CHECKED BY: tests/test_export.py fails if the file is out of date.
"""

import json  # Reads and writes the results.

from paisa.adapters import postgres  # The project folder.
from paisa.api import control  # The failures the page offers, and the load test reader.
from simulator.engine import load_catalog  # Gateways, banks and methods.

FILE = postgres.ROOT / "demo" / "src" / "control" / "saved.json"  # What the page imports.


def build():  # Collects everything as one text.
    # The folder with the saved results.
    summary = json.loads((control.RESULTS / "replay-report.json").read_text())["summary"]  # The routing experiment.
    replay = {name: {policy: {k: r[k] for k in ("success_pct", "regret")} for policy, r in policies.items() if policy in ("static", "rolling", "thompson")} for name, policies in summary.items()}  # Only what the page draws.
    load = {"This laptop": control.load_rows("load-report.md"), "AWS server": control.load_rows("load-report-aws.md")}  # Both load tests.
    # One text with everything, without spaces.
    return json.dumps({"catalog": load_catalog(), "options": control.form_options(), "experiments": {"replay": {"summary": replay}, "load": load}}, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    # Same bytes on every computer.
    FILE.write_text(build(), encoding="utf-8", newline="\n")  # Same bytes on every computer.
