"""Tests for Track B privacy redaction engine and local rule classifier."""

from local_core.classifier import (
    DEFAULT_DOMAIN_RULES,
    classify_domain,
    classify_os_window,
    get_app_display,
    to_cloud_category,
)
from local_core.privacy import (
    extract_domain,
    is_sensitive_window_title,
    redact_domain_for_telemetry,
    redact_sensitive_text,
    sanitize_app_name,
)


def test_domain_extraction_and_privacy_redaction():
    assert extract_domain("https://www.GitHub.com/AryaNarkhede/discipline_engine?token=abc") == "github.com"
    assert extract_domain("chrome://extensions") == "browser.internal"

    assert redact_domain_for_telemetry("https://www.github.com/user/repo?code=123") == "github.com"
    assert redact_domain_for_telemetry("https://chase.com/accounts") == "sensitive.redacted"
    assert redact_domain_for_telemetry("https://accounts.google.com/signin") == "sensitive.redacted"
    assert redact_domain_for_telemetry("chrome://settings") == "internal.redacted"
    assert redact_domain_for_telemetry("incognito.redacted") == "incognito.redacted"


def test_sensitive_text_and_window_title_redaction():
    raw = "Auth Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig email alice@example.com ?api_key=sk-1234567890abcdef"
    redacted = redact_sensitive_text(raw)
    assert "eyJ" not in redacted
    assert "alice@example.com" not in redacted
    assert "sk-1234567890abcdef" not in redacted

    assert is_sensitive_window_title("1Password - Vault") is True
    assert is_sensitive_window_title("New InPrivate window - Edge") is True
    assert is_sensitive_window_title("api.py - Visual Studio Code") is False
    assert sanitize_app_name(r"C:\Program Files\Microsoft VS Code\Code.exe") == "Code.exe"


def test_domain_and_os_window_classification():
    assert classify_domain("gist.github.com", DEFAULT_DOMAIN_RULES) == "deep_work"
    assert classify_domain("old.reddit.com", DEFAULT_DOMAIN_RULES) == "distraction"
    assert classify_domain("mail.google.com", DEFAULT_DOMAIN_RULES) == "shallow"
    assert classify_domain("news.ycombinator.com", DEFAULT_DOMAIN_RULES, blocklist=["ycombinator.com"]) == "distraction"

    cat, dom = classify_os_window("Code.exe", "focus_engine.py - discipline_engine")
    assert cat == "deep_work"
    assert dom is None

    yt_edu_cat, yt_edu_dom = classify_os_window(
        "chrome.exe", "Python FastAPI Tutorial - YouTube - Google Chrome"
    )
    assert yt_edu_cat == "deep_work"
    assert yt_edu_dom == "youtube.com"

    yt_shorts_cat, yt_shorts_dom = classify_os_window(
        "chrome.exe", "Funny Prank Shorts - YouTube - Google Chrome"
    )
    assert yt_shorts_cat == "distraction"
    assert yt_shorts_dom == "youtube.com"

    priv_cat, priv_dom = classify_os_window("chrome.exe", "HDFC NetBanking - Google Chrome")
    assert priv_cat == "uncategorized"
    assert priv_dom == "sensitive.redacted"


def test_cloud_category_and_display_meta():
    assert to_cloud_category("deep_work", app_name="Code.exe") == "Deep work"
    assert to_cloud_category("deep_work", app_name="chrome.exe", domain="arxiv.org") == "Learning"
    assert to_cloud_category("shallow", app_name="slack.exe") == "Communication"
    assert to_cloud_category("distraction", app_name="chrome.exe", domain="reddit.com") == "Distraction"

    name, icon = get_app_display("Code.exe")
    assert name == "VS Code"
    assert icon == "💻"
