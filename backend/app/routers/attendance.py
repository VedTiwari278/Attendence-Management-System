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


def _to_minutes(hhmm: str | None) -> int | None:
    if not hhmm:
        return None
    try:
        parts = str(hhmm).strip().split(":")
        h, m = int(parts[0]), int(parts[1])
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h * 60 + m
    except Exception:
        pass
    return None


def _get_scheduled_window(org: Organization, member: Member) -> tuple[int | None, int | None, int]:
    policy = org.attendance_policy or {}
    default_dur = int(policy.get("default_session_minutes", 480) or 480)

    start_mins = _to_minutes(member.group.schedule_start) if member.group else None
    end_mins = _to_minutes(member.group.schedule_end) if member.group else None

    if start_mins is not None and end_mins is not None:
        diff = end_mins - start_mins
        if diff <= 0:
            diff += 24 * 60  # Overnight shift support
        return start_mins, end_mins, max(30, diff)

    if start_mins is None:
        start_mins = _to_minutes(policy.get("late_after_time"))
    return start_mins, end_mins, max(30, default_dur)


def _format_duration(minutes: int | None) -> str | None:
    if minutes is None:
        return None
    hrs = minutes // 60
    rem = minutes % 60
    if hrs > 0:
        return f"{hrs}h {rem}m"
    return f"{rem}m"


def _evaluate_check_in(org: Organization, member: Member, local_time_hhmm: str) -> tuple[str, int, float]:
    policy = org.attendance_policy or {}
    if not policy.get("enable_late_marking", True):
        return "present", 0, 1.0

    arrival_mins = _to_minutes(local_time_hhmm)
    if arrival_mins is None:
        return "present", 0, 1.0

    grace_mins = int(policy.get("late_grace_minutes", 15) or 0)
    start_mins, _, scheduled_mins = _get_scheduled_window(org, member)

    if member.group and member.group.schedule_start and start_mins is not None:
        cutoff_mins = start_mins + grace_mins
        if arrival_mins <= cutoff_mins:
            return "present", 0, 1.0
        late_mins = arrival_mins - start_mins
    else:
        late_after = _to_minutes(policy.get("late_after_time"))
        if late_after is None or arrival_mins <= late_after:
            return "present", 0, 1.0
        late_mins = arrival_mins - late_after

    # Educational institutions (school / coaching): arriving past half the session counts as half_day
    if org.org_type in ("school", "coaching") and late_mins >= (scheduled_mins * 0.5):
        return "half_day", late_mins, 0.5

    return "late", late_mins, 0.75


