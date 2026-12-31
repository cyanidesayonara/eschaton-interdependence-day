"""Do the commits carry Santtu Nykänen's name only (AGENTS.md)?

  python3 tools/attribution.py [REVISION]    every commit up to it (HEAD)

Checks the author, the committer and the message. A co-author line of his own
passes, because GitHub writes one into every squash merge. CI runs this: a
local hook does not travel with a clone.
"""

from __future__ import annotations

import re
import subprocess
import sys

NAMES = ("Santtu Nykänen", "cyanidesayonara")
MERGER = ("GitHub", "noreply@github.com")  # the committer of a merge made on the site
TRAILER = re.compile(
    r"^\s*(co-authored-by|generated-by|assisted-by|made-with|claude-session):"
    r"|generated (with|by) \W{0,3}claude|noreply@anthropic|cursoragent@",
    re.I,
)
HIS = re.compile(
    r"^co-authored-by: [^<>]*<29153474\+cyanidesayonara@users\.noreply\.github\.com>\s*$", re.I
)


def problems(author: str, committer: str, mail: str, message: str) -> list[str]:
    """Everything in one commit that names anyone but him."""
    out = []
    if author not in NAMES:
        out.append(f"author: {author}")
    if committer not in NAMES and (committer, mail) != MERGER:
        out.append(f"committer: {committer} <{mail}>")
    out += [ln for ln in message.splitlines() if TRAILER.search(ln) and not HIS.match(ln)]
    return out


def main(rev: str = "HEAD") -> int:
    log = subprocess.run(
        ["git", "log", "--format=%h %s%x00%an%x00%cn%x00%ce%x00%B%x01", rev],
        capture_output=True,
        encoding="utf-8",
        check=True,
    ).stdout
    bad = 0
    for entry in filter(None, (e.strip("\n") for e in log.split("\x01"))):
        head, author, committer, mail, message = entry.split("\0", 4)
        for line in problems(author, committer, mail, message):
            bad += 1
            print(f"{head}\n    {line}")
    if bad:
        print("Commits in this repo name Santtu Nykänen only. See AGENTS.md.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:2]))
