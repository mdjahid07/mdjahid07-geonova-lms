"""Render uploaded pages to a fresh, image-only PDF in a bounded subprocess."""

import resource, subprocess, sys
from pathlib import Path

resource.setrlimit(resource.RLIMIT_AS, (180 * 1024**2,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (10, 10))
resource.setrlimit(resource.RLIMIT_FSIZE, (8 * 1024**2,) * 2)
from PIL import Image

src = sys.stdin.buffer.read(5242881)
if len(src) > 5242880:
    raise ValueError()
subprocess.run(
    [
        "/usr/bin/pdftoppm",
        "-scale-to",
        "1400",
        "-jpeg",
        "-f",
        "1",
        "-l",
        "11",
        "-",
        "page",
    ],
    input=src,
    check=True,
    timeout=10,
)
files = sorted(Path(".").glob("page-*.jpg"))
if not 1 <= len(files) <= 10:
    raise ValueError()
pages = [Image.open(path) for path in files]
pages[0].save("clean.pdf", save_all=True, append_images=pages[1:], resolution=144)
sys.stdout.buffer.write(Path("clean.pdf").read_bytes())