def _evaluate_check_out(
    org: Organization,
    member: Member,
    log: AttendanceLog,
    checkout_utc: datetime,
    local_time_hhmm: str,
) -> tuple[str, int, int, float]:
    policy = org.attendance_policy or {}
    check_in_utc = log.check_in_at
    if check_in_utc.tzinfo is None:
        check_in_utc = check_in_utc.replace(tzinfo=timezone.utc)

    duration_mins = max(0, int(round((checkout_utc - check_in_utc).total_seconds() / 60)))
    _, end_mins, scheduled_mins = _get_scheduled_window(org, member)

    early_grace = int(policy.get("early_leave_grace_minutes", 15) or 0)
    early_leave_mins = 0
    checkout_local_mins = _to_minutes(local_time_hhmm)
    if end_mins is not None and checkout_local_mins is not None:
        raw_early = end_mins - checkout_local_mins
        if raw_early > early_grace:
            early_leave_mins = raw_early

    min_full_pct = float(policy.get("min_full_day_pct", 75 if org.org_type in ("school", "coaching") else 85))
    min_half_pct = float(policy.get("min_half_day_pct", 50))
    pct = (duration_mins / max(1, scheduled_mins)) * 100.0

    # Organization-specific attendance credit & status calculation
    if org.org_type in ("school", "coaching"):
        # Educational orgs prioritize session attendance percentage and early exit tracking
        if pct < min_half_pct:
            return "short_attendance", duration_mins, early_leave_mins, 0.0
        if pct < min_full_pct:
            return "half_day", duration_mins, early_leave_mins, 0.5
        if early_leave_mins > 0:
            return "early_exit", duration_mins, early_leave_mins, 0.75
        if log.late_minutes > 0:
            return "late", duration_mins, 0, 0.75
        return "present", duration_mins, 0, 1.0

    # Company / Library / Custom: duration-based full-day vs half-day vs early exit
    if pct < min_half_pct:
        return "short_attendance", duration_mins, early_leave_mins, 0.0
    if pct < min_full_pct:
        return "half_day", duration_mins, early_leave_mins, 0.5
    if early_leave_mins > 0:
        return "early_exit", duration_mins, early_leave_mins, 0.75
    if log.late_minutes > 0:
        return "late", duration_mins, 0, 0.85
    return "present", duration_mins, 0, 1.0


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
        "duration_minutes": log.duration_minutes,
        "duration_formatted": _format_duration(log.duration_minutes),
        "late_minutes": log.late_minutes or 0,
        "early_leave_minutes": log.early_leave_minutes or 0,
        "attendance_credit": log.attendance_credit if log.attendance_credit is not None else 1.0,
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

    # Look for an active OPEN check-in on today's date (check_out_at IS NULL)
    open_log = (
        db.query(AttendanceLog)
        .filter(
            AttendanceLog.organization_id == org_id,
            AttendanceLog.member_id == matched_member.id,
            AttendanceLog.attendance_date == today_str,
            AttendanceLog.check_out_at.is_(None),
        )
        .first()
    )

    if open_log:
        # Strict rule: NEVER allow a second check-in while an open check-in exists without checkout!
        if payload.action == "check_in":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"{matched_member.full_name} is already checked in for {today_str}. Please check out first.",
            )

        # Anti-double-blink cooldown on auto-scan so someone doesn't accidentally check out 2s after check-in
        check_in_utc = open_log.check_in_at
        if check_in_utc.tzinfo is None:
            check_in_utc = check_in_utc.replace(tzinfo=timezone.utc)
        elapsed_sec = (now_utc - check_in_utc).total_seconds()
        cooldown_sec = int(policy.get("checkout_cooldown_seconds", 30) or 0)
        if payload.action == "auto" and elapsed_sec < cooldown_sec:
            remaining = max(1, int(cooldown_sec - elapsed_sec))
            return {
                "event": "already_checked_in",
                "message": f"{matched_member.full_name} already checked in. Wait {remaining}s or use Check Out.",
                "matched_angle": matched_angle,
                "confidence": round(similarity, 4),
                "log": _serialize_log(open_log, matched_member),
            }

        # Close open check-in -> Check Out with full duration / early-leave / org calculation
        final_status, dur_mins, early_mins, credit = _evaluate_check_out(
            org, matched_member, open_log, now_utc, local_time_str
        )
        open_log.check_out_at = now_utc
        open_log.duration_minutes = dur_mins
        open_log.early_leave_minutes = early_mins
        open_log.attendance_credit = credit
        open_log.status = final_status
        db.commit()
        db.refresh(open_log)

        dur_text = _format_duration(dur_mins)
        extra = f" • Early by {early_mins}m" if early_mins > 0 else ""
        return {
            "event": "check_out",
            "message": f"Goodbye {matched_member.full_name}! Checked out (Available: {dur_text}, Status: {final_status}{extra}).",
            "matched_angle": matched_angle,
            "confidence": round(similarity, 4),
            "log": _serialize_log(open_log, matched_member),
        }

    # No open check-in exists right now; check if they explicitly tried to check_out
    if payload.action == "check_out":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{matched_member.full_name} has no active check-in to check out from.",
        )

    # For daily_mark mode (e.g. School), check if a completed log already exists today
    existing_closed = (
        db.query(AttendanceLog)
        .filter(
            AttendanceLog.organization_id == org_id,
            AttendanceLog.member_id == matched_member.id,
            AttendanceLog.attendance_date == today_str,
        )
        .order_by(AttendanceLog.check_in_at.desc())
        .first()
    )
    if existing_closed and policy_mode == "daily_mark":
        return {
            "event": "already_marked",
            "message": f"{matched_member.full_name} already completed attendance ({existing_closed.status}) for {today_str}.",
            "matched_angle": matched_angle,
            "confidence": round(similarity, 4),
            "log": _serialize_log(existing_closed, matched_member),
        }

    att_status, late_mins, credit = _evaluate_check_in(org, matched_member, local_time_str)
    new_log = AttendanceLog(
        organization_id=org_id,
        member_id=matched_member.id,
        group_id=matched_member.group_id,
        attendance_date=today_str,
        check_in_at=now_utc,
        late_minutes=late_mins,
        early_leave_minutes=0,
        attendance_credit=credit,
        status=att_status,
        capture_mode=mode,
        confidence_score=float(similarity),
        liveness_passed=payload.liveness_verified_client or (not require_liveness),
        notes=payload.notes,
    )
    db.add(new_log)
    db.commit()
    db.refresh(new_log)

    late_text = f", Late by {late_mins}m" if late_mins > 0 else ""
    return {
        "event": "check_in",
        "message": f"Welcome {matched_member.full_name}! Checked in ({att_status}{late_text}).",
        "matched_angle": matched_angle,
        "confidence": round(similarity, 4),
        "log": _serialize_log(new_log, matched_member),
    }


