"""AI Face Detection, Alignment, Quality Check, and 512-d Embedding Engine.

Primary mode: YuNet Face Detector (OpenCV Zoo ONNX) + ArcFace 512-d (ONNX Runtime).
Fallback mode: OpenCV Haar Face Detector + Normalized Multi-Region Descriptor (for offline dev/tests
before ONNX weights are downloaded).
"""

from __future__ import annotations

import base64
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Sequence, Tuple

import cv2
import numpy as np

from app.core.config import get_settings

logger = logging.getLogger(__name__)

# Standard ArcFace 112x112 5-point facial alignment template (right_eye, left_eye, nose, right_mouth, left_mouth)
ARCFACE_DST = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)


@dataclass
class FaceAnalysisResult:
    embedding: List[float]
    quality_score: float
    model_name: str
    face_box: Tuple[int, int, int, int]
    brightness: float
    sharpness: float


class FaceEngine:
    def __init__(self) -> None:
        self.settings = get_settings()
        self.model_dir = Path(self.settings.MODEL_DIR)
        self.yunet_path = self.model_dir / "face_detection_yunet_2023mar.onnx"
        self.arcface_path = self.model_dir / "w600k_mbf.onnx"

        self._ort_session = None
        self._arcface_input_name: Optional[str] = None
        self._frontal_cascade = None
        self._profile_cascade = None
        if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
            self._frontal_cascade = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
            )
            self._profile_cascade = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_profileface.xml"
            )
        self._load_models()

    def _load_models(self) -> None:
        if self.arcface_path.exists() and self.arcface_path.stat().st_size > 1_000_000:
            try:
                import onnxruntime as ort

                self._ort_session = ort.InferenceSession(
                    str(self.arcface_path),
                    providers=["CPUExecutionProvider"],
                )
                self._arcface_input_name = self._ort_session.get_inputs()[0].name
                logger.info("Loaded ArcFace ONNX model from %s", self.arcface_path)
            except Exception as exc:
                logger.warning("Failed to load ArcFace ONNX model: %s", exc)
                self._ort_session = None

    def reload_models(self) -> None:
        self._load_models()

    @property
    def active_model_name(self) -> str:
        return "arcface_w600k_mbf" if self._ort_session is not None else "opencv_cv_fallback"

    @property
    def has_yunet(self) -> bool:
        return self.yunet_path.exists() and self.yunet_path.stat().st_size > 50_000

    @staticmethod
    def decode_base64_image(image_base64: str) -> np.ndarray:
        raw = image_base64.strip()
        if "," in raw and raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        try:
            img_bytes = base64.b64decode(raw, validate=False)
        except Exception as exc:
            raise ValueError(f"Invalid base64 image data: {exc}") from exc

        np_arr = np.frombuffer(img_bytes, dtype=np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if img is None or img.size == 0:
            raise ValueError("Unable to decode image bytes into a valid frame.")
        return img

    @staticmethod
    def _assess_quality(face_bgr: np.ndarray) -> Tuple[float, float, float]:
        gray = cv2.cvtColor(face_bgr, cv2.COLOR_BGR2GRAY)
        brightness = float(np.mean(gray))
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        # Normalize quality score into [0, 1]
        bright_score = 1.0
        if brightness < 45:
            bright_score = max(0.1, brightness / 45.0)
        elif brightness > 225:
            bright_score = max(0.1, (255.0 - brightness) / 30.0)

        sharp_score = min(1.0, sharpness / 120.0)
        quality = round(float(0.45 * bright_score + 0.55 * sharp_score), 4)
        return quality, round(brightness, 2), round(sharpness, 2)

    def _detect_with_yunet(self, img_bgr: np.ndarray) -> Optional[Tuple[Tuple[int, int, int, int], np.ndarray]]:
        if not self.has_yunet:
            return None
        h, w = img_bgr.shape[:2]
        detector = cv2.FaceDetectorYN.create(
            str(self.yunet_path),
            "",
            (w, h),
            score_threshold=0.55,
            nms_threshold=0.3,
            top_k=5,
        )
        _, faces = detector.detect(img_bgr)
        if faces is None or len(faces) == 0:
            return None

        # Pick largest / highest-confidence face
        best = max(faces, key=lambda f: float(f[2] * f[3]) * float(f[14]))
        x, y, bw, bh = [max(0, int(v)) for v in best[:4]]
        landmarks = np.array(
            [
                [best[4], best[5]],
                [best[6], best[7]],
                [best[8], best[9]],
                [best[10], best[11]],
                [best[12], best[13]],
            ],
            dtype=np.float32,
        )
        return (x, y, bw, bh), landmarks

    def _detect_with_haar(self, img_bgr: np.ndarray) -> Optional[Tuple[int, int, int, int]]:
        if self._frontal_cascade is None:
            return None
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)
        faces = self._frontal_cascade.detectMultiScale(
            gray, scaleFactor=1.1, minNeighbors=4, minSize=(48, 48)
        )
        if len(faces) == 0:
            faces = self._profile_cascade.detectMultiScale(
                gray, scaleFactor=1.1, minNeighbors=4, minSize=(48, 48)
            )
        if len(faces) == 0:
            # Also try horizontally flipped for right-profile faces
            flipped = cv2.flip(gray, 1)
            faces_flip = self._profile_cascade.detectMultiScale(
                flipped, scaleFactor=1.1, minNeighbors=4, minSize=(48, 48)
            )
            if len(faces_flip) > 0:
                w_img = gray.shape[1]
                x, y, fw, fh = max(faces_flip, key=lambda f: f[2] * f[3])
                return (max(0, w_img - x - fw), int(y), int(fw), int(fh))
            return None

        x, y, fw, fh = max(faces, key=lambda f: f[2] * f[3])
        return (int(x), int(y), int(fw), int(fh))

    @staticmethod
    def _align_face(img_bgr: np.ndarray, box: Tuple[int, int, int, int], landmarks: Optional[np.ndarray]) -> np.ndarray:
        if landmarks is not None:
            tform, _ = cv2.estimateAffinePartial2D(landmarks, ARCFACE_DST, method=cv2.LMEDS)
            if tform is not None:
                return cv2.warpAffine(img_bgr, tform, (112, 112), borderValue=0.0)

        x, y, bw, bh = box
        h, w = img_bgr.shape[:2]
        x1 = max(0, x)
        y1 = max(0, y)
        x2 = min(w, x + bw)
        y2 = min(h, y + bh)
        crop = img_bgr[y1:y2, x1:x2]
        if crop.size == 0:
            crop = img_bgr
        return cv2.resize(crop, (112, 112), interpolation=cv2.INTER_AREA)

    def _extract_arcface_embedding(self, aligned_bgr: np.ndarray) -> List[float]:
        rgb = cv2.cvtColor(aligned_bgr, cv2.COLOR_BGR2RGB).astype(np.float32)
        rgb = (rgb - 127.5) / 127.5
        chw = np.transpose(rgb, (2, 0, 1))[np.newaxis, ...]  # (1, 3, 112, 112)
        outputs = self._ort_session.run(None, {self._arcface_input_name: chw})
        vec = outputs[0][0].astype(np.float32)
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec = vec / norm
        return vec.tolist()

    @staticmethod
    def _extract_fallback_embedding(aligned_bgr: np.ndarray) -> List[float]:
        """Deterministic 512-d normalized CV descriptor when ONNX weights are not yet downloaded."""
        gray = cv2.cvtColor(aligned_bgr, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)

        # 1) Downsampled 16x16 intensity grid (256 dims)
        small = cv2.resize(gray, (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32).flatten()
        small = (small - np.mean(small)) / (np.std(small) + 1e-6)

        # 2) Sobel gradient magnitude grid 16x16 (256 dims)
        gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
        mag = np.sqrt(gx * gx + gy * gy)
        grad_small = cv2.resize(mag, (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32).flatten()
        grad_small = (grad_small - np.mean(grad_small)) / (np.std(grad_small) + 1e-6)

        vec = np.concatenate([small, grad_small]).astype(np.float32)
        norm = np.linalg.norm(vec)
        if norm > 0:
            vec = vec / norm
        return vec.tolist()

    def analyze_image(self, image_base64: str, allow_center_crop_fallback: bool = False) -> FaceAnalysisResult:
        img_bgr = self.decode_base64_image(image_base64)
        h, w = img_bgr.shape[:2]
        if h < 100 or w < 100:
            raise ValueError("Image resolution too small. Minimum 100x100 required.")

        landmarks = None
        yunet_res = self._detect_with_yunet(img_bgr)
        if yunet_res is not None:
            box, landmarks = yunet_res
        else:
            haar_box = self._detect_with_haar(img_bgr)
            if haar_box is not None:
                box = haar_box
            elif allow_center_crop_fallback:
                side = min(h, w) // 2
                cx, cy = w // 2, h // 2
                box = (max(0, cx - side // 2), max(0, cy - side // 2), side, side)
            else:
                raise ValueError("No clear face detected in frame. Ensure good lighting and face the camera.")

        x, y, bw, bh = box
        face_crop = img_bgr[max(0, y):min(h, y + bh), max(0, x):min(w, x + bw)]
        if face_crop.size == 0:
            raise ValueError("Detected face region is empty.")

        quality, brightness, sharpness = self._assess_quality(face_crop)
        if brightness < 25:
            raise ValueError("Frame is too dark. Please improve lighting and try again.")

        aligned = self._align_face(img_bgr, box, landmarks)
        if self._ort_session is not None:
            embedding = self._extract_arcface_embedding(aligned)
        else:
            embedding = self._extract_fallback_embedding(aligned)

        return FaceAnalysisResult(
            embedding=embedding,
            quality_score=quality,
            model_name=self.active_model_name,
            face_box=box,
            brightness=brightness,
            sharpness=sharpness,
        )

    @staticmethod
    def cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
        a = np.asarray(vec_a, dtype=np.float32)
        b = np.asarray(vec_b, dtype=np.float32)
        denom = float(np.linalg.norm(a) * np.linalg.norm(b))
        if denom == 0.0:
            return 0.0
        return float(np.dot(a, b) / denom)


_face_engine: Optional[FaceEngine] = None


def get_face_engine() -> FaceEngine:
    global _face_engine
    if _face_engine is None:
        _face_engine = FaceEngine()
    return _face_engine
