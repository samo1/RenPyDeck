#!/usr/bin/env python3
"""Set RenPyDeck's version for a release, or for a beta build.

Usage: packaging/set-version.py VERSION [DATE]
       packaging/set-version.py --dev

Writes VERSION into the two places that carry it:

* ``__version__`` in ``src/renpydeck/__init__.py``;
* a ``<release>`` entry in the AppStream metainfo — the version a software
  store shows, and what tells it that an update is newer. A new entry is added
  at the top of ``<releases>`` dated DATE (default: today, UTC). An entry for
  VERSION that is already there — written by hand, with release notes — is
  kept as it is.

VERSION must be ``MAJOR.MINOR.PATCH`` and newer than every release already in
the metainfo, so a release can never go backwards. The files are edited as
text, leaving their comments and layout alone.

``--dev`` sets the version of a beta build instead, worked out from git: the
last release and how far past it the checked-out commit is, such as
``0.4.0+3.g3a15bd6`` for the third commit after ``v0.4.0``. On a release's own
commit it is just that release, ``0.4.0``, whose entry is already there. The
change is for the build only and is never committed.
"""

import datetime
import re
import subprocess
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
INIT = PROJECT_ROOT / "src" / "renpydeck" / "__init__.py"
METAINFO = PROJECT_ROOT / "packaging" / "sk.meluzina.RenPyDeck.metainfo.xml"

VERSION_PATTERN = re.compile(r"\d+\.\d+\.\d+")


def parse(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def dev_version() -> str:
    """The beta version of the checked-out commit; see the module docs."""
    described = subprocess.run(
        ["git", "describe", "--tags", "--match", "v[0-9]*"],
        cwd=PROJECT_ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    match = re.fullmatch(r"v(\d+\.\d+\.\d+)(?:-(\d+)-(g[0-9a-f]+))?", described)
    if match is None:
        sys.exit(f"git describe gave {described!r}, which names no release")
    release, ahead, commit = match.groups()
    return release if ahead is None else f"{release}+{ahead}.{commit}"


def set_init_version(version: str) -> None:
    text = INIT.read_text(encoding="utf-8")
    text, count = re.subn(
        r'^__version__ = "[^"]*"$', f'__version__ = "{version}"', text, flags=re.M
    )
    if count != 1:
        sys.exit(f"{INIT}: no __version__ line to update")
    INIT.write_text(text, encoding="utf-8")


def add_metainfo_release(version: str, date: str, dev: bool = False) -> None:
    text = METAINFO.read_text(encoding="utf-8")
    released = re.findall(r'<release\s+version="([^"]+)"', text)
    if version in released:
        return  # written by hand, notes and all
    # A beta version is always past the newest release, by how it is made.
    newer = [] if dev else [o for o in released if parse(o) >= parse(version)]
    if newer:
        sys.exit(
            f"{version} is not newer than the release(s) {', '.join(newer)} "
            f"already in {METAINFO.name}"
        )

    match = re.search(r"^(\s*)<releases>\n", text, flags=re.M)
    if match is None:
        sys.exit(f"{METAINFO}: no <releases> element")
    indent = match.group(1) + "  "
    entry = f'{indent}<release version="{version}" date="{date}" />\n'
    METAINFO.write_text(text[: match.end()] + entry + text[match.end() :], encoding="utf-8")


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__.split("\n\n")[1])
    today = datetime.datetime.now(datetime.UTC).date().isoformat()
    if sys.argv[1:] == ["--dev"]:
        version = dev_version()
        add_metainfo_release(version, today, dev=True)
        set_init_version(version)
        print(version)
        return
    version = sys.argv[1]
    if not VERSION_PATTERN.fullmatch(version):
        sys.exit(f"Version {version!r} is not of the form MAJOR.MINOR.PATCH")
    date = sys.argv[2] if len(sys.argv) == 3 else today

    add_metainfo_release(version, date)
    set_init_version(version)


if __name__ == "__main__":
    main()
