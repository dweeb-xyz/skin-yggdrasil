"""python3 tools/to_webp.py <in.png> <out.webp> — lossy webp, quality stepped down until the file is <= 150 KB."""
import sys
from PIL import Image

im = Image.open(sys.argv[1]).convert("RGB")
for q in (92, 85, 78, 70, 60):
    im.save(sys.argv[2], "WEBP", quality=q, method=6)
    import os
    if os.path.getsize(sys.argv[2]) <= 150_000:
        break
print(sys.argv[2], im.size, os.path.getsize(sys.argv[2]), "bytes q", q)
