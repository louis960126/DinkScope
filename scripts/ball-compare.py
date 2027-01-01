"""Measure the same displayed marker at identical instants, keeping labels out of Node."""

import json, csv, zipfile, subprocess, struct, sys, re
from pathlib import Path
import cv2
import numpy as np

cv2.setNumThreads(2)
base = Path(".work/corpus")


def array(img, size):
    h, w = img.shape[:2]
    ratio = size / max(w, h)
    if size != max(w, h):
        img = cv2.resize(
            img, (round(w * ratio), round(h * ratio)), interpolation=cv2.INTER_AREA
        )
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGBA)


def frame(img, time, first, config, key):
    h, w = img.shape[:2]
    big = array(img, min(1280, max(w, h))) if config else None
    small = array(img, 640) if key is not None else None
    meta = dict(first=first, time=time, key=key)
    if first:
        meta.update(config=config)
    if big is not None:
        meta.update(width=big.shape[1], height=big.shape[0])
    if small is not None:
        meta.update(w=small.shape[1], h=small.shape[0])
    data = json.dumps(meta).encode()
    pipe.write(struct.pack("<I", len(data)) + data)
    if big is not None:
        pipe.write(memoryview(big))
    if small is not None:
        pipe.write(memoryview(small))


def reference(img):
    a = array(img, 640)
    data = json.dumps(dict(w=a.shape[1], h=a.shape[0], ref=True)).encode()
    pipe.write(struct.pack("<I", len(data)) + data)
    pipe.write(memoryview(a))


def ppa(group):
    root = base / "singles/p2"
    for c in json.loads((root / "manifest.json").read_text(encoding="utf-8-sig"))[
        "clips"
    ]:
        ids = (
            ("test-m1-r1", "train-m1-r1", "train-m2-r2")
            if group == "ppa"
            else ("train-m3-r1", "train-m4-r1", "val-m1-r2")
        )
        if c["id"] not in ids:
            continue
        print(c["id"], flush=True)
        config = dict(width=1920, height=1080, format="singles", corners=c["corners"])
        for i, row in enumerate(csv.DictReader((root / c["csv"]).open())):
            num = int(row["Frame"])
            assert i == num
            img = cv2.imread(str(root / c["dir"] / f"{num}.jpg"))
            if group != "ppa2full":
                img[:190, :705] = 0
            if i == 0:
                reference(img)
            frame(img, num / 30, i == 0, config, c["id"] + "/" + str(i))


def d11():
    with zipfile.ZipFile(base / "dataset/open-attribution/ball/archive.zip") as arc:
        for f in sorted(arc.namelist()):
            m = re.search(r"match_?11_frame_(\d+)", f)
            if m and f.endswith(".jpg"):
                img = cv2.imdecode(np.frombuffer(arc.read(f), np.uint8), 1)
                frame(img, 0, True, None, str(int(m.group(1))))


def video(root, group):
    sport = group.isnumeric()
    cap = cv2.VideoCapture(
        str(
            Path(".work/blind/s.mp4")
            if group == "aopc"
            else root / (group + ".mp4" if sport else "match.mp4")
        )
    )
    fps = cap.get(cv2.CAP_PROP_FPS)
    rate = min(fps, 30)
    samples = (
        [dict(time=n / 30) for n in range(458, 91539, 915)]
        if group == "aopc"
        else json.loads(
            (root / (group + ".json" if sport else "truth.json")).read_text(
                encoding="utf-8-sig"
            )
        )
    )
    config = dict(width=int(cap.get(3)), height=int(cap.get(4)), format="doubles")
    if group == "aopc":
        config.update(
            format="singles",
            corners=json.loads(
                Path("docs/serve-audit/s.json").read_text(encoding="utf-8")
            )["input"]["corners"],
        )
    # Crop a +/-0.60 second window per probe, use regular samples anchored on it.
    ok, img = cap.read()
    assert ok
    reference(img)
    last = 0
    for j, item in enumerate(samples):
        center = (
            int(item["time"] * fps)
            if group in ("fiesta40", "tustin35")
            else round(item["time"] * fps)
        )
        ids = sorted(
            set(
                round(center + i * fps / rate)
                for i in range(-18, 19)
                if 0 <= round(center + i * fps / rate) < int(cap.get(7))
            )
        )
        if last >= ids[0] or last < ids[0] - 150:
            cap.set(cv2.CAP_PROP_POS_FRAMES, ids[0])
            last = ids[0] - 1
        for n in ids:
            while last < n - 1:
                assert cap.grab()
                last += 1
            ok, img = cap.read()
            last += 1
            assert ok and last == n
            frame(img, n / fps, n == ids[0], config, str(j) if n == center else None)
    cap.release()


if __name__ == "__main__":
    for group in sys.argv[1:]:
        print(group, flush=True)
        with (
            (base / (group + "-pred.jsonl")).open("wb") as out,
            subprocess.Popen(
                ["node", "--import", "tsx", "scripts/ball-compare.mjs"],
                stdin=subprocess.PIPE,
                stdout=out,
            ) as proc,
        ):
            pipe = proc.stdin
            if group.startswith("ppa"):
                ppa(group)
            elif group == "d11":
                d11()
            else:
                video(
                    base / "open"
                    if group.isnumeric()
                    else base / group
                    if group in ("doubles", "aopc")
                    else base / "level" / group,
                    group,
                )
            pipe.close()
            if proc.wait():
                raise ValueError("inference failed")
