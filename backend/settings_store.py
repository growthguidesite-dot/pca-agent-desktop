"""Per-user PC Agent settings with Windows-protected connection credentials."""
import base64
import copy
import json
import os
import ipaddress
import re
import tempfile
from pathlib import Path
from urllib.parse import urlparse

DEFAULT_WORKER_URL = "https://pc-agent-office.pcagent-qudoos-4827.workers.dev"
_CREDENTIAL_TARGET = "PC Agent Owner Token"
_DEFAULTS = {
    "voice_replies": True,
    "microphone_enabled": True,
    "voice_speed": "Normal",
    "voice_name": "",
    "theme": "Dark",
    "font_size": "Normal",
    "motion": "Full",
    "startup_enabled": False,
    "keep_awake": True,
    "favorites": [],
    "history_enabled": True,
    "command_history": [],
    "past_tasks": [],
    "quota_warning_enabled": True,
    "quota_warning_threshold": 0.2,
    "last_undo": None,
}
_PREFERENCE_KEYS = frozenset(_DEFAULTS)


def settings_path():
    appdata = os.environ.get("APPDATA")
    root = Path(appdata) if appdata else Path.home() / "AppData" / "Roaming"
    return root / "PC Agent" / "settings.json"


def validate_worker_url(url):
    """Worker URL must be https to a public host (SSRF / token-leak guard).

    The owner token is sent as a Bearer header to this URL, so it must never
    point at loopback/private/link-local hosts or carry credentials/query.
    """
    url = str(url or "").strip().rstrip("/")
    if not url:
        return ""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if (parsed.scheme != "https" or not host or parsed.username
            or parsed.password or parsed.query or parsed.fragment
            or any(c.isspace() for c in url)):
        raise RuntimeError("Worker URL must be an https:// address with no "
                           "credentials, query, or fragment.")
    if host in ("localhost",) or host.endswith((".local", ".internal", ".lan")):
        raise RuntimeError("Worker URL must not point at a local host.")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None and not ip.is_global:
        raise RuntimeError("Worker URL must not point at a private or "
                           "loopback address.")
    if "." not in host:
        raise RuntimeError("Worker URL host must be a full domain name.")
    return url


def _read_document(path=None):
    target = Path(path) if path is not None else settings_path()
    if not target.exists():
        return {}
    try:
        value = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"Could not read PC Agent settings at {target}: {exc}") from exc
    if not isinstance(value, dict):
        raise RuntimeError(f"PC Agent settings at {target} must contain a JSON object.")
    forbidden = {
        "owner_token", "token", "groq_api_key",
        "pc_agent_owner_token", "groq_key",
    }
    if any(str(key).casefold() in forbidden for key in value):
        raise RuntimeError(
            "The settings file contains a disallowed plaintext credential field. "
            "It was not loaded or displayed."
        )
    return value


def load_settings(path=None):
    document = _read_document(path)
    if document.get("token_backend") not in (None, "dpapi", "credential_manager"):
        raise RuntimeError("PC Agent settings contain an unknown credential storage backend.")
    if (
        document.get("token_backend") == "dpapi"
        and not isinstance(document.get("owner_token_encrypted"), str)
    ):
        raise RuntimeError("The saved DPAPI token data is missing or invalid.")
    if (
        document.get("token_backend") != "dpapi"
        and "owner_token_encrypted" in document
    ):
        raise RuntimeError("Encrypted token data is present without the DPAPI backend marker.")
    if "token_cleared" in document and not isinstance(document["token_cleared"], bool):
        raise RuntimeError("PC Agent setting 'token_cleared' must be true or false.")
    values = copy.deepcopy(_DEFAULTS)
    for key in _PREFERENCE_KEYS:
        if key in document:
            values[key] = document[key]

    if "worker_url" in document:
        if not isinstance(document["worker_url"], str):
            raise RuntimeError("PC Agent setting 'worker_url' must be text.")
        values["worker_url"] = document["worker_url"].strip().rstrip("/")
    else:
        values["worker_url"] = (
            os.environ.get("PC_AGENT_WORKER_URL", "").strip().rstrip("/")
            or DEFAULT_WORKER_URL
        )
    try:
        values["worker_url"] = validate_worker_url(values["worker_url"])
    except RuntimeError as exc:
        raise RuntimeError(
            "The saved Worker URL is not allowed (%s); update it in "
            "PC Agent Settings." % exc) from exc

    bool_keys = (
        "voice_replies", "microphone_enabled", "startup_enabled",
        "keep_awake", "history_enabled", "quota_warning_enabled",
    )
    for key in bool_keys:
        if not isinstance(values[key], bool):
            raise RuntimeError(f"PC Agent setting '{key}' must be true or false.")
    enum_values = {
        "voice_speed": {"Slow", "Normal", "Fast"},
        "theme": {"Dark", "Light", "Auto"},
        "font_size": {"Small", "Normal", "Large"},
        "motion": {"Full", "Reduced", "Off"},
    }
    for key, allowed in enum_values.items():
        if values[key] not in allowed:
            raise RuntimeError(f"PC Agent setting '{key}' has an unsupported value.")
    if (
        not isinstance(values["quota_warning_threshold"], (int, float))
        or isinstance(values["quota_warning_threshold"], bool)
        or values["quota_warning_threshold"] not in (0.1, 0.2, 0.5)
    ):
        raise RuntimeError("PC Agent setting 'quota_warning_threshold' must be 0.1, 0.2, or 0.5.")
    if not isinstance(values["voice_name"], str):
        raise RuntimeError("PC Agent setting 'voice_name' must be text.")
    values["voice_name"] = values["voice_name"].strip()
    for key in ("favorites", "command_history", "past_tasks"):
        if not isinstance(values[key], list):
            raise RuntimeError(f"PC Agent setting '{key}' must be a list.")
    if values["last_undo"] is not None and (
        not isinstance(values["last_undo"], dict)
        or values["last_undo"].get("action") != "close_window"
    ):
        raise RuntimeError("PC Agent setting 'last_undo' is invalid.")

    saved_backend = document.get("token_backend")
    saved_token = saved_backend in ("dpapi", "credential_manager")
    env_token = bool(os.environ.get("PC_AGENT_OWNER_TOKEN", "").strip())
    values["token_set"] = not document.get("token_cleared", False) and (
        saved_token or env_token
    )
    values["token_source"] = (
        "Saved" if saved_token and values["token_set"]
        else "Environment" if env_token and values["token_set"]
        else "Not set"
    )
    return values


