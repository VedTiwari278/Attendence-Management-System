import base64
import io
import os
import shutil
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException
from PIL import Image, ImageDraw

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

os.environ["DATABASE_URL"] = f"sqlite:///{BACKEND_DIR / 'test_ams_sync.db'}"
os.environ["MODEL_DIR"] = str(BACKEND_DIR / "models")
os.environ["UPLOAD_DIR"] = str(BACKEND_DIR / "test_uploads_sync")
os.environ["REQUIRE_LIVENESS"] = "true"

from app.core.security import decode_access_token, get_current_user  # noqa: E402
from app.db.models import User  # noqa: E402
from app.db.session import SessionLocal, engine as db_engine, init_db  # noqa: E402
from app.routers.attendance import export_attendance_csv, get_member_attendance_report, mark_attendance, my_attendance  # noqa: E402
from app.routers.auth import change_password, login, register_organization  # noqa: E402
from app.routers.faces import enroll_face_angles, identify_face  # noqa: E402
from app.routers.groups import create_group  # noqa: E402
from app.routers.members import create_member, list_members  # noqa: E402
from app.routers.org import get_dashboard_stats  # noqa: E402
from app.schemas.common import (  # noqa: E402
    AttendanceMarkRequest,
    ChangePasswordRequest,
    FaceEnrollRequest,
    FaceFrameItem,
    FaceIdentifyRequest,
    GroupCreate,
    LoginRequest,
    MemberCreate,
    OrgRegisterRequest,
)
from app.services.face_engine import get_face_engine  # noqa: E402


def _make_synthetic_face_b64(seed_offset: int = 0) -> str:
    img = Image.new("RGB", (240, 240), (210, 190, 175))
    draw = ImageDraw.Draw(img)
    draw.ellipse((55, 40, 185, 200), fill=(225 - seed_offset, 185, 160), outline=(90, 60, 45), width=3)
    draw.ellipse((85, 90, 108, 108), fill=(30, 30, 30))
    draw.ellipse((132, 90, 155, 108), fill=(30, 30, 30))
    draw.polygon([(120, 105), (110, 140), (130, 140)], fill=(185, 145, 120))
    draw.arc((95, 145, 145, 175), start=0, end=180, fill=(140, 50, 50), width=4)

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


@pytest.fixture(scope="module")
def db():
    test_db = BACKEND_DIR / "test_ams_sync.db"
    test_uploads = BACKEND_DIR / "test_uploads_sync"
    if test_db.exists():
        test_db.unlink()
    init_db()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
        db_engine.dispose()
        if test_db.exists():
            test_db.unlink()
        shutil.rmtree(test_uploads, ignore_errors=True)


