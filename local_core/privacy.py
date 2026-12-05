"""On-device Privacy Redaction Engine for Track B (Local Core)."""

import os
import re
from typing import Iterable
from urllib.parse import urlparse


DEFAULT_SENSITIVE_DOMAINS: tuple[str, ...] = (
    "chase.com",
    "bankofamerica.com",
    "wellsfargo.com",
    "hdfcbank.com",
    "icicibank.com",
    "sbi.co.in",
    "paypal.com",
    "accounts.google.com",
    "login.microsoftonline.com",
    "1password.com",
    "bitwarden.com",
    "proton.me",
)

SENSITIVE_TITLE_KEYWORDS: tuple[str, ...] = (
    "incognito",
    "inprivate",
    "private browsing",
    "1password",
    "bitwarden",
    "keepass",
    "lastpass",
    "online banking",
    "netbanking",
    "password",
    "passcode",
    ".env",
    "id_rsa",
    "secret key",
)

_SENSITIVE_QUERY_KEYS = (
    "token",
    "access_token",
    "refresh_token",
    "id_token",
    "auth",
    "code",
    "secret",
    "password",
    "passwd",
    "pwd",
    "session",
    "sid",
    "jwt",
    "api_key",
    "apikey",
    "key",
    "signature",
    "sig",
    "email",
    "phone",
    "otp",
    "ssn",
)

_SENSITIVE_TEXT_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+", re.IGNORECASE), "[REDACTED]"),
    (re.compile(r"eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+"), "[REDACTED]"),
    (re.compile(r"\b(?:sk|pk|ghp|gho|glpat|AIza)[A-Za-z0-9_\-]{12,}\b"), "[REDACTED]"),
    (
        re.compile(
            rf"([?&](?:{'|'.join(_SENSITIVE_QUERY_KEYS)})=)[^&#\s]+",
            re.IGNORECASE,
        ),
        r"\1[REDACTED]",
    ),
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[REDACTED]"),
)

_INTERNAL_URL_PREFIXES = (
    "chrome://",
    "chrome-extension://",
    "about:",
    "edge://",
    "moz-extension://",
)


def normalize_domain(hostname: str) -> str:
    """Normalize a hostname by stripping whitespace, leading www., and trailing dots."""
    clean = hostname.strip().lower()
    if ":" in clean and not clean.startswith("["):
        clean = clean.split(":", 1)[0]
    if clean.startswith("www."):
        clean = clean[4:]
    return clean.rstrip(".")


def extract_domain(raw_url: str) -> str:
    """Extract a privacy-safe hostname from a URL (stripping path, query, auth, and port)."""
    if not raw_url:
        return ""
    trimmed = raw_url.strip()
    if any(trimmed.lower().startswith(prefix) for prefix in _INTERNAL_URL_PREFIXES):
        return "browser.internal"

    candidate = trimmed if "://" in trimmed else f"https://{trimmed}"
    try:
        parsed = urlparse(candidate)
        return normalize_domain(parsed.hostname or "")
    except ValueError:
        return ""


def domain_matches(domain: str, rule_domain: str) -> bool:
    """Return True if domain equals rule_domain or is a subdomain of rule_domain."""
    clean_domain = normalize_domain(domain)
    clean_rule = normalize_domain(rule_domain)
    if not clean_domain or not clean_rule:
        return False
    return clean_domain == clean_rule or clean_domain.endswith(f".{clean_rule}")


def is_sensitive_domain(
    domain: str,
    custom_sensitive_domains: Iterable[str] | None = None,
) -> bool:
    """Return True for internal browser pages or domains matching the sensitive list."""
    clean = normalize_domain(domain)
    if not clean or clean == "browser.internal":
        return True
    sensitive_list = (
        tuple(custom_sensitive_domains)
        if custom_sensitive_domains is not None
        else DEFAULT_SENSITIVE_DOMAINS
    )
    return any(domain_matches(clean, item) for item in sensitive_list)


def is_sensitive_window_title(title: str | None) -> bool:
    """Return True when a window title indicates private browsing, auth, or secrets."""
    if not title:
        return False
    lowered = title.lower()
    return any(keyword in lowered for keyword in SENSITIVE_TITLE_KEYWORDS)


def redact_sensitive_text(text: str) -> str:
    """Strip JWTs, API keys, secret query params, and email addresses from text."""
    result = text
    for pattern, repl in _SENSITIVE_TEXT_PATTERNS:
        result = pattern.sub(repl, result)
    return result


def redact_domain_for_telemetry(
    raw_url_or_domain: str | None,
    *,
    privacy_strict_mode: bool = True,
    custom_sensitive_domains: Iterable[str] | None = None,
) -> str | None:
    """
    Redact a URL or domain before local storage and cloud sync.
    Preserves already-redacted sentinel values from Track A (e.g. incognito.redacted).
    """
    if raw_url_or_domain is None:
        return None
    stripped = raw_url_or_domain.strip()
    if not stripped:
        return None
    if stripped in ("incognito.redacted", "internal.redacted", "sensitive.redacted"):
        return stripped

    domain = (
        extract_domain(stripped)
        if ("://" in stripped or "/" in stripped)
        else normalize_domain(stripped)
    )
    if not domain or domain == "browser.internal":
        return "internal.redacted"

    if privacy_strict_mode and is_sensitive_domain(domain, custom_sensitive_domains):
        return "sensitive.redacted"

    return domain


def sanitize_app_name(app_name: str | None) -> str:
    """Reduce a process path or name to a safe executable/application name."""
    if not app_name:
        return "unknown"
    base = os.path.basename(app_name.strip()) or app_name.strip()
    cleaned = redact_sensitive_text(base)
    return cleaned[:128] or "unknown"
