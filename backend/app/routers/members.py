import secrets
import string
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import hash_password, require_admin
from app.db.models import Group, Member, Organization, User
from app.db.session import get_db
from app.schemas.common import MemberCreate, MemberUpdate

router = APIRouter(prefix="/api/members", tags=["Members"])


def _generate_temp_password(length: int = 10) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))


def _serialize_member(m: Member, group_name: str | None = None, user: User | None = None) -> dict:
    return {
        "id": m.id,
        "member_code": m.member_code,
        "full_name": m.full_name,
        "email": m.email,
        "phone": m.phone,
        "group_id": m.group_id,
        "group_name": group_name or (m.group.name if m.group else None),
        "username": user.username if user else (m.user.username if m.user else None),
        "role": user.role if user else (m.user.role if m.user else "member"),
        "custom_data": m.custom_data or {},
        "valid_until": m.valid_until,
        "is_face_enrolled": m.is_face_enrolled,
        "enrolled_angles": m.enrolled_angles or [],
        "status": m.status,
        "created_at": m.created_at,
    }


@router.get("")
def list_members(
    group_id: str | None = None,
    search: str | None = None,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(Member).filter(
        Member.organization_id == current_user.organization_id,
        Member.user.has(User.role != "org_admin"),
    )
    if group_id:
        query = query.filter(Member.group_id == group_id)
    members = query.order_by(Member.created_at.desc()).all()

    if search:
        q = search.strip().lower()
        members = [
            m
            for m in members
            if q in m.full_name.lower()
            or q in m.member_code.lower()
            or (m.email and q in m.email.lower())
            or (m.phone and q in m.phone.lower())
        ]

    return {"members": [_serialize_member(m) for m in members]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_member(
    payload: MemberCreate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    org = db.query(Organization).filter(Organization.id == org_id).first()

    # Cross-tenant guard: ensure group_id belongs to current org
    group_name = None
    if payload.group_id:
        group = db.query(Group).filter(Group.id == payload.group_id, Group.organization_id == org_id).first()
        if not group:
            raise HTTPException(status_code=404, detail="Selected group not found in this organization.")
        group_name = group.name

    # Generate member_code if omitted
    if payload.member_code and payload.member_code.strip():
        member_code = payload.member_code.strip().upper()
    else:
        existing_count = (
            db.query(Member)
            .filter(Member.organization_id == org_id, Member.user.has(User.role != "org_admin"))
            .count()
        )
        seq = existing_count + 1
        member_code = f"MEM-{seq:04d}"
        while (
            db.query(Member)
            .filter(Member.organization_id == org_id, Member.member_code == member_code)
            .first()
            is not None
        ):
            seq += 1
            member_code = f"MEM-{seq:04d}"

    if (
        db.query(Member)
        .filter(Member.organization_id == org_id, Member.member_code == member_code)
        .first()
        is not None
    ):
        raise HTTPException(status_code=409, detail=f"Member code '{member_code}' already exists.")

    username = (payload.username or member_code).strip().lower()
    if db.query(User).filter(User.organization_id == org_id, User.username == username).first():
        raise HTTPException(status_code=409, detail=f"Username '{username}' already exists in this organization.")

    temp_password = payload.password.strip() if payload.password and payload.password.strip() else _generate_temp_password()
    must_change = payload.password is None or not payload.password.strip()

    role = payload.role if payload.role in ("member", "supervisor") else "member"

    new_user = User(
        organization_id=org_id,
        username=username,
        email=payload.email.strip().lower() if payload.email else None,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(temp_password),
        role=role,
        must_change_password=must_change,
    )
    db.add(new_user)
    db.flush()

    new_member = Member(
        organization_id=org_id,
        user_id=new_user.id,
        group_id=payload.group_id,
        member_code=member_code,
        full_name=payload.full_name.strip(),
        email=new_user.email,
        phone=payload.phone.strip() if payload.phone else None,
        custom_data=payload.custom_data or {},
        valid_until=payload.valid_until,
    )
    db.add(new_member)
    db.commit()
    db.refresh(new_member)

    return {
        "member": _serialize_member(new_member, group_name=group_name, user=new_user),
        "credentials": {
            "org_slug": org.slug if org else "",
            "username": username,
            "temporary_password": temp_password,
            "must_change_password": must_change,
        },
    }


@router.patch("/{member_id}")
def update_member(
    member_id: str,
    payload: MemberUpdate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    member = db.query(Member).filter(Member.id == member_id, Member.organization_id == org_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")

    if payload.group_id is not None:
        if payload.group_id == "":
            member.group_id = None
        else:
            group = db.query(Group).filter(Group.id == payload.group_id, Group.organization_id == org_id).first()
            if not group:
                raise HTTPException(status_code=404, detail="Group not found.")
            member.group_id = group.id

    if payload.full_name is not None:
        cleaned_name = payload.full_name.strip()
        member.full_name = cleaned_name
        if member.user:
            member.user.full_name = cleaned_name
    if payload.email is not None:
        cleaned_email = payload.email.strip().lower() if payload.email else None
        member.email = cleaned_email
        if member.user:
            member.user.email = cleaned_email
    if payload.phone is not None:
        member.phone = payload.phone.strip() if payload.phone else None
    if payload.valid_until is not None:
        member.valid_until = payload.valid_until or None
    if payload.status is not None and payload.status in ("active", "inactive"):
        member.status = payload.status
        if member.user:
            member.user.is_active = payload.status == "active"
    if payload.custom_data is not None:
        merged = dict(member.custom_data or {})
        merged.update(payload.custom_data)
        member.custom_data = merged

    db.commit()
    db.refresh(member)
    return {"member": _serialize_member(member)}


@router.post("/{member_id}/reset-password")
def reset_member_password(
    member_id: str,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    member = db.query(Member).filter(Member.id == member_id, Member.organization_id == org_id).first()
    if not member or not member.user:
        raise HTTPException(status_code=404, detail="Member not found.")

    org = db.query(Organization).filter(Organization.id == org_id).first()
    temp_password = _generate_temp_password()
    member.user.password_hash = hash_password(temp_password)
    member.user.must_change_password = True
    db.commit()

    return {
        "credentials": {
            "org_slug": org.slug if org else "",
            "username": member.user.username,
            "temporary_password": temp_password,
            "must_change_password": True,
        }
    }


@router.delete("/{member_id}")
def delete_member(
    member_id: str,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    org_id = current_user.organization_id
    member = db.query(Member).filter(Member.id == member_id, Member.organization_id == org_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found.")
    if member.user and member.user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own admin account.")
    user = member.user
    db.delete(member)
    if user:
        db.delete(user)
    db.commit()
    return {"message": "Member deleted."}
