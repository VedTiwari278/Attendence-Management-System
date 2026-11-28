"""Download free open-source ONNX models (YuNet face detector + ArcFace 512-d recognizer) into backend/models."""

from pathlib import Path
import sys
import zipfile
import httpx

YUNET_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
BUFFALO_SC_ZIP_URL = "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_sc.zip"


def download_file(url: str, dest: Path) -> bool:
    print(f"Downloading {dest.name} from {url} ...")
    try:
        with httpx.stream("GET", url, follow_redirects=True, timeout=180.0) as resp:
            resp.raise_for_status()
            tmp = dest.with_suffix(".tmp")
            with open(tmp, "wb") as fh:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    fh.write(chunk)
            tmp.replace(dest)
        print(f"Saved {dest} ({dest.stat().st_size / (1024 * 1024):.2f} MB)")
        return True
    except Exception as exc:
        print(f"Failed from {url}: {exc}")
        return False


def main() -> int:
    models_dir = Path(__file__).resolve().parent.parent / "models"
    models_dir.mkdir(parents=True, exist_ok=True)

    yunet_dest = models_dir / "face_detection_yunet_2023mar.onnx"
    if not (yunet_dest.exists() and yunet_dest.stat().st_size > 50_000):
        download_file(YUNET_URL, yunet_dest)
    else:
        print(f"Already present: {yunet_dest}")

    arcface_dest = models_dir / "w600k_mbf.onnx"
    if arcface_dest.exists() and arcface_dest.stat().st_size > 1_000_000:
        print(f"Already present: {arcface_dest}")
        return 0

    zip_dest = models_dir / "buffalo_sc.zip"
    if download_file(BUFFALO_SC_ZIP_URL, zip_dest):
        with zipfile.ZipFile(zip_dest, "r") as zf:
            for member in zf.namelist():
                if member.endswith("w600k_mbf.onnx"):
                    with zf.open(member) as src, open(arcface_dest, "wb") as dst:
                        dst.write(src.read())
                    print(f"Extracted {arcface_dest} ({arcface_dest.stat().st_size / (1024 * 1024):.2f} MB)")
        zip_dest.unlink(missing_ok=True)
        return 0 if arcface_dest.exists() else 1

    return 1


if __name__ == "__main__":
    sys.exit(main())
