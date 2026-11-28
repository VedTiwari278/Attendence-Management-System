import base64
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import get_current_user, require_admin
from app.db.models import AttendanceLog, FaceEmbedding, Member, Organization, User
from app.db.session import get_db
from app.schemas.common import FaceEnrollRequest, FaceIdentifyRequest
from app.services.face_engine import get_face_engine

router = APIRouter(prefix="/api/faces", tags=["Face Recognition"])

ALLOWED_ANGLES = {"front", "left", "right", "up", "down"}


def _save_face_snapshot(org_id: str, member_id: str, angle: str, image_base64: str) -> str:
    settings = get_settings()
    target_dir = Path(settings.UPLOAD_DIR) / org_id / member_id
    target_dir.mkdir(parents=True, exist_ok=True)
    raw = image_base64.strip()
    if "," in raw and raw.startswith("data:"):
        raw = raw.split(",", 1)[1]
    img_bytes = base64.b64decode(raw, validate=False)
    file_path = target_dir / f"{angle}.jpg"
    file_path.write_bytes(img_bytes)
    return str(file_path)


def match_face_within_org(
    db: Session,
    org_id: str,
    query_embedding: list[float],
    threshold: float,
) -> Tuple[Optional[Member], float, str]:
    """Strictly isolated multi-tenant face matching inside `org_id` only."""
    settings = get_settings()
    engine = get_face_engine()

    if settings.is_postgres:
        # Native pgvector cosine distance search strictly filtered by organization_id
        vec_literal = "[" + ",".join(f"{x:.6f}" for x in query_embedding) + "]"
        sql = text(
            """
            SELECT member_id, 1 - (embedding <=> CAST(:qvec AS vector)) AS similarity, angle_label
            FROM face_embeddings
            WHERE organization_id = :org_id
            ORDER BY embedding <=> CAST(:qvec AS vector)
            LIMIT 1
            """
        )
        row = db.execute(sql, {"qvec": vec_literal, "org_id": org_id}).fetchone()
        if not row:
            return None, 0.0, ""
        similarity = float(row[1])
        if similarity < threshold:
            return None, similarity, str(row[2])
        member = (
            db.query(Member)
            .filter(Member.id == row[0], Member.organization_id == org_id, Member.status == "active")
            .first()
        )
        return member, similarity, str(row[2])

    # SQLite fallback: load only embeddings belonging to `org_id`
    candidates = (
        db.query(FaceEmbedding)
        .filter(FaceEmbedding.organization_id == org_id)
        .all()
    )
    if not candidates:
        return None, 0.0, ""

    best_score = -1.0
    best_candidate = None
    for cand in candidates:
        score = engine.cosine_similarity(query_embedding, cand.embedding)
        if score > best_score:
            best_score = score
            best_candidate = cand

    if best_candidate is None or best_score < threshold:
        return None, max(0.0, best_score), best_candidate.angle_label if best_candidate else ""

    member = (
        db.query(Member)
        .filter(Member.id == best_candidate.member_id, Member.organization_id == org_id, Member.status == "active")
        .first()
    )
    return member, best_score, best_candidate.angle_label


@router.post("/enroll")
def enroll_face_angles(
    payload: FaceEnrollRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found.")

    # Resolve target member with strict tenant & role authorization
    if payload.member_id:
        if current_user.role in ("org_admin", "supervisor"):
            member = (
                db.query(Member)
                .filter(Member.id == payload.member_id, Member.organization_id == org_id)
                .first()
            )
        else:
            member = (
                db.query(Member)
                .filter(
                    Member.id == payload.member_id,
                    Member.user_id == current_user.id,
                    Member.organization_id == org_id,
                )
                .first()
            )
    else:
        member = (
            db.query(Member)
            .filter(Member.user_id == current_user.id, Member.organization_id == org_id)
            .first()
        )

    if not member:
        raise HTTPException(status_code=404, detail="Target member profile not found in your organization.")

    if current_user.role == "member" and not (org.attendance_policy or {}).get("allow_self_enroll", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Self face enrollment is disabled by your organization admin.",
        )

    engine = get_face_engine()
    enrolled = []
    errors = []

    for frame in payload.frames:
        angle = frame.angle_label.strip().lower()
        if angle not in ALLOWED_ANGLES:
            errors.append({"angle": angle, "error": f"Unsupported angle '{angle}'."})
            continue

        try:
            analysis = engine.analyze_image(frame.image_base64, allow_center_crop_fallback=False)
        except ValueError as exc:
            errors.append({"angle": angle, "error": str(exc)})
            continue

        # Replace existing embedding for this angle if re-enrolling
        existing = (
            db.query(FaceEmbedding)
            .filter(
                FaceEmbedding.organization_id == org_id,
                FaceEmbedding.member_id == member.id,
                FaceEmbedding.angle_label == angle,
            )
            .first()
        )
        snapshot_path = _save_face_snapshot(org_id, member.id, angle, frame.image_base64)

        if existing:
            existing.embedding = analysis.embedding
            existing.model_name = analysis.model_name
            existing.quality_score = analysis.quality_score
            existing.image_path = snapshot_path
        else:
            db.add(
                FaceEmbedding(
                    organization_id=org_id,
                    member_id=member.id,
                    angle_label=angle,
                    embedding=analysis.embedding,
                    model_name=analysis.model_name,
                    quality_score=analysis.quality_score,
                    image_path=snapshot_path,
                )
            )
        enrolled.append(
            {
                "angle": angle,
                "quality_score": analysis.quality_score,
                "model_name": analysis.model_name,
            }
        )

    if not enrolled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"message": "No valid facial frames could be enrolled.", "errors": errors},
        )

    db.flush()
    all_angles = [
        r[0]
        for r in db.query(FaceEmbedding.angle_label)
        .filter(FaceEmbedding.organization_id == org_id, FaceEmbedding.member_id == member.id)
        .all()
    ]
    member.enrolled_angles = sorted(set(all_angles))
    member.is_face_enrolled = len(member.enrolled_angles) > 0
    db.commit()

    return {
        "member_id": member.id,
        "full_name": member.full_name,
        "is_face_enrolled": member.is_face_enrolled,
        "enrolled_angles": member.enrolled_angles,
        "processed": enrolled,
        "errors": errors,
    }


