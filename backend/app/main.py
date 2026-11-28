from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.db.session import init_db
from app.routers import attendance, auth, faces, groups, members, org
from app.services.face_engine import get_face_engine

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    get_face_engine()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="Universal Multi-Tenant AI Face Attendance Management System for Companies, Schools, Coaching & Libraries.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(org.router)
app.include_router(groups.router)
app.include_router(members.router)
app.include_router(faces.router)
app.include_router(attendance.router)


@app.get("/api/health")
def health_check():
    engine = get_face_engine()
    return {
        "status": "ok",
        "database_mode": "postgresql_pgvector" if settings.is_postgres else "sqlite_local",
        "face_model": engine.active_model_name,
        "yunet_detector": engine.has_yunet,
    }
