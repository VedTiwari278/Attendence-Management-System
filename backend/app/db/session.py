from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings

settings = get_settings()
db_url = settings.normalized_database_url

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
elif "supabase.co" in db_url and "sslmode=" not in db_url:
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

    # Idempotent lightweight migration for users.full_name on existing databases
    with engine.begin() as conn:
        if settings.is_postgres:
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name VARCHAR(160);"))
        else:
            cols = [row[1] for row in conn.execute(text("PRAGMA table_info(users);")).fetchall()]
            if "full_name" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN full_name VARCHAR(160);"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
