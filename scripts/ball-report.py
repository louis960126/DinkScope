"""Score frozen predictions. Missing human labels are unjudgeable, never negatives."""

from pathlib import Path
import csv, json, math, sys

root = Path(".work/corpus")
evidence = []


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def evaluate(group):
    predictions = {
        r["key"]: r
        for r in map(
            json.loads, (root / (group + "-pred.jsonl")).read_text().splitlines()
        )
    }
    samples = []
    masked = 0
    if group.startswith("ppa"):
        path = root / "singles/p2"
        for clip in (
            ("test-m1-r1", "train-m1-r1", "train-m2-r2")
            if group == "ppa"
            else ("train-m3-r1", "train-m4-r1", "val-m1-r2")
        ):
            for row in csv.DictReader((path / clip / "labels.csv").open()):
                x, y = int(row["x"]), int(row["y"])
                if group != "ppa2full" and int(row["Ball"]) and x < 705 and y < 190:
                    masked += 1
                    continue
                samples.append(
                    (
                        clip + "/" + row["Frame"],
                        (x / 1920, y / 1080) if int(row["Ball"]) else None,
                    )
                )
        w, h = 640, 360
    elif group == "d11":
        samples = [
            (str(r["frame"]), (r["x"], r["y"]) if r["x"] is not None else None)
            for r in load(root / "d11.json")
        ]
        w, h = 640, 360
    else:
        path = (
            root / "open"
            if group.isnumeric()
            else root / group
            if group in ("doubles", "aopc")
            else root / "level" / group
        )
        name = group if group.isnumeric() else "match"
        samples = [
            (str(i), (r["x"], r["y"]) if r["x"] is not None else None)
            for i, r in enumerate(
                load(path / ((name if group.isnumeric() else "truth") + ".json"))
            )
        ]
        import cv2

        cap = cv2.VideoCapture(
            str(
                Path(".work/blind/s.mp4") if group == "aopc" else path / (name + ".mp4")
            )
        )
        w, h = cap.get(3), cap.get(4)
        scale = 640 / max(w, h)
        w *= scale
        h *= scale
        cap.release()
    metrics = dict(
        group=group,
        visible=sum(pt is not None for _, pt in samples),
        omitted=masked,
        unknown=sum(pt is None for _, pt in samples),
    )
    codes = {key: [group, key] for key, truth in samples}
    for method in ["guess"] if group == "d11" else ["base", "guess", "assisted"]:
        tp = fp = miss = unrated = 0
        for key, truth in samples:
            pred = predictions[key][method]
            if truth is None:
                unrated += int(pred is not None)
                status = "U+" if pred is not None else "U"
            elif pred is None:
                miss += 1
                status = "M"
            elif math.hypot((pred[0] - truth[0]) * w, (pred[1] - truth[1]) * h) <= 8:
                tp += 1
                status = "T"
            else:
                fp += 1
                status = "F"
            codes[key].append(status)
        assert tp + fp + miss == metrics["visible"]
        metrics[method] = dict(
            correct=tp, wrong=fp, miss=miss, markersOnUnknown=unrated
        )
    evidence.extend(
        [[g, k, "", code, ""] for g, k, code in codes.values()]
        if group == "d11"
        else codes.values()
    )
    print(metrics, flush=True)
    return metrics


if __name__ == "__main__":
    result = [evaluate(arg) for arg in sys.argv[1:]]
    (root / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    with (root / "checks.csv").open("w", newline="") as out:
        wr = csv.writer(out)
        wr.writerow(["dataset", "probe", "baseline", "model", "combined"])
        wr.writerows(evidence)
