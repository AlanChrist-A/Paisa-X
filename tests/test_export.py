"""WHAT: checks that the public Control Room uses the same settings and results as the real project."""

from demo.export import FILE, build  # The export script.


def test_public_page_is_up_to_date():  # If this fails, run: uv run python -m demo.export
    assert FILE.read_text("utf-8") == build()  # The file on the page must be exactly what the script would write now.
