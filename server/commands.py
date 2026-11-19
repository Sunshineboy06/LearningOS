import secrets

import click
from sqlalchemy import delete, select

from .accounts import hash_password, username_for
from .api import DAY, database, now_ms
from .models import Base, LoginSession, RateWindow, SyncRecord, User


def register_commands(app):
    @app.cli.command("init-db")
    def init_db():
        """Initialize the account and sync tables."""
        Base.metadata.create_all(database().engine)
        click.echo("账号与同步数据表已初始化")

    @app.cli.command("reset-password")
    @click.argument("username")
    def reset_password(username):
        """Issue one temporary password and revoke existing sessions."""
        normalized = username_for(username)
        with database().transaction() as db:
            user = db.scalar(select(User).where(User.username == normalized).with_for_update())
            if user is None:
                raise click.ClickException("找不到该用户名")
            temporary = secrets.token_urlsafe(18)
            user.password_hash = hash_password(temporary, user.username)
            user.must_change_password = True
            user.temporary_used = False
            db.execute(delete(LoginSession).where(LoginSession.user_id == user.id))
        click.echo(f"一次性临时密码：{temporary}")

    @app.cli.command("prune")
    def prune():
        """Remove expired sessions, rate windows, and old tombstones."""
        timestamp = now_ms()
        with database().transaction() as db:
            sessions = db.execute(delete(LoginSession).where(LoginSession.expires_at <= timestamp)).rowcount
        with database().transaction() as db:
            windows = db.execute(delete(RateWindow).where(RateWindow.expires_at <= timestamp)).rowcount
        with database().transaction() as db:
            tombstones = db.execute(delete(SyncRecord).where(
                SyncRecord.deleted.is_(True), SyncRecord.written_at <= timestamp - 180 * DAY,
            )).rowcount
        click.echo(f"已清理会话 {sessions} 条、限流窗口 {windows} 条、墓碑 {tombstones} 条")
