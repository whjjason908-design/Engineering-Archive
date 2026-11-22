"""Run the automatic tests. They use temporary fictional files only and open no windows."""
from pathlib import Path
import sys
import unittest


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    suite = unittest.defaultTestLoader.discover(str(here / "tests"), top_level_dir=str(here))
    result = unittest.TextTestRunner(verbosity=2).run(suite)
    print(f"\nSUMMARY: {result.testsRun} tests, {len(result.failures)} failures, "
          f"{len(result.errors)} errors, {len(result.skipped)} skipped")
    sys.exit(0 if result.wasSuccessful() else 1)
