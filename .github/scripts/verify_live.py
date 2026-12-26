"""Every file served by the live sites must equal the published git file, plain and gzip-compressed.

A finished GitHub Pages build does not prove this: on 13 December 2026 one build served empty files.
Usage: python .github/scripts/verify_live.py     (needs git; exit code 1 on any difference)
"""
import gzip
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

USER = "harshjoshi7"
SITES = [  # repository, branch GitHub Pages publishes
    (f"{USER}.github.io", "main"), ("de-laval-nozzle-simulator", "main"), ("wingwright", "main"),
    ("nasa-wildfire-tracker", "main"), ("rocket-engine-sizing", "gh-pages"),
    ("aircraft-6dof-sim", "gh-pages"), ("wing-trade-study", "gh-pages"),
    ("supersonic-inlet-lab", "gh-pages"), ("hydrogen-airliner-optimizer", "gh-pages"), ("f16-high-alpha", "gh-pages"),
    ("regen-rocket-engine", "gh-pages"), ("booster-landing", "gh-pages")]
KINDS = (".html", ".js", ".css", ".json", ".png", ".jpg", ".svg", ".bin")


def problems(url, want):
    bad = []
    for enc in ("identity", "gzip"):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Accept-Encoding": enc}), timeout=30) as r:
                got = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    got = gzip.decompress(got)
            if got != want:
                bad.append(f"{enc}: {len(got)} bytes, git has {len(want)}")
        except Exception as e:  # any failure to load is a finding
            bad.append(f"{enc}: {e}")
    return bad


def main():
    failed = False
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp, ThreadPoolExecutor(12) as pool:
        for repo, branch in SITES:
            root = Path(tmp) / repo
            subprocess.run(["git", "-c", "core.autocrlf=false", "clone", "-q", "--depth", "1", "-b", branch,
                            f"https://github.com/{USER}/{repo}", str(root)], check=True)
            base = f"https://{USER}.github.io/" + ("" if repo.endswith(".github.io") else repo + "/")
            files = [f.relative_to(root).as_posix() for f in sorted(root.rglob("*")) if f.is_file() and f.suffix in KINDS]
            files = [f for f in files if not f.startswith((".", "tests/", "tools/"))]
            found = list(pool.map(lambda f: problems(base + urllib.parse.quote(f), (root / f).read_bytes()), files))
            print(f"{repo}: {found.count([])}/{len(files)} files match")
            for f, bad in zip(files, found):
                if bad:
                    failed = True
                    print(f"   {f}: " + "; ".join(bad))
            failed = failed or not files
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
