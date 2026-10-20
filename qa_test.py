"""Compatibility entry point for the reconstructed site checks."""
from pathlib import Path
import subprocess
import shutil

root = Path(__file__).resolve().parent
npm = shutil.which('npm.cmd') or shutil.which('npm')
if not npm:
    raise SystemExit('Node.js / npm is required. See README.md.')
for command in [('run', 'check'), ('test',)]:
    subprocess.run([npm, *command], cwd=root, check=True)
