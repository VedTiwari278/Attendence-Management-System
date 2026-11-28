from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings

settings = get_settings()
db_url = settings.normalized_database_url

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif "supabase." in db_url and "sslmode=" not in db_url:
    connect_args = {"sslmode": "require"}
else:
    connect_args = {}

engine = create_engine(
    db_url,
    connect_args=connect_args,
    pool_pre_ping=True,
)

if db_url.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def init_db() -> None:
    # Ensure pgvector extension exists when running on PostgreSQL (Neon / Supabase / RDS)
    if settings.is_postgres:
        with engine.begin() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))
    import app.db.models  # noqa: F401
    Base.metadata.create_all(bind=engine)

    # Idempotent lightweight migrations for existing SQLite / PostgreSQL databases
    with engine.begin() as conn:
        if settings.is_postgres:
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(160);"))
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;"))
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS late_minutes INTEGER NOT NULL DEFAULT 0;"))
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS early_leave_minutes INTEGER NOT NULL DEFAULT 0;"))
            conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS attendance_credit DOUBLE PRECISION NOT NULL DEFAULT 1.0;"))
        else:
            user_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(users);")).fetchall()]
            if "full_name" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN full_name VARCHAR(160);"))

            att_cols = [row[1] for row in conn.execute(text("PRAGMA table_info(attendance_logs);")).fetchall()]
            if "duration_minutes" not in att_cols:
                conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN duration_minutes INTEGER;"))
            if "late_minutes" not in att_cols:
                conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN late_minutes INTEGER NOT NULL DEFAULT 0;"))
            if "early_leave_minutes" not in att_cols:
                conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN early_leave_minutes INTEGER NOT NULL DEFAULT 0;"))
            if "attendance_credit" not in att_cols:
                conn.execute(text("ALTER TABLE attendance_logs ADD COLUMN attendance_credit FLOAT NOT NULL DEFAULT 1.0;"))

        # Clean up any legacy duplicate open check-ins on the same day before creating unique index
        conn.execute(
            text(
                "UPDATE attendance_logs "
                "SET check_out_at = check_in_at, "
                "    duration_minutes = COALESCE(duration_minutes, 0) "
                "WHERE id IN ("
                "  SELECT id FROM ("
                "    SELECT id, "
                "           ROW_NUMBER() OVER ("
                "             PARTITION BY organization_id, member_id, attendance_date "
                "             ORDER BY check_in_at DESC, id DESC"
                "           ) AS rn "
                "    FROM attendance_logs "
                "    WHERE check_out_at IS NULL"
                "  ) ranked "
                "  WHERE ranked.rn > 1"
                ");"
            )
        )
        conn.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_open_checkin_per_day "
                "ON attendance_logs (organization_id, member_id, attendance_date) "
                "WHERE check_out_at IS NULL;"
            )
        )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
