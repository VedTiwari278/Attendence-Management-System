import csv
import io
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import get_current_user, require_admin
from app.db.models import AttendanceLog, Member, Organization, User
from app.db.session import get_db
from app.routers.faces import match_face_within_org
from app.schemas.common import AttendanceMarkRequest
from app.services.face_engine import get_face_engine

router = APIRouter(prefix="/api/attendance", tags=["Attendance"])


def _to_minutes(hhmm: str) -> int | None:
    try:
        parts = hhmm.strip().split(":")
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return None


def _determine_status(org: Organization, member: Member, local_time_hhmm: str) -> str:
    policy = org.attendance_policy or {}
    if not policy.get("enable_late_marking", True):
        return "present"

    arrival_mins = _to_minutes(local_time_hhmm)
    if arrival_mins is None:
        return "present"

    grace_mins = int(policy.get("late_grace_minutes", 15) or 0)

    # Prefer the member's Group/Batch/Shift schedule_start when available
    if member.group and member.group.schedule_start:
        start_mins = _to_minutes(member.group.schedule_start)
        if start_mins is not None:
            cutoff_mins = start_mins + grace_mins
            return "late" if arrival_mins > cutoff_mins else "present"

    late_after = policy.get("late_after_time")
    if not late_after:
        return "present"
    cutoff_mins = _to_minutes(late_after)
    if cutoff_mins is None:
        return "present"
    return "late" if arrival_mins > cutoff_mins else "present"


def _serialize_log(log: AttendanceLog, member: Member | None = None) -> dict:
    m = member or log.member
    return {
        "id": log.id,
        "member_id": log.member_id,
        "member_code": m.member_code if m else "",
        "member_name": m.full_name if m else "",
        "group_name": m.group.name if (m and m.group) else None,
        "attendance_date": log.attendance_date,
        "check_in_at": log.check_in_at,
        "check_out_at": log.check_out_at,
        "status": log.status,
        "capture_mode": log.capture_mode,
        "confidence_score": round(log.confidence_score, 4),
        "liveness_passed": log.liveness_passed,
        "notes": log.notes,
    }


@router.post("/mark")
def mark_attendance(
    payload: AttendanceMarkRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    org = db.query(Organization).filter(Organization.id == org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found.")

    policy = org.attendance_policy or {}
    mode = payload.capture_mode

    if mode in ("kiosk", "admin") and current_user.role not in ("org_admin", "supervisor"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only admins or supervisors can operate Kiosk mode.")
    if mode == "self" and current_user.role == "member" and not policy.get("allow_self_attendance", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Self attendance is disabled; please use the entry kiosk.")

    require_liveness = policy.get("require_liveness", get_settings().REQUIRE_LIVENESS)
    if require_liveness and not payload.liveness_verified_client:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Liveness verification (blink / head movement) is required before marking attendance.",
        )

    engine = get_face_engine()
    try:
        analysis = engine.analyze_image(payload.image_base64, allow_center_crop_fallback=False)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    threshold = get_settings().FACE_MATCH_THRESHOLD
    matched_member, similarity, matched_angle = match_face_within_org(
        db=db,
        org_id=org_id,
        query_embedding=analysis.embedding,
        threshold=threshold,
    )

    if not matched_member:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Face not recognized inside {org.name} (best match: {similarity:.2f}). Please enroll first or improve lighting.",
        )

    # Anti-proxy guard: if using personal self-login, matched face MUST match the logged-in user!
    if mode == "self":
        own_member = (
            db.query(Member)
            .filter(Member.user_id == current_user.id, Member.organization_id == org_id)
            .first()
        )
        if not own_member or matched_member.id != own_member.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Face mismatch: scanned face does not belong to the logged-in account.",
            )

    now_utc = datetime.now(timezone.utc)
    today_str = payload.local_date or now_utc.strftime("%Y-%m-%d")
    local_time_str = payload.local_time or now_utc.strftime("%H:%M")

    # Membership / fee validity guard (Library / Coaching)
    if policy.get("check_validity_on_scan") and matched_member.valid_until:
        if today_str > matched_member.valid_until:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access expired on {matched_member.valid_until} for {matched_member.full_name}. Please renew.",
            )

    policy_mode = policy.get("mode", "check_in_out")
    existing_log = (
        db.query(AttendanceLog)
        .filter(
            AttendanceLog.organization_id == org_id,
            AttendanceLog.member_id == matched_member.id,
            AttendanceLog.attendance_date == today_str,
        )
        .order_by(AttendanceLog.check_in_at.desc())
        .first()
    )

    if existing_log and existing_log.check_out_at is None and (
        payload.action == "check_out" or (payload.action == "auto" and policy_mode == "check_in_out")
    ):
        existing_log.check_out_at = now_utc
        db.commit()
        db.refresh(existing_log)
        return {
            "event": "check_out",
            "message": f"Goodbye {matched_member.full_name}! Checked out successfully.",
            "matched_angle": matched_angle,
            "confidence": round(similarity, 4),
            "log": _serialize_log(existing_log, matched_member),
        }

    if existing_log and policy_mode == "daily_mark" and payload.action != "check_out":
        return {
            "event": "already_marked",
            "message": f"{matched_member.full_name} is already marked {existing_log.status} for {today_str}.",
            "matched_angle": matched_angle,
            "confidence": round(similarity, 4),
            "log": _serialize_log(existing_log, matched_member),
        }

    att_status = _determine_status(org, matched_member, local_time_str)
    new_log = AttendanceLog(
        organization_id=org_id,
        member_id=matched_member.id,
        group_id=matched_member.group_id,
        attendance_date=today_str,
        check_in_at=now_utc,
        status=att_status,
        capture_mode=mode,
        confidence_score=float(similarity),
        liveness_passed=payload.liveness_verified_client or (not require_liveness),
        notes=payload.notes,
    )
    db.add(new_log)
    db.commit()
    db.refresh(new_log)

    return {
        "event": "check_in",
        "message": f"Welcome {matched_member.full_name}! Attendance marked ({att_status}).",
        "matched_angle": matched_angle,
        "confidence": round(similarity, 4),
        "log": _serialize_log(new_log, matched_member),
    }


