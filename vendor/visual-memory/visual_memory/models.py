"""Explicit download for optional face support. Pin both model digests."""

import hashlib
import os
import tempfile
from pathlib import Path
from urllib.request import urlopen

MODELS = {
    "face_detection_yunet_2023mar.onnx": (
        "face_detection_yunet",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    ),
    "face_recognition_sface_2021dec.onnx": (
        "face_recognition_sface",
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
    ),
}


def fetch(directory):
    dest = Path(directory)
    dest.mkdir(mode=0o700, parents=True, exist_ok=True)
    for name, (group, expected) in MODELS.items():
        target = dest / name
        if target.exists():
            if hashlib.sha256(target.read_bytes()).hexdigest() == expected:
                continue
            raise ValueError(f"Existing model differs: {target}")
        with urlopen(
            f"https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/{group}/{name}",
            timeout=90,
        ) as src:
            raw = src.read(45_000_000)
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError(f"Checksum mismatch: {name}")
        with tempfile.NamedTemporaryFile(dir=dest, delete=False) as f:
            f.write(raw)
        os.replace(f.name, target)
        print("verified", name)


if __name__ == "__main__":
    import argparse

    cli = argparse.ArgumentParser()
    cli.add_argument("directory", type=Path)
    fetch(cli.parse_args().directory)