def _build_attendance_report_summary(logs: list[AttendanceLog]) -> dict:
    total_records = len(logs)
    present_count = sum(1 for l in logs if l.status == "present")
    late_count = sum(1 for l in logs if l.status == "late")
    half_day_count = sum(1 for l in logs if l.status == "half_day")
    early_exit_count = sum(1 for l in logs if l.status == "early_exit")
    short_attendance_count = sum(1 for l in logs if l.status == "short_attendance")
    active_open_count = sum(1 for l in logs if l.check_out_at is None)

    total_duration_minutes = sum((l.duration_minutes or 0) for l in logs)
    total_late_minutes = sum((l.late_minutes or 0) for l in logs)
    total_early_leave_minutes = sum((l.early_leave_minutes or 0) for l in logs)
    total_credit = sum(float(l.attendance_credit if l.attendance_credit is not None else 1.0) for l in logs)

    unique_days = len({l.attendance_date for l in logs})
    attendance_rate_pct = round((total_credit / total_records) * 100, 1) if total_records > 0 else 0.0
    on_time_pct = round((present_count / total_records) * 100, 1) if total_records > 0 else 0.0

    return {
        "total_records": total_records,
        "unique_days": unique_days,
        "present_count": present_count,
        "late_count": late_count,
        "half_day_count": half_day_count,
        "early_exit_count": early_exit_count,
        "short_attendance_count": short_attendance_count,
        "active_open_count": active_open_count,
        "total_duration_minutes": total_duration_minutes,
        "total_duration_formatted": _format_duration(total_duration_minutes) or "0m",
        "total_late_minutes": total_late_minutes,
        "total_early_leave_minutes": total_early_leave_minutes,
        "attendance_rate_pct": attendance_rate_pct,
        "on_time_pct": on_time_pct,
    }


