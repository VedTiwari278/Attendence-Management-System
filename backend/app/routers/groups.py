from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import get_current_user, require_admin
from app.db.models import Group, Member, User
from app.db.session import get_db
from app.schemas.common import GroupCreate, GroupUpdate

router = APIRouter(prefix="/api/groups", tags=["Groups"])


@router.get("")
def list_groups(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    groups = (
        db.query(Group)
        .filter(Group.organization_id == current_user.organization_id)
        .order_by(Group.name.asc())
        .all()
    )
    results = []
    for g in groups:
        member_count = (
            db.query(Member)
            .filter(
                Member.organization_id == current_user.organization_id,
                Member.group_id == g.id,
                Member.user.has(User.role != "org_admin"),
            )
            .count()
        )
        results.append(
            {
                "id": g.id,
                "name": g.name,
                "code": g.code,
                "description": g.description,
                "schedule_start": g.schedule_start,
                "schedule_end": g.schedule_end,
                "member_count": member_count,
                "created_at": g.created_at,
            }
        )
    return {"groups": results}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_group(
    payload: GroupCreate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    existing = (
        db.query(Group)
        .filter(Group.organization_id == current_user.organization_id, Group.name == payload.name.strip())
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="A group with this name already exists in your organization.")

    group = Group(
        organization_id=current_user.organization_id,
        name=payload.name.strip(),
        code=payload.code.strip() if payload.code else None,
        description=payload.description,
        schedule_start=payload.schedule_start,
        schedule_end=payload.schedule_end,
    )
    db.add(group)
    db.commit()
    db.refresh(group)
    return {
        "id": group.id,
        "name": group.name,
        "code": group.code,
        "description": group.description,
        "schedule_start": group.schedule_start,
        "schedule_end": group.schedule_end,
        "member_count": 0,
    }


@router.patch("/{group_id}")
def update_group(
    group_id: str,
    payload: GroupUpdate,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    group = (
        db.query(Group)
        .filter(Group.id == group_id, Group.organization_id == current_user.organization_id)
        .first()
    )
    if not group:
        raise HTTPException(status_code=404, detail="Group not found.")

    if payload.name is not None:
        group.name = payload.name.strip()
    if payload.code is not None:
        group.code = payload.code.strip()
    if payload.description is not None:
        group.description = payload.description
    if payload.schedule_start is not None:
        group.schedule_start = payload.schedule_start
    if payload.schedule_end is not None:
        group.schedule_end = payload.schedule_end

    db.commit()
    db.refresh(group)
    return {
        "id": group.id,
        "name": group.name,
        "code": group.code,
        "description": group.description,
        "schedule_start": group.schedule_start,
        "schedule_end": group.schedule_end,
    }


@router.delete("/{group_id}")
def delete_group(
    group_id: str,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    group = (
        db.query(Group)
        .filter(Group.id == group_id, Group.organization_id == current_user.organization_id)
        .first()
    )
    if not group:
        raise HTTPException(status_code=404, detail="Group not found.")
    db.delete(group)
    db.commit()
    return {"message": "Group deleted."}