def test_end_to_end_multi_tenant_and_arcface_pipeline(db, monkeypatch):
    engine = get_face_engine()
    assert engine.active_model_name == "arcface_w600k_mbf"
    assert engine.has_yunet is True

    orig_analyze = engine.analyze_image
    monkeypatch.setattr(
        engine,
        "analyze_image",
        lambda b64, allow_center_crop_fallback=False: orig_analyze(b64, allow_center_crop_fallback=True),
    )

    # 1. Register School (Org A) & Company (Org B)
    org_a = register_organization(
        OrgRegisterRequest(
            org_name="Sunrise Public School",
            org_type="school",
            admin_name="Principal Sharma",
            admin_username="principal",
            password="Password123!",
        ),
        db=db,
    )
    assert org_a.organization.terminology_config["member_label"] == "Student"
    payload_a = decode_access_token(org_a.access_token)
    admin_a = db.query(User).filter(User.id == payload_a["sub"]).first()

    org_b = register_organization(
        OrgRegisterRequest(
            org_name="TechNova Corp",
            org_type="company",
            admin_name="HR Priya",
            admin_username="hradmin",
            password="Password123!",
        ),
        db=db,
    )
    assert org_b.organization.terminology_config["member_label"] == "Employee"
    payload_b = decode_access_token(org_b.access_token)
    admin_b = db.query(User).filter(User.id == payload_b["sub"]).first()

    # 2. Org A creates Class 10-A (19:30 evening batch) and adds Student Aarav
    #    Also verify Org Admin does NOT appear in list_members or dashboard total_members!
    group_a = create_group(GroupCreate(name="Class 10-A", schedule_start="19:30", schedule_end="21:30"), current_user=admin_a, db=db)
    assert list_members(current_user=admin_a, db=db)["members"] == []

    created = create_member(
        MemberCreate(
            full_name="Aarav Verma",
            group_id=group_a["id"],
            phone="9876543210",
            custom_data={"roll_number": "10A-01", "guardian_name": "Rakesh Verma", "guardian_phone": "9876543211"},
        ),
        current_user=admin_a,
        db=db,
    )
    student_a = created["member"]
    creds_a = created["credentials"]
    assert creds_a["must_change_password"] is True
    assert len(list_members(current_user=admin_a, db=db)["members"]) == 1

    # 3. Cross-tenant isolation: Org B admin CANNOT list or enroll Org A's student
    members_b = list_members(current_user=admin_b, db=db)["members"]
    assert all(m["id"] != student_a["id"] for m in members_b)

    with pytest.raises(HTTPException) as exc_cross:
        enroll_face_angles(
            FaceEnrollRequest(
                member_id=student_a["id"],
                frames=[FaceFrameItem(angle_label="front", image_base64=_make_synthetic_face_b64())],
            ),
            current_user=admin_b,
            db=db,
        )
    assert exc_cross.value.status_code == 404

    # 4. Student logs in with Org-issued credentials, changes password, and self-enrolls multi-angle
    login_res = login(
        LoginRequest(
            org_slug=creds_a["org_slug"],
            username=creds_a["username"],
            password=creds_a["temporary_password"],
        ),
        db=db,
    )
    student_payload = decode_access_token(login_res.access_token)
    student_user = db.query(User).filter(User.id == student_payload["sub"]).first()

    change_password(
        ChangePasswordRequest(
            current_password=creds_a["temporary_password"],
            new_password="NewStudentPass99!",
        ),
        current_user=student_user,
        db=db,
    )
    assert student_user.must_change_password is False

    face_img = _make_synthetic_face_b64()
    enroll_res = enroll_face_angles(
        FaceEnrollRequest(
            frames=[
                FaceFrameItem(angle_label="front", image_base64=face_img),
                FaceFrameItem(angle_label="left", image_base64=face_img),
                FaceFrameItem(angle_label="right", image_base64=face_img),
            ]
        ),
        current_user=student_user,
        db=db,
    )
    assert set(enroll_res["enrolled_angles"]) == {"front", "left", "right"}

    # 5. Live AR identify_face before attendance (Org A finds student, Org B does not)
    id_a = identify_face(
        FaceIdentifyRequest(image_base64=face_img, mode="kiosk", local_date="2026-11-28"),
        current_user=admin_a,
        db=db,
    )
    assert id_a["matched"] is True
    assert id_a["member"]["full_name"] == "Aarav Verma"
    assert id_a["today_status"]["state"] == "not_marked"
    assert "face_box" in id_a

    id_b = identify_face(
        FaceIdentifyRequest(image_base64=face_img, mode="kiosk", local_date="2026-11-28"),
        current_user=admin_b,
        db=db,
    )
    assert id_b["matched"] is False

    # 6. Liveness guard check: fails when liveness_verified_client=False
    with pytest.raises(HTTPException) as exc_liveness:
        mark_attendance(
            AttendanceMarkRequest(
                image_base64=face_img,
                capture_mode="kiosk",
                liveness_verified_client=False,
            ),
            current_user=admin_a,
            db=db,
        )
    assert exc_liveness.value.status_code == 400

    # 7. Kiosk attendance in Org A at 19:40 (within 15-min grace of 19:30 batch start -> PRESENT, not LATE!)
    #    while Kiosk attendance in Org B MUST NOT match Org A's student!
    att_ok = mark_attendance(
        AttendanceMarkRequest(
            image_base64=face_img,
            capture_mode="kiosk",
            liveness_verified_client=True,
            local_date="2026-11-28",
            local_time="19:40",
        ),
        current_user=admin_a,
        db=db,
    )
    assert att_ok["event"] == "check_in"
    assert att_ok["log"]["member_id"] == student_a["id"]
    assert att_ok["log"]["status"] == "present"
    assert att_ok["confidence"] > 0.9

    # 7b. Repeat check-in while already checked in MUST BE BLOCKED (409 Conflict)
    with pytest.raises(HTTPException) as exc_dup_checkin:
        mark_attendance(
            AttendanceMarkRequest(
                image_base64=face_img,
                capture_mode="kiosk",
                action="check_in",
                liveness_verified_client=True,
                local_date="2026-11-28",
                local_time="19:42",
            ),
            current_user=admin_a,
            db=db,
        )
    assert exc_dup_checkin.value.status_code == 409

    # 7c. Auto-scan within 30s cooldown returns already_checked_in (does NOT create 2nd check-in or instant check-out)
    att_cooldown = mark_attendance(
        AttendanceMarkRequest(
            image_base64=face_img,
            capture_mode="kiosk",
            action="auto",
            liveness_verified_client=True,
            local_date="2026-11-28",
            local_time="19:42",
        ),
        current_user=admin_a,
        db=db,
    )
    assert att_cooldown["event"] == "already_checked_in"

    with pytest.raises(HTTPException) as exc_tenant_face:
        mark_attendance(
            AttendanceMarkRequest(
                image_base64=face_img,
                capture_mode="kiosk",
                liveness_verified_client=True,
            ),
            current_user=admin_b,
            db=db,
        )
    assert exc_tenant_face.value.status_code == 401

    # 8. Live AR identify_face reflects checked_in state, then explicit check_out calculates duration & early leave
    id_after = identify_face(
        FaceIdentifyRequest(image_base64=face_img, mode="kiosk", local_date="2026-11-28"),
        current_user=admin_a,
        db=db,
    )
    assert id_after["matched"] is True
    assert id_after["today_status"]["state"] == "checked_in"

    att_out = mark_attendance(
        AttendanceMarkRequest(
            image_base64=face_img,
            capture_mode="kiosk",
            action="check_out",
            liveness_verified_client=True,
            local_date="2026-11-28",
            local_time="20:00",
        ),
        current_user=admin_a,
        db=db,
    )
    assert att_out["event"] == "check_out"
    assert att_out["log"]["early_leave_minutes"] == 90  # 21:30 end - 20:00 checkout
    assert att_out["log"]["status"] == "short_attendance"  # < 50% of 120m scheduled class
    assert att_out["log"]["attendance_credit"] == 0.0

    # 9. Member detailed profile & attendance report + Admin report endpoint + isolation check
    my_rep = my_attendance(current_user=student_user, db=db)
    assert my_rep["summary"]["total_records"] == 1
    assert my_rep["summary"]["short_attendance_count"] == 1

    admin_rep = get_member_attendance_report(member_id=student_a["id"], current_user=admin_a, db=db)
    assert admin_rep["member"]["member_code"] == student_a["member_code"]
    assert admin_rep["summary"]["early_exit_count"] == 0
    assert admin_rep["summary"]["total_early_leave_minutes"] == 90

    with pytest.raises(HTTPException) as exc_rep_cross:
        get_member_attendance_report(member_id=student_a["id"], current_user=admin_b, db=db)
    assert exc_rep_cross.value.status_code == 404

    # 10. Dashboard stats (total_members must be 1, excluding org_admin)
    dash = get_dashboard_stats(date="2026-11-28", current_user=admin_a, db=db)
    assert dash["total_members"] == 1
    assert dash["present_today"] == 1
    assert dash["ai_model"] == "arcface_w600k_mbf"
