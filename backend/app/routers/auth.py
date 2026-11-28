import re
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.presets import get_preset
from app.core.security import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.db.models import Member, Organization, User
from app.db.session import get_db
from app.schemas.common import (
    AuthResponse,
    AuthUserSummary,
    ChangePasswordRequest,
    LoginRequest,
    OrgRegisterRequest,
    OrgSummary,
    SelfProfileUpdate,
)

SELF_EDITABLE_CUSTOM_KEYS = (
    "guardian_name",
    "guardian_phone",
    "parent_email",
    "emergency_contact",
    "address",
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug or "org"


def _build_auth_payload(user: User, org: Organization, db: Session) -> AuthResponse:
    member = db.query(Member).filter(Member.user_id == user.id, Member.organization_id == org.id).first()
    token = create_access_token(
        {
            "sub": user.id,
            "org_id": org.id,
            "role": user.role,
            "username": user.username,
        }
    )
    return AuthResponse(
        access_token=token,
        user=AuthUserSummary(
            id=user.id,
            username=user.username,
            email=user.email,
            role=user.role,
            must_change_password=user.must_change_password,
            member_id=member.id if member else None,
            member_code=member.member_code if member else None,
            full_name=member.full_name if member else (user.full_name or user.username),
            phone=member.phone if member else None,
            group_id=member.group_id if member else None,
            group_name=member.group.name if (member and member.group) else None,
            schedule_start=member.group.schedule_start if (member and member.group) else None,
            schedule_end=member.group.schedule_end if (member and member.group) else None,
            valid_until=member.valid_until if member else None,
            custom_data=(member.custom_data or {}) if member else {},
            status=member.status if member else ("active" if user.is_active else "inactive"),
            is_face_enrolled=member.is_face_enrolled if member else False,
            enrolled_angles=member.enrolled_angles if member else [],
            created_at=member.created_at if member else user.created_at,
        ),
        organization=OrgSummary(
            id=org.id,
            name=org.name,
            slug=org.slug,
            org_type=org.org_type,
            terminology_config=org.terminology_config,
            member_form_schema=org.member_form_schema,
            attendance_policy=org.attendance_policy,
        ),
    )


@router.post("/register-org", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register_organization(payload: OrgRegisterRequest, db: Session = Depends(get_db)):
    base_slug = _slugify(payload.org_slug or payload.org_name)
    slug = base_slug
    counter = 1
    while db.query(Organization).filter(Organization.slug == slug).first() is not None:
        counter += 1
        slug = f"{base_slug}-{counter}"

    preset = get_preset(payload.org_type)
    org = Organization(
        name=payload.org_name.strip(),
        slug=slug,
        org_type=preset["key"],
        terminology_config=preset["terminology"],
        member_form_schema=preset["member_form_schema"],
        attendance_policy=preset["attendance_policy"],
    )
    db.add(org)
    db.flush()

    admin_user = User(
        organization_id=org.id,
        username=payload.admin_username.strip().lower(),
        email=payload.admin_email.strip().lower() if payload.admin_email else None,
        full_name=payload.admin_name.strip(),
        password_hash=hash_password(payload.password),
        role="org_admin",
        must_change_password=False,
    )
    db.add(admin_user)
    db.commit()
    db.refresh(org)
    db.refresh(admin_user)

    return _build_auth_payload(admin_user, org, db)


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    org_slug = _slugify(payload.org_slug)
    org = db.query(Organization).filter(Organization.slug == org_slug, Organization.is_active.is_(True)).first()
    if not org:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid organization code or credentials.")

    uname = payload.username.strip().lower()
    user = (
        db.query(User)
        .filter(
            User.organization_id == org.id,
            (User.username == uname) | (User.email == uname),
            User.is_active.is_(True),
        )
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid organization code or credentials.")

    return _build_auth_payload(user, org, db)


@router.get("/me", response_model=AuthResponse)
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    org = db.query(Organization).filter(Organization.id == current_user.organization_id).first()
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found.")
    return _build_auth_payload(current_user, org, db)


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")

    current_user.password_hash = hash_password(payload.new_password)
    current_user.must_change_password = False
    db.commit()
    return {"message": "Password updated successfully.", "must_change_password": False}


def _validate_optional_email(value: str | None, field_label: str) -> str | None:
    if value is None:
        return None
    cleaned = value.strip().lower()
    if not cleaned:
        return None
    if "@" not in cleaned or "." not in cleaned.split("@")[-1]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Please enter a valid {field_label}.")
    return cleaned


@router.patch("/me/profile", response_model=AuthResponse)
def update_my_profile(
    payload: SelfProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    org = db.query(Organization).filter(Organization.id == current_user.organization_id).first()
    if not org:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found.")

    member = (
        db.query(Member)
        .filter(Member.user_id == current_user.id, Member.organization_id == org.id)
        .first()
    )

    if payload.full_name is not None:
        cleaned_name = payload.full_name.strip()
        if len(cleaned_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Full name must be at least 2 characters.",
            )
        current_user.full_name = cleaned_name
        if member:
            member.full_name = cleaned_name

    if payload.email is not None:
        cleaned_email = _validate_optional_email(payload.email, "contact email")
        current_user.email = cleaned_email
        if member:
            member.email = cleaned_email

    if payload.phone is not None and member:
        member.phone = payload.phone.strip() or None

    if member:
        merged_custom = dict(member.custom_data or {})
        for key in SELF_EDITABLE_CUSTOM_KEYS:
            val = getattr(payload, key)
            if val is None:
                continue
            if key == "parent_email":
                cleaned_val = _validate_optional_email(val, "parent email")
            else:
                cleaned_val = val.strip() or None
            if cleaned_val:
                merged_custom[key] = cleaned_val
            else:
                merged_custom.pop(key, None)
        member.custom_data = merged_custom

    db.commit()
    db.refresh(current_user)
    return _build_auth_payload(current_user, org, db)
