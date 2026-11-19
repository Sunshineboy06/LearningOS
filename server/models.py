from contextlib import contextmanager, nullcontext
from threading import RLock

from sqlalchemy import BigInteger, Boolean, ForeignKey, Index, Integer, JSON, LargeBinary, String, create_engine, event, text
from sqlalchemy.dialects.mysql import VARCHAR
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    __table_args__ = {"sqlite_autoincrement": True, "mysql_engine": "InnoDB"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(20), unique=True)
    password_hash: Mapped[bytes] = mapped_column(LargeBinary(60))
    created_at: Mapped[int] = mapped_column(BigInteger)
    sync_seq: Mapped[int] = mapped_column(BigInteger, default=0)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    temporary_used: Mapped[bool] = mapped_column(Boolean, default=False)


class LoginSession(Base):
    __tablename__ = "login_sessions"
    __table_args__ = {"mysql_engine": "InnoDB"}

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[int] = mapped_column(BigInteger)
    expires_at: Mapped[int] = mapped_column(BigInteger, index=True)


class RateWindow(Base):
    __tablename__ = "rate_windows"
    __table_args__ = {"mysql_engine": "InnoDB"}

    bucket: Mapped[str] = mapped_column(String(24), primary_key=True)
    subject: Mapped[str] = mapped_column(String(64), primary_key=True)
    count: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[int] = mapped_column(BigInteger, index=True)


class SyncRecord(Base):
    __tablename__ = "sync_records"
    __table_args__ = (
        Index("ix_sync_records_user_seq", "user_id", "seq", unique=True),
        Index("ix_sync_records_tombstones", "deleted", "written_at"),
        {"mysql_engine": "InnoDB"},
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(4), primary_key=True)
    key: Mapped[str] = mapped_column(
        String(255).with_variant(VARCHAR(255, collation="utf8mb4_bin"), "mysql"), primary_key=True
    )
    data: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    seq: Mapped[int] = mapped_column(BigInteger)
    updated_at: Mapped[int] = mapped_column(BigInteger)
    written_at: Mapped[int] = mapped_column(BigInteger)
    deleted: Mapped[bool] = mapped_column(Boolean)


class SyncReceipt(Base):
    __tablename__ = "sync_receipts"
    __table_args__ = {"mysql_engine": "InnoDB"}

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_hash: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict] = mapped_column(JSON)


class Database:
    def __init__(self, database_url: str):
        url = make_url(database_url)
        dialect = url.get_backend_name()
        if dialect not in {"mysql", "sqlite"}:
            raise ValueError("DATABASE_URL must use MySQL or SQLite")
        options = {"pool_pre_ping": True}
        self.connection_lock = nullcontext()
        if dialect == "sqlite":
            options["connect_args"] = {"timeout": 15, "check_same_thread": False}
            if url.database in {None, "", ":memory:"}:
                options["poolclass"] = StaticPool
                self.connection_lock = RLock()
        elif url.drivername == "mysql":
            url = url.set(drivername="mysql+pymysql")
        if dialect == "mysql":
            url = url.update_query_dict({"charset": "utf8mb4"})
            options["isolation_level"] = "READ COMMITTED"
        self.engine = create_engine(url, **options)
        self.sqlite = dialect == "sqlite"
        if self.sqlite:
            event.listen(self.engine, "connect", self._configure_sqlite)
        self.sessions = sessionmaker(self.engine, expire_on_commit=False, autoflush=False)

    @staticmethod
    def _configure_sqlite(connection, _record):
        cursor = connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
        finally:
            cursor.close()

    @contextmanager
    def transaction(self):
        with self.connection_lock, self.sessions.begin() as session:
            if self.sqlite:
                # SQLite has no row-level FOR UPDATE.
                session.execute(text("BEGIN IMMEDIATE"))
            yield session
