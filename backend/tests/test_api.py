import asyncio
import base64
import io
import os
import shutil
import sys
from pathlib import Path

import httpx
import pytest
from PIL import Image, ImageDraw

# Ensure backend root is importable
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

os.environ["DATABASE_URL"] = f"sqlite:///{BACKEND_DIR / 'test_ams.db'}"
os.environ["MODEL_DIR"] = str(BACKEND_DIR / "models")
os.environ["UPLOAD_DIR"] = str(BACKEND_DIR / "test_uploads")
os.environ["REQUIRE_LIVENESS"] = "true"

from app.db.session import engine as db_engine, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.face_engine import get_face_engine  # noqa: E402


def _make_synthetic_face_b64(seed_offset: int = 0) -> str:
    """Create a synthetic high-contrast face-like test image for pipeline integration tests."""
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


@pytest.fixture(scope="module", autouse=True)
def setup_test_db():
    test_db = BACKEND_DIR / "test_ams.db"
    test_uploads = BACKEND_DIR / "test_uploads"
    if test_db.exists():
        test_db.unlink()
    init_db()
    yield
    db_engine.dispose()
    if test_db.exists():
        test_db.unlink()
    shutil.rmtree(test_uploads, ignore_errors=True)


def test_multi_tenant_isolation_and_full_flow(monkeypatch):
    engine = get_face_engine()
    assert engine.active_model_name == "arcface_w600k_mbf"
    assert engine.has_yunet is True

    orig_analyze = engine.analyze_image

    def patched_analyze(image_base64: str, allow_center_crop_fallback: bool = False):
        return orig_analyze(image_base64, allow_center_crop_fallback=True)

    monkeypatch.setattr(engine, "analyze_image", patched_analyze)

    async def run_flow():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            health = await client.get("/api/health")
            assert health.status_code == 200
            assert health.json()["face_model"] == "arcface_w600k_mbf"

            # 1. Register Org A (School) & Org B (Company)
            r1 = await client.post(
                "/api/auth/register-org",
                json={
                    "org_name": "Sunrise Public School",
                    "org_type": "school",
                    "admin_name": "Principal Sharma",
                    "admin_username": "principal",
                    "password": "Password123!",
                },
            )
            assert r1.status_code == 201, r1.text
            org_a = r1.json()
            assert org_a["organization"]["terminology_config"]["member_label"] == "Student"
            headers_a = {"Authorization": f"Bearer {org_a['access_token']}"}

            r2 = await client.post(
                "/api/auth/register-org",
                json={
                    "org_name": "TechNova Corp",
                    "org_type": "company",
                    "admin_name": "HR Priya",
                    "admin_username": "hradmin",
                    "password": "Password123!",
                },
            )
            assert r2.status_code == 201, r2.text
            org_b = r2.json()
            assert org_b["organization"]["terminology_config"]["member_label"] == "Employee"
            headers_b = {"Authorization": f"Bearer {org_b['access_token']}"}

            # 2. Org A creates Class 10-A and adds Student Aarav
            g_res = await client.post(
                "/api/groups",
                json={"name": "Class 10-A", "schedule_start": "08:00"},
                headers=headers_a,
            )
            assert g_res.status_code == 201
            group_a_id = g_res.json()["id"]

            m_res = await client.post(
                "/api/members",
                json={
                    "full_name": "Aarav Verma",
                    "group_id": group_a_id,
                    "phone": "9876543210",
                    "custom_data": {
                        "roll_number": "10A-01",
                        "guardian_name": "Rakesh Verma",
                        "guardian_phone": "9876543211",
                    },
                },
                headers=headers_a,
            )
            assert m_res.status_code == 201, m_res.text
            student_a = m_res.json()["member"]
            creds_a = m_res.json()["credentials"]
            assert creds_a["must_change_password"] is True

            # 3. Multi-tenant isolation check: Org B admin CANNOT see or enroll Org A's student
            list_b = await client.get("/api/members", headers=headers_b)
            assert list_b.status_code == 200
            assert all(m["id"] != student_a["id"] for m in list_b.json()["members"])

            cross_enroll = await client.post(
                "/api/faces/enroll",
                json={
                    "member_id": student_a["id"],
                    "frames": [{"angle_label": "front", "image_base64": _make_synthetic_face_b64()}],
                },
                headers=headers_b,
            )
            assert cross_enroll.status_code == 404

            # 4. Student logs in with Org-issued credentials, changes password, and self-enrolls multi-angle
            login_a = await client.post(
                "/api/auth/login",
                json={
                    "org_slug": creds_a["org_slug"],
                    "username": creds_a["username"],
                    "password": creds_a["temporary_password"],
                },
            )
            assert login_a.status_code == 200
            student_headers = {"Authorization": f"Bearer {login_a.json()['access_token']}"}

            chpwd = await client.post(
                "/api/auth/change-password",
                json={
                    "current_password": creds_a["temporary_password"],
                    "new_password": "NewStudentPass99!",
                },
                headers=student_headers,
            )
            assert chpwd.status_code == 200

            face_img = _make_synthetic_face_b64()
            enroll_res = await client.post(
                "/api/faces/enroll",
                json={
                    "frames": [
                        {"angle_label": "front", "image_base64": face_img},
                        {"angle_label": "left", "image_base64": face_img},
                        {"angle_label": "right", "image_base64": face_img},
                    ]
                },
                headers=student_headers,
            )
            assert enroll_res.status_code == 200, enroll_res.text
            assert set(enroll_res.json()["enrolled_angles"]) == {"front", "left", "right"}

            # 5. Kiosk attendance in Org A succeeds, while Kiosk attendance in Org B MUST NOT match Org A's student!
            att_ok = await client.post(
                "/api/attendance/mark",
                json={
                    "image_base64": face_img,
                    "capture_mode": "kiosk",
                    "liveness_verified_client": True,
                    "local_date": "2026-11-28",
                    "local_time": "08:05",
                },
                headers=headers_a,
            )
            assert att_ok.status_code == 200, att_ok.text
            assert att_ok.json()["event"] == "check_in"
            assert att_ok.json()["log"]["member_id"] == student_a["id"]

            att_cross = await client.post(
                "/api/attendance/mark",
                json={
                    "image_base64": face_img,
                    "capture_mode": "kiosk",
                    "liveness_verified_client": True,
                },
                headers=headers_b,
            )
            assert att_cross.status_code == 401

            # 6. Dashboard stats, Admin Member Profile & Report, and CSV export check
            dash = await client.get("/api/org/dashboard?date=2026-11-28", headers=headers_a)
            assert dash.status_code == 200
            assert dash.json()["present_today"] == 1

            member_rep = await client.get(f"/api/attendance/member/{student_a['id']}", headers=headers_a)
            assert member_rep.status_code == 200, member_rep.text
            assert member_rep.json()["member"]["id"] == student_a["id"]
            assert len(member_rep.json()["logs"]) == 1

            # Cross-tenant guard: Org B cannot read Org A's member attendance report
            cross_rep = await client.get(f"/api/attendance/member/{student_a['id']}", headers=headers_b)
            assert cross_rep.status_code == 404

            csv_res = await client.get("/api/attendance/export?date=2026-11-28", headers=headers_a)
            assert csv_res.status_code == 200
            assert "Aarav Verma" in csv_res.text

            # 7. Self profile update: member updates name/contact/email/parents, CANNOT modify admin fields
            prof_ok = await client.patch(
                "/api/auth/me/profile",
                json={
                    "full_name": "Aarav K. Verma",
                    "phone": "9998887776",
                    "email": "aarav.verma@example.com",
                    "guardian_name": "Rakesh K. Verma",
                    "guardian_phone": "9998887770",
                    "parent_email": "rakesh.verma@example.com",
                    "emergency_contact": "9811122233",
                    "address": "Sector 14, Gurgaon",
                },
                headers=student_headers,
            )
            assert prof_ok.status_code == 200, prof_ok.text
            upd_user = prof_ok.json()["user"]
            assert upd_user["full_name"] == "Aarav K. Verma"
            assert upd_user["email"] == "aarav.verma@example.com"
            assert upd_user["phone"] == "9998887776"
            assert upd_user["custom_data"]["roll_number"] == "10A-01"
            assert upd_user["custom_data"]["guardian_name"] == "Rakesh K. Verma"
            assert upd_user["custom_data"]["parent_email"] == "rakesh.verma@example.com"
            assert upd_user["custom_data"]["address"] == "Sector 14, Gurgaon"

            # Attempt to tamper with admin-assigned fields (member_code, group_id, role, status, roll_number)
            for forbidden_payload in [
                {"member_code": "HACKED-01"},
                {"username": "hacker"},
                {"role": "org_admin"},
                {"group_id": ""},
                {"status": "inactive"},
                {"roll_number": "99Z-99"},
                {"custom_data": {"roll_number": "99Z-99"}},
            ]:
                bad_res = await client.patch(
                    "/api/auth/me/profile",
                    json=forbidden_payload,
                    headers=student_headers,
                )
                assert bad_res.status_code == 422

    asyncio.run(run_flow())
