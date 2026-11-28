from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class OrgRegisterRequest(BaseModel):
    org_name: str = Field(min_length=2, max_length=180)
    org_slug: Optional[str] = Field(default=None, max_length=80)
    org_type: str = Field(default="company")  # company | school | coaching | library | custom
    admin_name: str = Field(min_length=2, max_length=160)
    admin_username: str = Field(min_length=3, max_length=100)
    admin_email: Optional[str] = None
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    org_slug: str = Field(min_length=2, max_length=80)
    username: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6, max_length=128)


class SelfProfileUpdate(BaseModel):
    """Only personal & parent/contact details are user-editable; org-admin fields are rejected."""

    model_config = ConfigDict(extra="forbid")

    full_name: Optional[str] = Field(default=None, max_length=160)
    email: Optional[str] = Field(default=None, max_length=180)
    phone: Optional[str] = Field(default=None, max_length=40)
    guardian_name: Optional[str] = Field(default=None, max_length=160)
    guardian_phone: Optional[str] = Field(default=None, max_length=40)
    parent_email: Optional[str] = Field(default=None, max_length=180)
    emergency_contact: Optional[str] = Field(default=None, max_length=160)
    address: Optional[str] = Field(default=None, max_length=400)


class OrgSettingsUpdate(BaseModel):
    name: Optional[str] = None
    terminology_config: Optional[Dict[str, Any]] = None
    member_form_schema: Optional[List[Dict[str, Any]]] = None
    attendance_policy: Optional[Dict[str, Any]] = None


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    code: Optional[str] = None
    description: Optional[str] = None
    schedule_start: Optional[str] = "09:00"
    schedule_end: Optional[str] = "18:00"


class GroupUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    schedule_start: Optional[str] = None
    schedule_end: Optional[str] = None


class MemberCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    member_code: Optional[str] = None
    group_id: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    role: str = Field(default="member")  # member | supervisor
    username: Optional[str] = None
    password: Optional[str] = None  # If omitted, backend generates a temporary password
    valid_until: Optional[str] = None
    custom_data: Dict[str, Any] = Field(default_factory=dict)


class MemberUpdate(BaseModel):
    full_name: Optional[str] = None
    group_id: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    valid_until: Optional[str] = None
    status: Optional[str] = None
    custom_data: Optional[Dict[str, Any]] = None


class FaceFrameItem(BaseModel):
    angle_label: str = Field(description="front | left | right | up | down")
    image_base64: str


class FaceEnrollRequest(BaseModel):
    member_id: Optional[str] = None  # Admin provides member_id; Member portal uses current user's member_id
    frames: List[FaceFrameItem] = Field(min_length=1, max_length=10)


class FaceIdentifyRequest(BaseModel):
    image_base64: str
    mode: str = Field(default="kiosk")  # kiosk | self
    local_date: Optional[str] = None


class AttendanceMarkRequest(BaseModel):
    image_base64: str
    capture_mode: str = Field(default="self")  # self | kiosk | admin
    action: str = Field(default="auto")  # auto | check_in | check_out
    liveness_verified_client: bool = False
    liveness_checks: Optional[List[str]] = None
    notes: Optional[str] = None
    local_date: Optional[str] = None
    local_time: Optional[str] = None


class OrgSummary(BaseModel):
    id: str
    name: str
    slug: str
    org_type: str
    terminology_config: Dict[str, Any]
    member_form_schema: List[Dict[str, Any]]
    attendance_policy: Dict[str, Any]


class AuthUserSummary(BaseModel):
    id: str
    username: str
    email: Optional[str]
    role: str
    must_change_password: bool
    member_id: Optional[str] = None
    member_code: Optional[str] = None
    full_name: Optional[str] = None
    phone: Optional[str] = None
    group_id: Optional[str] = None
    group_name: Optional[str] = None
    schedule_start: Optional[str] = None
    schedule_end: Optional[str] = None
    valid_until: Optional[str] = None
    custom_data: Dict[str, Any] = Field(default_factory=dict)
    status: Optional[str] = None
    is_face_enrolled: bool = False
    enrolled_angles: List[str] = Field(default_factory=list)
    created_at: Optional[datetime] = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: AuthUserSummary
    organization: OrgSummary
    created_at: Optional[datetime] = None
