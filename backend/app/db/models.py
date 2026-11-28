import json
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import relationship
from sqlalchemy.types import TypeDecorator

from app.db.session import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class EmbeddingVector(TypeDecorator):
    """Cross-DB 512-d face embedding column: pgvector Vector(512) on PostgreSQL, JSON on SQLite."""

    impl = JSON
    cache_ok = True

    def __init__(self, dim: int = 512):
        super().__init__()
        self.dim = dim

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            from pgvector.sqlalchemy import Vector
            return dialect.type_descriptor(Vector(self.dim))
        return dialect.type_descriptor(JSON())

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        vec = [float(x) for x in value]
        if dialect.name == "postgresql":
            return vec
        return vec

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, str):
            return [float(x) for x in json.loads(value)]
        return [float(x) for x in value]


class Organization(Base):
    __tablename__ = "organizations"

    id = Column(String(36), primary_key=True, default=_uuid)
    name = Column(String(180), nullable=False)
    slug = Column(String(80), unique=True, nullable=False, index=True)
    org_type = Column(String(40), nullable=False, default="company")
    terminology_config = Column(JSON, nullable=False, default=dict)
    member_form_schema = Column(JSON, nullable=False, default=list)
    attendance_policy = Column(JSON, nullable=False, default=dict)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    groups = relationship("Group", back_populates="organization", cascade="all, delete-orphan")
    users = relationship("User", back_populates="organization", cascade="all, delete-orphan")
    members = relationship("Member", back_populates="organization", cascade="all, delete-orphan")


class Group(Base):
    """Represents Team / Department / Class / Batch / Library Shift depending on org_type."""

    __tablename__ = "groups"
    __table_args__ = (
        UniqueConstraint("organization_id", "name", name="uq_group_org_name"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    code = Column(String(40), nullable=True)
    description = Column(Text, nullable=True)
    schedule_start = Column(String(10), nullable=True, default="09:00")
    schedule_end = Column(String(10), nullable=True, default="18:00")
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    organization = relationship("Organization", back_populates="groups")
    members = relationship("Member", back_populates="group")


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("organization_id", "username", name="uq_user_org_username"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    username = Column(String(100), nullable=False, index=True)
    email = Column(String(180), nullable=True)
    full_name = Column(String(160), nullable=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(30), nullable=False, default="member")  # org_admin | supervisor | member
    must_change_password = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    organization = relationship("Organization", back_populates="users")
    member_profile = relationship("Member", back_populates="user", uselist=False, cascade="all, delete-orphan")


class Member(Base):
    """Represents Employee / Student / Library Member / Coaching Student."""

    __tablename__ = "members"
    __table_args__ = (
        UniqueConstraint("organization_id", "member_code", name="uq_member_org_code"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    group_id = Column(String(36), ForeignKey("groups.id", ondelete="SET NULL"), nullable=True, index=True)

    member_code = Column(String(60), nullable=False, index=True)
    full_name = Column(String(160), nullable=False)
    email = Column(String(180), nullable=True)
    phone = Column(String(40), nullable=True)
    custom_data = Column(JSON, nullable=False, default=dict)
    valid_until = Column(String(20), nullable=True)  # YYYY-MM-DD optional expiry (Library/Coaching)

    is_face_enrolled = Column(Boolean, nullable=False, default=False)
    enrolled_angles = Column(JSON, nullable=False, default=list)
    status = Column(String(30), nullable=False, default="active")
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    organization = relationship("Organization", back_populates="members")
    user = relationship("User", back_populates="member_profile")
    group = relationship("Group", back_populates="members")
    embeddings = relationship("FaceEmbedding", back_populates="member", cascade="all, delete-orphan")
    attendance_logs = relationship("AttendanceLog", back_populates="member", cascade="all, delete-orphan")


class FaceEmbedding(Base):
    __tablename__ = "face_embeddings"
    __table_args__ = (
        Index("ix_face_org_member", "organization_id", "member_id"),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(String(36), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)

    angle_label = Column(String(30), nullable=False)  # front | left | right | up | down
    embedding = Column(EmbeddingVector(512), nullable=False)
    model_name = Column(String(60), nullable=False, default="arcface_512")
    quality_score = Column(Float, nullable=False, default=1.0)
    image_path = Column(String(300), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    member = relationship("Member", back_populates="embeddings")


class AttendanceLog(Base):
    __tablename__ = "attendance_logs"
    __table_args__ = (
        Index("ix_att_org_date", "organization_id", "attendance_date"),
        Index("ix_att_org_member_date", "organization_id", "member_id", "attendance_date"),
        Index(
            "uq_open_checkin_per_day",
            "organization_id",
            "member_id",
            "attendance_date",
            unique=True,
            sqlite_where=text("check_out_at IS NULL"),
            postgresql_where=text("check_out_at IS NULL"),
        ),
    )

    id = Column(String(36), primary_key=True, default=_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(String(36), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    group_id = Column(String(36), ForeignKey("groups.id", ondelete="SET NULL"), nullable=True)

    attendance_date = Column(String(12), nullable=False)  # YYYY-MM-DD in local org date
    check_in_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    check_out_at = Column(DateTime(timezone=True), nullable=True)
    duration_minutes = Column(Integer, nullable=True)
    late_minutes = Column(Integer, nullable=False, default=0)
    early_leave_minutes = Column(Integer, nullable=False, default=0)
    attendance_credit = Column(Float, nullable=False, default=1.0)
    status = Column(String(30), nullable=False, default="present")  # present | late | half_day | early_exit | short_attendance
    capture_mode = Column(String(30), nullable=False, default="self")  # self | kiosk | admin
    confidence_score = Column(Float, nullable=False, default=0.0)
    liveness_passed = Column(Boolean, nullable=False, default=True)
    notes = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    member = relationship("Member", back_populates="attendance_logs")