@router.get("/status/{member_id}")
def get_face_status(
    member_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    query = db.query(Member).filter(Member.id == member_id, Member.organization_id == org_id)
    if current_user.role == "member":
        query = query.filter(Member.user_id == current_user.id)
    member = query.first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    return {
        "member_id": member.id,
        "is_face_enrolled": member.is_face_enrolled,
        "enrolled_angles": member.enrolled_angles or [],
    }


@router.delete("/{member_id}")
def reset_face_embeddings(
    member_id: str,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    member = db.query(Member).filter(Member.id == member_id, Member.organization_id == org_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    db.query(FaceEmbedding).filter(
        FaceEmbedding.organization_id == org_id,
        FaceEmbedding.member_id == member.id,
    ).delete()
    member.is_face_enrolled = False
    member.enrolled_angles = []
    db.commit()
    return {"message": "Face embeddings cleared. Member can re-enroll."}


@router.post("/identify")
def identify_face(
    payload: FaceIdentifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Live camera face identification for floating AR HUD details, strictly isolated per organization."""
    org_id = current_user.organization_id
    engine = get_face_engine()

    try:
        img_bgr = engine.decode_base64_image(payload.image_base64)
        frame_h, frame_w = img_bgr.shape[:2]
        analysis = engine.analyze_image(payload.image_base64, allow_center_crop_fallback=False)
    except ValueError as exc:
        return {"matched": False, "face_detected": False, "reason": str(exc)}

    bx, by, bw, bh = analysis.face_box
    norm_box = {
        "x": round(bx / max(1, frame_w), 4),
        "y": round(by / max(1, frame_h), 4),
        "w": round(bw / max(1, frame_w), 4),
        "h": round(bh / max(1, frame_h), 4),
    }

    threshold = get_settings().FACE_MATCH_THRESHOLD
    matched_member, similarity, matched_angle = match_face_within_org(
        db=db,
        org_id=org_id,
        query_embedding=analysis.embedding,
        threshold=threshold,
    )

    if not matched_member:
        return {
            "matched": False,
            "face_detected": True,
            "confidence": round(similarity, 4),
            "face_box": norm_box,
        }

    # In self-portal mode, members may only view their own live overlay
    if payload.mode == "self" and current_user.role == "member" and matched_member.user_id != current_user.id:
        return {
            "matched": False,
            "face_detected": True,
            "confidence": 0.0,
            "face_box": norm_box,
            "reason": "Face does not match the signed-in account.",
        }

    today_str = payload.local_date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    today_log = (
        db.query(AttendanceLog)
        .filter(
            AttendanceLog.organization_id == org_id,
            AttendanceLog.member_id == matched_member.id,
            AttendanceLog.attendance_date == today_str,
        )
        .order_by(AttendanceLog.check_in_at.desc())
        .first()
    )

    if not today_log:
        today_state = "not_marked"
    elif today_log.check_out_at is None:
        today_state = "checked_in"
    else:
        today_state = "checked_out"

    is_expired = bool(matched_member.valid_until and today_str > matched_member.valid_until)

    return {
        "matched": True,
        "face_detected": True,
        "confidence": round(similarity, 4),
        "matched_angle": matched_angle,
        "face_box": norm_box,
        "member": {
            "id": matched_member.id,
            "member_code": matched_member.member_code,
            "full_name": matched_member.full_name,
            "group_name": matched_member.group.name if matched_member.group else None,
            "phone": matched_member.phone,
            "custom_data": matched_member.custom_data or {},
            "valid_until": matched_member.valid_until,
            "is_expired": is_expired,
        },
        "today_status": {
            "state": today_state,
            "status": today_log.status if today_log else None,
            "check_in_at": today_log.check_in_at if today_log else None,
            "check_out_at": today_log.check_out_at if today_log else None,
            "duration_minutes": today_log.duration_minutes if today_log else None,
            "late_minutes": today_log.late_minutes if today_log else 0,
        },
    }
