"""Extract only training and threshold-selection groups, never holdouts."""

from pathlib import Path
import re, struct, json, zipfile, subprocess, sys
import numpy as np
import cv2

root = Path(".work/corpus")


def write(pipe, bgr, info):
    h, w = bgr.shape[:2]
    s = 640 / max(w, h)
    width, height = round(w * s), round(h * s)
    if s != 1:
        bgr = cv2.resize(bgr, (width, height), interpolation=cv2.INTER_AREA)
    meta = json.dumps(dict(width=width, height=height, **info)).encode()
    pipe.write(struct.pack("<I", len(meta)) + meta)
    pipe.write(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGBA).tobytes())


def rows():
    with zipfile.ZipFile(root / "dataset/open-attribution/ball/archive.zip") as arc:
        files = sorted(arc.namelist())
        for f in files:
            m = re.search(r"match_?(\d+)_frame_(\d+)", f)
            if not m or not f.endswith(".jpg"):
                continue
            group, num = map(int, m.groups())
            if group not in (3, 4, 7, 8, 12, 9):
                continue
            label = f.replace("images/", "labels/")[:-4] + ".txt"
            if label not in arc.NameToInfo:
                continue
            boxes = set()
            for line in arc.read(label).decode().splitlines():
                if not line.strip():
                    continue
                c, x, y, w, h = map(float, line.split())
                if (
                    c == 0
                    and 0.001 < w < 0.05
                    and 0.001 < h < 0.083
                    and 0 < x < 1
                    and 0 < y < 1
                ):
                    boxes.add((x, y))
            if len(boxes) != 1:
                continue
            image = cv2.imdecode(np.frombuffer(arc.read(f), np.uint8), 1)
            yield image, dict(group=group, frame=num, truth=list(next(iter(boxes))))
    if len(sys.argv) > 1:
        for row in json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")):
            image = cv2.imdecode(np.fromfile(root / row.pop("jpg"), np.uint8), 1)
            yield image, row


if __name__ == "__main__":
    with (
        open(root / "features.jsonl", "wb") as out,
        subprocess.Popen(
            ["node", "--import", "tsx", "scripts/ball-patches.mjs"],
            stdin=subprocess.PIPE,
            stdout=out,
        ) as runner,
    ):
        for i, (img, info) in enumerate(rows()):
            if i % 1000 == 0:
                print(i, info, flush=True)
            write(runner.stdin, img, info)
        runner.stdin.close()
        if runner.wait():
            raise ValueError("extractor failed")
