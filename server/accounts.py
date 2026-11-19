import hashlib
import re
import secrets
from contextlib import contextmanager

import bcrypt
from flask import current_app, g, request
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from .api import DAY, MINUTE, ApiError, api, database, json_body, now_ms, parameter, rate_window, source_ip, success
from .models import LoginSession, User


USERNAME = re.compile(r"[A-Za-z0-9_]{3,20}")
COOKIE = "lo_session"
SESSION_LIFETIME = 30 * DAY
BCRYPT_COST = 12


def username_for(value):
    return value.lower() if isinstance(value, str) and USERNAME.fullmatch(value) else None


def password_material(value):
    if not isinstance(value, str) or not 8 <= len(value) <= 64:
        return None
    try:
        return hashlib.sha256(b"learningos-next password\0" + value.encode("utf-8")).digest()
    except UnicodeError:
        return None


def hash_password(password, username):
    material = password_material(password)
    if material is None or password.lower() == username:
        raise parameter("密码须为 8–64 个字符，且不能与用户名相同")
    return bcrypt.hashpw(material, bcrypt.gensalt(BCRYPT_COST))


def verify_password(value, password_hash):
    material = password_material(value)
    result = bcrypt.checkpw(material if material is not None else bytes(32), password_hash)
    return result and material is not None


def bad_credentials():
    return ApiError(401, "invalid_credentials", "用户名或密码不正确")


def token_digest(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def request_token():
    token = request.cookies.get(COOKIE, "")
    return token if re.fullmatch(r"[A-Za-z0-9_-]{43}", token) else None


def public_user(user):
    return {"username": user.username, "createdAt": user.created_at,
            "mustChangePassword": user.must_change_password}


def create_session(db, user, timestamp):
    token = secrets.token_urlsafe(32)
    db.add(LoginSession(
        token_hash=token_digest(token), user_id=user.id,
        created_at=timestamp, expires_at=timestamp + SESSION_LIFETIME,
    ))
    return token


def lock_user(db, user_id):
    return db.scalar(select(User).where(User.id == user_id).with_for_update())


def lock_session(db, digest):
    return db.scalar(select(LoginSession).where(LoginSession.token_hash == digest).with_for_update())


@contextmanager
def authenticated(allow_temporary=False):
    token = request_token()
    if token is None:
        raise ApiError(401, "unauthenticated", "请先登录")
    digest = token_digest(token)
    timestamp = now_ms()
    with database().transaction() as db:
        user_id = db.scalar(select(LoginSession.user_id).where(LoginSession.token_hash == digest))
        user = lock_user(db, user_id) if user_id is not None else None
        session = lock_session(db, digest) if user is not None else None
        if session is None or session.user_id != user.id or session.expires_at <= timestamp:
            raise ApiError(401, "unauthenticated", "登录已失效，请重新登录")
        if user.must_change_password and not allow_temporary:
            raise ApiError(403, "password_change_required", "请先修改临时密码")
        session.expires_at = max(session.expires_at, timestamp + SESSION_LIFETIME)
        yield db, user, session
    g.next_cookie = token


@api.after_request
def set_session_cookie(response):
    token = g.get("next_cookie")
    attributes = {"secure": current_app.config["COOKIE_SECURE"], "httponly": True, "samesite": "Strict", "path": "/app/"}
    if token is False:
        response.delete_cookie(COOKIE, **attributes)
    elif token is not None:
        response.set_cookie(COOKIE, token, max_age=SESSION_LIFETIME // 1000, **attributes)
    return response


@api.post("/auth/register")
def register():
    if not current_app.config["REGISTRATION_OPEN"]:
        raise ApiError(403, "registration_closed", "暂未开放注册")
    body = json_body()
    username = username_for(body.get("username"))
    if username is None:
        raise parameter("用户名须为 3–20 位字母、数字或下划线")
    if body.get("agreePrivacy") is not True:
        raise parameter("请先阅读并同意隐私说明")
    password_hash = hash_password(body.get("password"), username)
    try:
        with database().transaction() as db:
            timestamp = now_ms()
            user = User(username=username, password_hash=password_hash, created_at=timestamp)
            db.add(user)
            db.flush()
            token = create_session(db, user, timestamp)
    except IntegrityError:
        raise ApiError(409, "username_taken", "用户名已被使用") from None
    g.next_cookie = token
    return success({"user": public_user(user)})


@api.post("/auth/login")
def login():
    body = json_body()
    username = username_for(body.get("username"))
    timestamp = now_ms()
    with database().transaction() as db:
        ip = rate_window(db, "login_ip", source_ip(), timestamp, 15 * MINUTE, 10)
        name = rate_window(db, "login_user", username or "", timestamp, 15 * MINUTE, 10)
        user = db.scalar(select(User).where(User.username == username).with_for_update()) if username else None
        password_hash = user.password_hash if user is not None else current_app.extensions["dummy_hash"]
        valid = verify_password(body.get("password"), password_hash)
        if not valid or user is None or (user.must_change_password and user.temporary_used):
            ip.count += 1
            name.count += 1
            token = None
        else:
            if user.must_change_password:
                user.temporary_used = True
            token = create_session(db, user, timestamp)
    if token is None:
        raise bad_credentials()
    g.next_cookie = token
    return success({"user": public_user(user)})


@api.post("/auth/logout")
def logout():
    token = request_token()
    if token is not None:
        with database().transaction() as db:
            db.execute(delete(LoginSession).where(LoginSession.token_hash == token_digest(token)))
    g.next_cookie = False
    return success({})


@api.get("/auth/me")
def me():
    with authenticated(allow_temporary=True) as (_, user, _session):
        result = public_user(user)
    return success({"user": result})


@api.post("/auth/password")
def password():
    body = json_body()
    with authenticated(allow_temporary=True) as (db, user, session):
        if not verify_password(body.get("oldPassword"), user.password_hash):
            raise bad_credentials()
        new_password = body.get("newPassword")
        if user.must_change_password and verify_password(new_password, user.password_hash):
            raise parameter("新密码须与临时密码不同")
        user.password_hash = hash_password(new_password, user.username)
        user.must_change_password = False
        user.temporary_used = False
        db.execute(delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.token_hash != session.token_hash))
    return success({})


@api.post("/auth/delete")
def delete_account():
    body = json_body()
    with authenticated() as (db, user, _session):
        if not verify_password(body.get("password"), user.password_hash):
            raise bad_credentials()
        db.delete(user)
    g.next_cookie = False
    return success({})
