"""Industry presets enabling one codebase to serve Companies, Schools, Coaching, Libraries, and custom businesses."""

from copy import deepcopy
from typing import Any, Dict

INDUSTRY_PRESETS: Dict[str, Dict[str, Any]] = {
    "company": {
        "key": "company",
        "display_name": "Company / Corporate",
        "description": "Teams, Employees, Check-In/Check-Out duration tracking, WFO/Hybrid self-portal or office kiosk.",
        "terminology": {
            "org_label": "Company",
            "group_label": "Team / Department",
            "group_plural": "Teams & Departments",
            "member_label": "Employee",
            "member_plural": "Employees",
            "id_label": "Employee ID",
            "supervisor_label": "Team Lead / HR",
        },
        "member_form_schema": [
            {"key": "designation", "label": "Designation", "type": "text", "required": True},
            {"key": "work_mode", "label": "Work Mode", "type": "select", "options": ["On-Site", "Hybrid", "Remote"], "required": False},
            {"key": "joining_date", "label": "Joining Date", "type": "date", "required": False},
        ],
        "attendance_policy": {
            "mode": "check_in_out",  # check_in_out | daily_mark | session_based
            "late_after_time": "09:30",
            "late_grace_minutes": 15,
            "enable_late_marking": True,
            "allow_self_enroll": True,
            "allow_self_attendance": True,
            "allow_kiosk_mode": True,
            "require_liveness": True,
            "check_validity_on_scan": False,
        },
    },
    "school": {
        "key": "school",
        "display_name": "School / College",
        "description": "Classes & Sections, Students/Staff, Daily Present/Late tracking, Kiosk gate or Teacher assisted.",
        "terminology": {
            "org_label": "School / Institute",
            "group_label": "Class / Section",
            "group_plural": "Classes & Sections",
            "member_label": "Student",
            "member_plural": "Students",
            "id_label": "Admission / Roll No",
            "supervisor_label": "Class Teacher",
        },
        "member_form_schema": [
            {"key": "roll_number", "label": "Roll Number", "type": "text", "required": True},
            {"key": "guardian_name", "label": "Parent / Guardian Name", "type": "text", "required": True},
            {"key": "guardian_phone", "label": "Parent Phone", "type": "text", "required": True},
        ],
        "attendance_policy": {
            "mode": "daily_mark",
            "late_after_time": "08:15",
            "late_grace_minutes": 15,
            "enable_late_marking": True,
            "allow_self_enroll": True,
            "allow_self_attendance": False,
            "allow_kiosk_mode": True,
            "require_liveness": True,
            "check_validity_on_scan": False,
        },
    },
    "coaching": {
        "key": "coaching",
        "display_name": "Coaching Institute",
        "description": "Batches & Courses, Students, Entry Kiosk face scan, batch timings & validity check.",
        "terminology": {
            "org_label": "Coaching Center",
            "group_label": "Batch / Course",
            "group_plural": "Batches & Courses",
            "member_label": "Student",
            "member_plural": "Students",
            "id_label": "Enrollment ID",
            "supervisor_label": "Faculty / Mentor",
        },
        "member_form_schema": [
            {"key": "course_name", "label": "Course / Target Exam", "type": "text", "required": True},
            {"key": "guardian_phone", "label": "Parent / Contact Phone", "type": "text", "required": False},
            {"key": "fee_status", "label": "Fee Status", "type": "select", "options": ["Paid", "Pending", "Installment"], "required": False},
        ],
        "attendance_policy": {
            "mode": "session_based",
            "late_after_time": "09:15",
            "late_grace_minutes": 15,
            "enable_late_marking": True,
            "allow_self_enroll": True,
            "allow_self_attendance": True,
            "allow_kiosk_mode": True,
            "require_liveness": True,
            "check_validity_on_scan": True,
        },
    },
    "library": {
        "key": "library",
        "display_name": "Library / Study Hall",
        "description": "Shifts & Reading Zones, Members/Readers, Seat tracking, Check-In/Out hours & Membership validity.",
        "terminology": {
            "org_label": "Library",
            "group_label": "Shift / Zone",
            "group_plural": "Shifts & Zones",
            "member_label": "Member",
            "member_plural": "Members",
            "id_label": "Library Card ID",
            "supervisor_label": "Librarian",
        },
        "member_form_schema": [
            {"key": "seat_number", "label": "Seat / Desk No", "type": "text", "required": False},
            {"key": "plan_type", "label": "Membership Plan", "type": "select", "options": ["Full Day", "Morning Shift", "Evening Shift", "24x7"], "required": True},
            {"key": "emergency_contact", "label": "Emergency Contact", "type": "text", "required": False},
        ],
        "attendance_policy": {
            "mode": "check_in_out",
            "late_after_time": "10:00",
            "late_grace_minutes": 15,
            "enable_late_marking": True,
            "allow_self_enroll": True,
            "allow_self_attendance": False,
            "allow_kiosk_mode": True,
            "require_liveness": True,
            "check_validity_on_scan": True,
        },
    },
    "custom": {
        "key": "custom",
        "display_name": "Custom Business / Organization",
        "description": "Gyms, Coworking spaces, Factories, Hostels — fully customizable labels and fields.",
        "terminology": {
            "org_label": "Organization",
            "group_label": "Group",
            "group_plural": "Groups",
            "member_label": "Member",
            "member_plural": "Members",
            "id_label": "Member ID",
            "supervisor_label": "Manager",
        },
        "member_form_schema": [
            {"key": "notes", "label": "Notes / Role", "type": "text", "required": False},
        ],
        "attendance_policy": {
            "mode": "check_in_out",
            "late_after_time": "09:30",
            "late_grace_minutes": 15,
            "enable_late_marking": True,
            "allow_self_enroll": True,
            "allow_self_attendance": True,
            "allow_kiosk_mode": True,
            "require_liveness": True,
            "check_validity_on_scan": False,
        },
    },
}


def get_preset(org_type: str) -> Dict[str, Any]:
    return deepcopy(INDUSTRY_PRESETS.get(org_type, INDUSTRY_PRESETS["custom"]))
