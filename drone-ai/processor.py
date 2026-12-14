"""GPU worker for reviewed Revotech inspection models. Run outside Cloudflare."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image, ImageOps

CATEGORIES = {"TIANG_CONDONG", "TIANG_REPUT", "TIANG_PATAH", "LAMPU_PADAM",
              "LAMPU_LANTERN", "LAMPU_KABEL", "PENGALIR_MIDSPAN", "PENGALIR_KAWASAN", "SUHU"}


def request(path, payload=None):
    root = os.environ["REVOTECH_URL"].rstrip("/")
    if not root.startswith(("https://", "http://localhost:", "http://127.0.0.1:")):
        raise ValueError("HTTPS required")
    headers = {"Authorization": "Bearer " + os.environ["DRONE_AI_TOKEN"],
               "Origin": root, "Content-Type": "application/json"}
    body = json.dumps(payload).encode() if payload is not None else None
    return urlopen(Request(root + "/api/drone-processor/" + path, body, headers), timeout=120)


def post(path, payload):
    with request(path, payload) as response:
        return json.load(response)


def frames(path, kind):
    if kind != "video":
        with Image.open(path) as image:
            if kind == "thermal":
                # Input contract: a calibrated, single-channel Celsius float TIFF.
                if image.mode != "F" or image.tag_v2.get(270) != "unit=Celsius":
                    return
                values = np.asarray(image)
                if not np.isfinite(values).all() or np.ptp(values) == 0:
                    return
                gray = ((values - values.min()) / np.ptp(values) * 255).astype("uint8")
                frame = Image.fromarray(gray).convert("RGB")
                frame.info["celsius"] = values
                yield frame, 0, 1
            else:
                yield ImageOps.exif_transpose(image).convert("RGB"), 0, 1
        return
    duration = float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", str(path)], timeout=30))
    fps = 6
    # Preserve aspect ratio. PPM frames include their own dimensions.
    command = ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
               "-i", str(path), "-vf", f"fps={fps},scale='min(1920,iw)':-2",
               "-f", "image2pipe", "-vcodec", "ppm", "-"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        try:
            index = 0
            while process.stdout.readline() == b"P6\n":
                w, h = map(int, process.stdout.readline().split())
                if process.stdout.readline() != b"255\n" or w*h > 32_000_000:
                    raise ValueError("Video format")
                pixels = process.stdout.read(w*h*3)
                yield Image.frombytes("RGB", (w, h), pixels), index/fps, duration
                index += 1
            if process.wait(timeout=30):
                raise ValueError("FFmpeg")
        finally:
            if process.poll() is None:
                process.kill()


def analyse(model, job, path, version, progress):
    findings = []
    last_update = time.monotonic()
    seen = 0
    thermal = job["kind"] == "thermal"
    for image, seconds, duration in frames(path, job["kind"]):
        if time.monotonic() - last_update > 15:
            progress(min(99, int(100*seconds/max(1, duration))))
            last_update = time.monotonic()
        if min(image.size) < (120 if thermal else 480):
            continue
        seen += 1
        prediction = model.predict(image, device=os.getenv("DEVICE", "0"), imgsz=1280, verbose=False)[0]
        for box in prediction.boxes:
            name = prediction.names[int(box.cls.item())]
            if name not in CATEGORIES or (name == "SUHU") != thermal:
                continue
            if name == "LAMPU_PADAM" and not job["night"]:
                continue
            coords = box.xyxyn[0].tolist()
            # Merge repeated overlapping detections in consecutive video frames.
            previous = next((f for f in reversed(findings) if f["category"] == name
                             and seconds-f["last"] <= 1
                             and max(abs(a-b) for a, b in zip(f["box"], coords)) < 0.05), None)
            confidence = float(box.conf.item())
            if previous:
                previous["last"] = seconds
                if confidence > previous["confidence"]:
                    previous.update(box=coords, seconds=seconds, confidence=confidence)
                continue
            if len(findings) >= 1000:
                raise ValueError("Split recording")
            findings.append(dict(category=name, confidence=confidence, box=coords, seconds=seconds,
                                 last=seconds, severity="tinggi" if name in {"SUHU", "TIANG_PATAH"} else "sederhana"))
    for finding in findings:
        del finding["last"]
        if thermal:
            x, y, right, bottom = finding["box"]
            w, h = image.size
            region = image.info["celsius"][int(y*h):int(bottom*h)+1, int(x*w):int(right*w)+1]
            finding["temperature"] = round(float(region.max()), 2)
    if not seen:
        assessment = "Tidak Dapat Dinilai · Semak resolusi atau format radiometrik"
    else:
        assessment = f"{seen} bingkai disemak · {len(findings)} cadangan. "
        if thermal:
            assessment += "Terma sahaja. Sahkan bacaan pada fail asal."
        else:
            assessment += "Tidak Dapat Dinilai · suhu, kelipan pantas" + (", lampu padam" if not job["night"] else "")
    return dict(type="done", version=version, findings=findings, assessment=assessment)


def serve(model, version):
    while True:
        try:
            job = post("claim", {})
            if not job:
                time.sleep(10)
                continue
            lease = job["lease"]
            def progress(percent):
                post(lease, dict(type="progress", progress=percent))
            try:
                with tempfile.TemporaryDirectory() as folder:
                    path = Path(folder) / "recording"
                    with request(lease) as source, path.open("wb") as target:
                        while chunk := source.read(1024*1024):
                            target.write(chunk)
                    result = analyse(model, job, path, version, progress)
                    post(lease, result)
            except Exception as exc:
                post(lease, dict(type="error", error=type(exc).__name__ + ": Semak fail dan pemproses"))
        except Exception as exc:
            print(type(exc).__name__, file=sys.stderr, flush=True)
            time.sleep(15)


if __name__ == "__main__":
    from ultralytics import YOLO
    mode, weights = sys.argv[1:3]
    model = YOLO(weights)
    device = os.getenv("DEVICE", "0")
    if mode == "train":
        model.train(data=sys.argv[3], device=device, epochs=100, imgsz=1280)
    elif mode == "validate":
        metrics = model.val(data=sys.argv[3], split="test", device=device, plots=True, imgsz=1280)
        matrix = metrics.confusion_matrix.matrix
        report = {model.names[int(k)]: dict(precision=float(metrics.box.p[i]),
                  recall=float(metrics.box.r[i]), map50=float(metrics.box.ap50[i]),
                  false_positives=int(matrix[k,:].sum()-matrix[k,k]),
                  false_negatives=int(matrix[:,k].sum()-matrix[k,k]))
                  for i, k in enumerate(metrics.box.ap_class_index)}
        (Path(metrics.save_dir) / "kategori.json").write_text(json.dumps(report, indent=2))
        if set(report) != CATEGORIES:
            raise SystemExit("Incomplete evaluation dataset")
    elif mode == "serve":
        version = hashlib.sha256(Path(weights).read_bytes()).hexdigest()
        if set(model.names.values()) != CATEGORIES or version != os.environ["APPROVED_MODEL_SHA256"]:
            raise SystemExit("Unapproved model or labels")
        serve(model, version)
    else:
        raise SystemExit("train | validate | serve")