def _protect_dpapi(token):
    import win32crypt

    protected = win32crypt.CryptProtectData(
        token.encode("utf-8"),
        "PC Agent owner token",
        None,
        None,
        None,
        0,
    )
    return base64.b64encode(protected).decode("ascii")


def _unprotect_dpapi(encoded):
    import win32crypt

    _description, clear = win32crypt.CryptUnprotectData(
        base64.b64decode(encoded, validate=True),
        None,
        None,
        None,
        0,
    )
    return clear.decode("utf-8")


def _write_credential_manager(token):
    import win32cred

    win32cred.CredWrite(
        {
            "Type": win32cred.CRED_TYPE_GENERIC,
            "TargetName": _CREDENTIAL_TARGET,
            "CredentialBlob": token,
            "Persist": win32cred.CRED_PERSIST_LOCAL_MACHINE,
            "UserName": os.environ.get("USERNAME", "PC Agent owner"),
        },
        0,
    )


def _read_credential_manager():
    import win32cred

    credential = win32cred.CredRead(_CREDENTIAL_TARGET, win32cred.CRED_TYPE_GENERIC, 0)
    return credential["CredentialBlob"].decode("utf-16-le")


def _delete_credential_manager():
    import win32cred

    try:
        win32cred.CredDelete(_CREDENTIAL_TARGET, win32cred.CRED_TYPE_GENERIC, 0)
    except Exception as exc:
        if getattr(exc, "winerror", None) != 1168:
            raise


def load_connection_credentials(path=None):
    document = _read_document(path)
    worker_url = load_settings(path)["worker_url"]
    if document.get("token_cleared"):
        token = ""
    elif document.get("token_backend") == "dpapi":
        try:
            token = _unprotect_dpapi(document["owner_token_encrypted"])
        except Exception as exc:
            raise RuntimeError(
                "Could not decrypt the saved owner token with this Windows account. "
                "Re-enter it in PC Agent Settings."
            ) from exc
    elif document.get("token_backend") == "credential_manager":
        try:
            token = _read_credential_manager()
        except Exception as exc:
            raise RuntimeError(
                "Could not read the saved owner token from Windows Credential Manager. "
                "Re-enter it in PC Agent Settings."
            ) from exc
    else:
        token = os.environ.get("PC_AGENT_OWNER_TOKEN", "").strip()
    return worker_url, token


def save_settings(updates, *, token=None, clear_token=False, path=None):
    target = Path(path) if path is not None else settings_path()
    document = _read_document(target)
    previous_backend = document.get("token_backend")
    delete_saved_credential = False
    for key in _PREFERENCE_KEYS:
        if key in updates:
            document[key] = updates[key]
    if "worker_url" in updates:
        new_url = validate_worker_url(updates["worker_url"])
        old_host = urlparse(document.get("worker_url") or
                            os.environ.get("PC_AGENT_WORKER_URL", "") or
                            DEFAULT_WORKER_URL).hostname
        new_host = urlparse(new_url).hostname if new_url else None
        document["worker_url"] = new_url
        # Changing the Worker host without re-entering the token must not
        # silently re-point the saved owner token at a new server.
        if new_host != old_host and not (token and str(token).strip()) \
                and not clear_token:
            delete_saved_credential = previous_backend == "credential_manager"
            document.pop("token_backend", None)
            document.pop("owner_token_encrypted", None)
            document["token_cleared"] = True

    if clear_token:
        delete_saved_credential = previous_backend == "credential_manager"
        document.pop("token_backend", None)
        document.pop("owner_token_encrypted", None)
        document["token_cleared"] = True
    elif token is not None and str(token).strip():
        secret = str(token).strip()
        try:
            encrypted = _protect_dpapi(secret)
        except Exception as dpapi_error:
            try:
                _write_credential_manager(secret)
            except Exception as credential_error:
                raise RuntimeError(
                    "Windows DPAPI and Credential Manager are both unavailable. "
                    "The token was not saved."
                ) from credential_error
            document["token_backend"] = "credential_manager"
            document.pop("owner_token_encrypted", None)
        else:
            document["token_backend"] = "dpapi"
            document["owner_token_encrypted"] = encrypted
            delete_saved_credential = previous_backend == "credential_manager"
        document["token_cleared"] = False

    target.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix="settings-", suffix=".tmp", dir=target.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(document, file, ensure_ascii=False, indent=2)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, target)
    except Exception:
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass
        raise
    if delete_saved_credential:
        try:
            _delete_credential_manager()
        except Exception:
            pass  # settings already cleared; stale cred entry is inert
    return load_settings(target)


def redact_secrets(value, token=None):
    text = str(value)
    if token:
        text = text.replace(str(token), "[REDACTED OWNER TOKEN]")
    text = re.sub(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{8,}",
                  "Bearer [REDACTED]", text)
    return re.sub(r"\bgsk_[A-Za-z0-9_-]{12,}\b", "[REDACTED GROQ KEY]", text)
