# OmniAttend AI — Universal Multi-Tenant AI Attendance Management System

A **Multi-Tenant AI Facial Attendance Platform** with two **strictly separated, authentication-gated frontends** sharing one **FastAPI + YuNet + ArcFace ONNX + PostgreSQL (`pgvector`)** backend:

1. **`admin-frontend/` (Port `5174`)** — **Organization & Admin Portal**
   - Organization registration (Company, School/College, Coaching, Library, Custom presets)
   - Team/Class/Batch/Shift management, Member creation & credential issuance
   - Admin-side 5-angle facial scanning
   - **Biometric Entry Gate Kiosk** with holographic face mesh scanner & live moving AR member detail overlay
   - Attendance logs & CSV export, customizable terminology & attendance policies
2. **`frontend/` (Port `5173`)** — **User / Member Portal**
   - Login using Org Code + Admin-issued ID & Password (with first-login password change)
   - Self 5-angle facial scanning (`front`, `left`, `right`, `up`, `down`)
   - Biometric Check-In / Check-Out with MediaPipe blink liveness & live moving AR detail card
   - Personal attendance history

---

## Quick Start

### 1. Backend (`backend/`, Port `8000`)
```bash
cd backend
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### 2. User / Member Portal (`frontend/`, Port `5173`)
```bash
cd frontend
npm install
npm run dev
```

### 3. Organization & Admin Portal (`admin-frontend/`, Port `5174`)
```bash
cd admin-frontend
npm install
npm run dev
```

---

## Supabase PostgreSQL (`pgvector`) Connection Note
- In `backend/.env`, if `db.<project-ref>.supabase.co:5432` fails with `could not translate host name` (because Supabase direct DB hosts are IPv6-only on many networks), copy the **Session Pooler** URI from **Supabase Dashboard → Connect → Method: Session Pooler** (`aws-0-<region>.pooler.supabase.com:5432`) into `backend/.env`.
- Recommended `FACE_MATCH_THRESHOLD` in `backend/.env` is `0.52` (values near `0.98` are too strict for live webcams).
