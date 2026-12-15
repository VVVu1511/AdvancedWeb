# H10 fresh-clone verification

Date: 2026-12-15  
Submission candidate: `0208966`  
Measured code: `c00b402`, tagged `freeze-v1`

The repository was cloned into a new temporary directory with no existing
virtual environment or build outputs.

Commands executed from `seminar/`:

```console
uv sync --locked --dev
PYTHONDONTWRITEBYTECODE=1 uv run python -m unittest discover -s tests
PYTHONDONTWRITEBYTECODE=1 uv run analyze --results results --out build/h10 --no-figures
python scripts/build_slides.py
pdfinfo slides.pdf
```

Observed results:

- Locked installation completed with 33 resolved packages.
- All 61 tests passed.
- The analyzer accepted all 70 official runs and reproduced the headline and
  sensitivity tables from commit `c00b402`.
- The analyzer displayed no synthetic-data warning.
- `slides.pdf` regenerated successfully as 12 pages at 960 × 540 points.

The regenerated PDF is not byte-identical because ReportLab records creation
and modification timestamps. Page count, dimensions and rendered content were
verified instead.