@router.get("/my")
def my_attendance(
    from_date: str | None = None,
    to_date: str | None = None,
    status_filter: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    member = (
        db.query(Member)
        .filter(Member.user_id == current_user.id, Member.organization_id == current_user.organization_id)
        .first()
    )
    if not member:
        return {"logs": [], "summary": _build_attendance_report_summary([])}

    query = db.query(AttendanceLog).filter(
        AttendanceLog.organization_id == current_user.organization_id,
        AttendanceLog.member_id == member.id,
    )
    if from_date:
        query = query.filter(AttendanceLog.attendance_date >= from_date)
    if to_date:
        query = query.filter(AttendanceLog.attendance_date <= to_date)
    if status_filter:
        query = query.filter(AttendanceLog.status == status_filter)

    logs = query.order_by(AttendanceLog.check_in_at.desc()).limit(365).all()
    return {
        "logs": [_serialize_log(l, member) for l in logs],
        "summary": _build_attendance_report_summary(logs),
    }


@router.get("/my/export")
def export_my_attendance_csv(
    from_date: str | None = None,
    to_date: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    member = (
        db.query(Member)
        .filter(Member.user_id == current_user.id, Member.organization_id == current_user.organization_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member profile not found.")

    query = db.query(AttendanceLog).filter(
        AttendanceLog.organization_id == current_user.organization_id,
        AttendanceLog.member_id == member.id,
    )
    if from_date:
        query = query.filter(AttendanceLog.attendance_date >= from_date)
    if to_date:
        query = query.filter(AttendanceLog.attendance_date <= to_date)
    logs = query.order_by(AttendanceLog.check_in_at.desc()).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        ["Date", "Member Code", "Name", "Status", "Check In (UTC)", "Check Out (UTC)", "Duration (min)", "Late (min)", "Early Leave (min)", "Credit", "Mode", "Confidence"]
    )
    for log in logs:
        writer.writerow(
            [
                log.attendance_date,
                member.member_code,
                member.full_name,
                log.status,
                log.check_in_at.isoformat() if log.check_in_at else "",
                log.check_out_at.isoformat() if log.check_out_at else "",
                log.duration_minutes if log.duration_minutes is not None else "",
                log.late_minutes or 0,
                log.early_leave_minutes or 0,
                log.attendance_credit if log.attendance_credit is not None else 1.0,
                log.capture_mode,
                f"{log.confidence_score:.3f}",
            ]
        )

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=my_attendance_{member.member_code}.csv"},
    )


@router.get("/member/{member_id}")
def get_member_attendance_report(
    member_id: str,
    from_date: str | None = None,
    to_date: str | None = None,
    status_filter: str | None = None,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    member = (
        db.query(Member)
        .filter(Member.id == member_id, Member.organization_id == current_user.organization_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found in your organization.")

    query = db.query(AttendanceLog).filter(
        AttendanceLog.organization_id == current_user.organization_id,
        AttendanceLog.member_id == member.id,
    )
    if from_date:
        query = query.filter(AttendanceLog.attendance_date >= from_date)
    if to_date:
        query = query.filter(AttendanceLog.attendance_date <= to_date)
    if status_filter:
        query = query.filter(AttendanceLog.status == status_filter)

    logs = query.order_by(AttendanceLog.check_in_at.desc()).limit(365).all()
    return {
        "member": {
            "id": member.id,
            "member_code": member.member_code,
            "full_name": member.full_name,
            "username": member.user.username if member.user else None,
            "email": member.email,
            "phone": member.phone,
            "group_name": member.group.name if member.group else None,
            "schedule_start": member.group.schedule_start if member.group else None,
            "schedule_end": member.group.schedule_end if member.group else None,
            "valid_until": member.valid_until,
            "custom_data": member.custom_data or {},
            "is_face_enrolled": member.is_face_enrolled,
            "enrolled_angles": member.enrolled_angles or [],
            "status": member.status,
            "created_at": member.created_at,
        },
        "logs": [_serialize_log(l, member) for l in logs],
        "summary": _build_attendance_report_summary(logs),
    }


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
    writer.writerow(
        [
            "Date",
            "Member Code",
            "Name",
            "Group",
            "Status",
            "Check In (UTC)",
            "Check Out (UTC)",
            "Duration (min)",
            "Late (min)",
            "Early Leave (min)",
            "Credit",
            "Mode",
            "Confidence",
        ]
    )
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
                log.duration_minutes if log.duration_minutes is not None else "",
                log.late_minutes or 0,
                log.early_leave_minutes or 0,
                log.attendance_credit if log.attendance_credit is not None else 1.0,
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
