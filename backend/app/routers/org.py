from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.presets import INDUSTRY_PRESETS
from app.core.security import get_current_user, require_admin, require_org_admin
from app.db.models import AttendanceLog, Group, Member, Organization, User
from app.db.session import get_db
from app.schemas.common import OrgSettingsUpdate, OrgSummary
from app.services.face_engine import get_face_engine

router = APIRouter(prefix="/api/org", tags=["Organization"])


@router.get("/presets")
def list_industry_presets():
    return {"presets": list(INDUSTRY_PRESETS.values())}


@router.get("/settings", response_model=OrgSummary)
def get_org_settings(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org = db.query(Organization).filter(Organization.id == current_user.organization_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found.")
    return OrgSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        org_type=org.org_type,
        terminology_config=org.terminology_config,
        member_form_schema=org.member_form_schema,
        attendance_policy=org.attendance_policy,
    )


@router.patch("/settings", response_model=OrgSummary)
def update_org_settings(
    payload: OrgSettingsUpdate,
    current_user: User = Depends(require_org_admin),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == current_user.organization_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found.")

    if payload.name is not None:
        org.name = payload.name.strip()
    if payload.terminology_config is not None:
        merged = dict(org.terminology_config or {})
        merged.update(payload.terminology_config)
        org.terminology_config = merged
    if payload.member_form_schema is not None:
        org.member_form_schema = payload.member_form_schema
    if payload.attendance_policy is not None:
        merged_policy = dict(org.attendance_policy or {})
        merged_policy.update(payload.attendance_policy)
        org.attendance_policy = merged_policy

    db.commit()
    db.refresh(org)
    return OrgSummary(
        id=org.id,
        name=org.name,
        slug=org.slug,
        org_type=org.org_type,
        terminology_config=org.terminology_config,
        member_form_schema=org.member_form_schema,
        attendance_policy=org.attendance_policy,
    )


@router.get("/dashboard")
def get_dashboard_stats(
    date: str | None = None,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    today_str = date or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    total_members = (
        db.query(Member)
        .filter(
            Member.organization_id == org_id,
            Member.status == "active",
            Member.user.has(User.role != "org_admin"),
        )
        .count()
    )
    enrolled_faces = (
        db.query(Member)
        .filter(
            Member.organization_id == org_id,
            Member.status == "active",
            Member.is_face_enrolled.is_(True),
            Member.user.has(User.role != "org_admin"),
        )
        .count()
    )
    total_groups = db.query(Group).filter(Group.organization_id == org_id).count()

    today_logs = (
        db.query(AttendanceLog)
        .filter(AttendanceLog.organization_id == org_id, AttendanceLog.attendance_date == today_str)
        .all()
    )
    present_member_ids = {log.member_id for log in today_logs}
    late_count = sum(1 for log in today_logs if log.status == "late")

    engine = get_face_engine()

    return {
        "date": today_str,
        "total_members": total_members,
        "enrolled_faces": enrolled_faces,
        "pending_face_enrollment": max(0, total_members - enrolled_faces),
        "total_groups": total_groups,
        "present_today": len(present_member_ids),
        "late_today": late_count,
        "absent_today": max(0, total_members - len(present_member_ids)),
        "ai_model": engine.active_model_name,
        "yunet_detector_active": engine.has_yunet,
    }