@router.get("/my")
def my_attendance(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    member = (
        db.query(Member)
        .filter(Member.user_id == current_user.id, Member.organization_id == current_user.organization_id)
        .first()
    )
    if not member:
        return {"logs": []}

    logs = (
        db.query(AttendanceLog)
        .filter(
            AttendanceLog.organization_id == current_user.organization_id,
            AttendanceLog.member_id == member.id,
        )
        .order_by(AttendanceLog.check_in_at.desc())
        .limit(100)
        .all()
    )
    return {"logs": [_serialize_log(l, member) for l in logs]}


@router.get("/logs")
def list_attendance_logs(
    date: str | None = None,
    group_id: str | None = None,
    status_filter: str | None = None,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AttendanceLog).filter(AttendanceLog.organization_id == current_user.organization_id)
    if date:
        query = query.filter(AttendanceLog.attendance_date == date)
    if group_id:
        query = query.filter(AttendanceLog.group_id == group_id)
    if status_filter:
        query = query.filter(AttendanceLog.status == status_filter)

    logs = query.order_by(AttendanceLog.check_in_at.desc()).limit(500).all()
    return {"logs": [_serialize_log(l) for l in logs]}


@router.get("/export")
def export_attendance_csv(
    date: str | None = None,
    group_id: str | None = None,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AttendanceLog).filter(AttendanceLog.organization_id == current_user.organization_id)
    if date:
        query = query.filter(AttendanceLog.attendance_date == date)
    if group_id:
        query = query.filter(AttendanceLog.group_id == group_id)
    logs = query.order_by(AttendanceLog.check_in_at.desc()).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Date", "Member Code", "Name", "Group", "Status", "Check In (UTC)", "Check Out (UTC)", "Mode", "Confidence"])
    for log in logs:
        m = log.member
        writer.writerow(
            [
                log.attendance_date,
                m.member_code if m else "",
                m.full_name if m else "",
                m.group.name if (m and m.group) else "",
                log.status,
                log.check_in_at.isoformat() if log.check_in_at else "",
                log.check_out_at.isoformat() if log.check_out_at else "",
                log.capture_mode,
                f"{log.confidence_score:.3f}",
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=attendance_{date or 'all'}.csv"},
    )
