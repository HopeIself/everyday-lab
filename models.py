"""Install verified runtime assets without tracking them in source control."""
from pathlib import Path
from urllib.request import urlopen
import argparse
import hashlib
import io
import tarfile

ROOT = Path(__file__).resolve().parent


def download(url, digest, algorithm="sha256"):
    with urlopen(url, timeout=120) as response:
        data = response.read(128 * 1024 * 1024)
    if hashlib.new(algorithm, data).hexdigest() != digest:
        raise ValueError(f"Digest mismatch for {url}")
    return data


def speech():
    folder = ROOT / "voice/models/paraformer-zh-small"
    folder.mkdir(parents=True, exist_ok=True)
    prefix = "https://huggingface.co/csukuangfj/sherpa-onnx-paraformer-zh-small-2024-03-09/resolve/main/"
    # SHA-256 checksums of the public model and its text vocabulary.
    model_sha256 = "3ef6c19369b912f7caf3cef8e545c5ccd1a33d9d7ec792a46668dc41c4b229ec"
    vocab_sha256 = "4b2d964e18b9cf139b473003b6698fb2ed9a2a5ec55b93daa677b28f578897aa"
    for name, digest in [("model.int8.onnx", model_sha256), ("tokens.txt", vocab_sha256)]:
        (folder / name).write_bytes(download(prefix + name, digest))


def sorting():
    folder = ROOT / "sorting/vision/vendor"
    (folder / "wasm").mkdir(parents=True, exist_ok=True)
    source = "https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz"
    archive = download(source, "4ee84a1fe72b79dab8ccb92c19b62b9ef27568b21631ce6bd141f0cf1cea978047102270200a0147ad59aeac06396e99992048cd4d6de15b4a8fc85bc4568a78", "sha512")
    files = ["vision_bundle.mjs"] + [
        f"wasm/vision_wasm_{kind}.{ext}"
        for kind in ("internal", "nosimd_internal") for ext in ("js", "wasm")
    ]
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for name in files:
            (folder / name).write_bytes(tar.extractfile("package/" + name).read())
    model = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task"
    (folder / "gesture_recognizer.task").write_bytes(download(
        model, "97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482"
    ))


if __name__ == "__main__":
    jobs = {"voice": speech, "sorting": sorting}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", choices=jobs)
    choice = parser.parse_args().app
    jobs[choice]()
    print(choice, "ready")
