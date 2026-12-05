"""Local rule cache, domain/app classification, and Track A/C/D category mapping."""

from typing import Iterable, Literal

from local_core.privacy import domain_matches, is_sensitive_window_title, normalize_domain


TelemetryCategory = Literal["deep_work", "shallow", "distraction", "uncategorized"]
CloudCategory = Literal["Deep work", "Communication", "Learning", "Distraction", "Uncategorized"]

DEFAULT_DOMAIN_RULES: dict[str, TelemetryCategory] = {
    # Deep work & developer / study domains (aligned with Track A defaults.ts)
    "github.com": "deep_work",
    "gitlab.com": "deep_work",
    "stackoverflow.com": "deep_work",
    "developer.mozilla.org": "deep_work",
    "docs.python.org": "deep_work",
    "react.dev": "deep_work",
    "typescriptlang.org": "deep_work",
    "arxiv.org": "deep_work",
    "scholar.google.com": "deep_work",
    "leetcode.com": "deep_work",
    "codeforces.com": "deep_work",
    "coursera.org": "deep_work",
    "edx.org": "deep_work",
    "khanacademy.org": "deep_work",
    "mit.edu": "deep_work",
    "nptel.ac.in": "deep_work",
    "notion.so": "deep_work",
    "overleaf.com": "deep_work",
    "figma.com": "deep_work",
    "localhost": "deep_work",
    "127.0.0.1": "deep_work",
    # Shallow / communication / admin
    "mail.google.com": "shallow",
    "outlook.live.com": "shallow",
    "calendar.google.com": "shallow",
    "drive.google.com": "shallow",
    "slack.com": "shallow",
    "discord.com": "shallow",
    "teams.microsoft.com": "shallow",
    "linkedin.com": "shallow",
    "web.whatsapp.com": "shallow",
    # Distractions
    "instagram.com": "distraction",
    "reddit.com": "distraction",
    "tiktok.com": "distraction",
    "x.com": "distraction",
    "twitter.com": "distraction",
    "facebook.com": "distraction",
    "twitch.tv": "distraction",
    "netflix.com": "distraction",
    "primevideo.com": "distraction",
    "hotstar.com": "distraction",
    "9gag.com": "distraction",
    "pinterest.com": "distraction",
}

DEFAULT_APP_RULES: dict[str, TelemetryCategory] = {
    "code.exe": "deep_work",
    "cursor.exe": "deep_work",
    "pycharm64.exe": "deep_work",
    "idea64.exe": "deep_work",
    "devenv.exe": "deep_work",
    "windowsterminal.exe": "deep_work",
    "wt.exe": "deep_work",
    "powershell.exe": "deep_work",
    "pwsh.exe": "deep_work",
    "cmd.exe": "deep_work",
    "figma.exe": "deep_work",
    "obsidian.exe": "deep_work",
    "notion.exe": "deep_work",
    "anki.exe": "deep_work",
    "winword.exe": "deep_work",
    "excel.exe": "deep_work",
    "slack.exe": "shallow",
    "teams.exe": "shallow",
    "ms-teams.exe": "shallow",
    "outlook.exe": "shallow",
    "thunderbird.exe": "shallow",
    "zoom.exe": "shallow",
    "discord.exe": "shallow",
    "whatsapp.exe": "shallow",
    "steam.exe": "distraction",
    "epicgameslauncher.exe": "distraction",
    "spotify.exe": "distraction",
    "vlc.exe": "distraction",
}

BROWSER_PROCESSES = frozenset({"chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe"})

LEARNING_DOMAINS = frozenset(
    {
        "arxiv.org",
        "scholar.google.com",
        "coursera.org",
        "edx.org",
        "khanacademy.org",
        "mit.edu",
        "nptel.ac.in",
        "notion.so",
        "youtube.com",
        "developer.mozilla.org",
        "docs.python.org",
    }
)

LEARNING_APPS = frozenset({"notion.exe", "obsidian.exe", "anki.exe"})

APP_DISPLAY_META: dict[str, tuple[str, str]] = {
    "code.exe": ("VS Code", "💻"),
    "cursor.exe": ("Cursor", "💻"),
    "pycharm64.exe": ("PyCharm", "💻"),
    "idea64.exe": ("IntelliJ IDEA", "💻"),
    "devenv.exe": ("Visual Studio", "💻"),
    "windowsterminal.exe": ("Terminal", "⬛"),
    "wt.exe": ("Terminal", "⬛"),
    "powershell.exe": ("PowerShell", "⬛"),
    "pwsh.exe": ("PowerShell", "⬛"),
    "cmd.exe": ("Command Prompt", "⬛"),
    "figma.exe": ("Figma", "🎨"),
    "obsidian.exe": ("Obsidian", "📝"),
    "notion.exe": ("Notion", "📝"),
    "anki.exe": ("Anki", "🧠"),
    "winword.exe": ("Word", "📄"),
    "slack.exe": ("Slack", "💬"),
    "teams.exe": ("Teams", "💬"),
    "ms-teams.exe": ("Teams", "💬"),
    "outlook.exe": ("Outlook", "📧"),
    "zoom.exe": ("Zoom", "📹"),
    "discord.exe": ("Discord", "💬"),
    "whatsapp.exe": ("WhatsApp", "💬"),
    "chrome.exe": ("Chrome", "🌐"),
    "msedge.exe": ("Edge", "🌐"),
    "firefox.exe": ("Firefox", "🦊"),
    "brave.exe": ("Brave", "🦁"),
    "spotify.exe": ("Spotify", "🎵"),
    "steam.exe": ("Steam", "🎮"),
}

_EDUCATIONAL_TITLE_KEYWORDS = (
    "lecture",
    "tutorial",
    "course",
    "explained",
    "algorithm",
    "data structures",
    "operating systems",
    "database",
    "system design",
    "programming",
    "coding",
    "typescript",
    "python",
    "rust",
    "react",
    "math",
    "calculus",
    "linear algebra",
    "physics",
    "machine learning",
    "neural network",
    "compiler",
    "kernel",
    "linux",
    "docker",
    "kubernetes",
    "mit",
    "stanford",
    "nptel",
    "cs50",
    "documentation",
)

_DISTRACTION_TITLE_KEYWORDS = (
    "shorts",
    "reels",
    "prank",
    "reaction",
    "vlog",
    "drama",
    "memes",
    "compilation",
    "gossip",
    "unboxing",
    "stream highlights",
    "roast",
    "mukbang",
)

_BROWSER_TITLE_DOMAIN_HINTS: tuple[tuple[str, str], ...] = (
    ("github", "github.com"),
    ("stack overflow", "stackoverflow.com"),
    ("leetcode", "leetcode.com"),
    ("codeforces", "codeforces.com"),
    ("figma", "figma.com"),
    ("notion", "notion.so"),
    ("arxiv", "arxiv.org"),
    ("coursera", "coursera.org"),
    ("localhost", "localhost"),
    ("discipline engine", "localhost"),
    ("gmail", "mail.google.com"),
    ("outlook", "outlook.live.com"),
    ("slack", "slack.com"),
    ("discord", "discord.com"),
    ("whatsapp", "web.whatsapp.com"),
    ("microsoft teams", "teams.microsoft.com"),
    ("instagram", "instagram.com"),
    ("reddit", "reddit.com"),
    ("tiktok", "tiktok.com"),
    ("netflix", "netflix.com"),
    ("twitch", "twitch.tv"),
    ("twitter", "twitter.com"),
    (" / x", "x.com"),
)


def normalize_category(raw: str | None) -> TelemetryCategory:
    """Normalize any Track A/C/D category string into Track B's internal category."""
    if not raw:
        return "uncategorized"
    key = raw.strip().lower()
    mapping: dict[str, TelemetryCategory] = {
        "deep_work": "deep_work",
        "deep work": "deep_work",
        "learning": "deep_work",
        "shallow": "shallow",
        "communication": "shallow",
        "distraction": "distraction",
        "entertainment": "distraction",
        "uncategorized": "uncategorized",
        "neutral": "uncategorized",
    }
    return mapping.get(key, "uncategorized")


def to_cloud_category(
    category: str,
    *,
    app_name: str = "",
    domain: str | None = None,
) -> CloudCategory:
    """Map internal category to Track C / Track D WorkCategory."""
    raw = (category or "").strip()
    if raw in ("Deep work", "Communication", "Learning", "Distraction", "Uncategorized"):
        return raw  # already normalized for Track C

    norm = normalize_category(raw)
    if norm == "deep_work":
        clean_domain = normalize_domain(domain or "")
        clean_app = app_name.strip().lower()
        if clean_app in LEARNING_APPS or any(
            domain_matches(clean_domain, d) for d in LEARNING_DOMAINS
        ):
            return "Learning"
        return "Deep work"
    if norm == "shallow":
        return "Communication"
    if norm == "distraction":
        return "Distraction"
    return "Uncategorized"


def get_app_display(app_name: str, domain: str | None = None) -> tuple[str, str]:
    """Return friendly (display_name, emoji_icon) for Track D Live Activity card."""
    clean_app = (app_name or "").strip().lower()
    if clean_app in APP_DISPLAY_META:
        return APP_DISPLAY_META[clean_app]
    if domain:
        clean_dom = normalize_domain(domain)
        if clean_dom == "youtube.com":
            return ("YouTube", "▶️")
        if clean_dom == "reddit.com":
            return ("Reddit", "🔴")
        if clean_dom in ("twitter.com", "x.com"):
            return ("Twitter", "🐦")
        if clean_dom == "github.com":
            return ("GitHub", "💻")
        if clean_dom == "figma.com":
            return ("Figma", "🎨")
    label = app_name.removesuffix(".exe").removesuffix(".EXE") or "Desktop"
    return (label, "💻")


def classify_domain(
    domain: str | None,
    rules: dict[str, TelemetryCategory] | None = None,
    blocklist: Iterable[str] | None = None,
) -> TelemetryCategory:
    """Resolve category for a domain using blocklist overrides then most-specific rule."""
    clean = normalize_domain(domain or "")
    if not clean:
        return "uncategorized"

    if blocklist:
        for blocked in blocklist:
            b = normalize_domain(blocked)
            if b and domain_matches(clean, b):
                return "distraction"

    effective_rules = rules if rules is not None else DEFAULT_DOMAIN_RULES
    if clean in effective_rules:
        return effective_rules[clean]

    best_match = ""
    best_cat: TelemetryCategory = "uncategorized"
    for rule_domain, cat in effective_rules.items():
        if domain_matches(clean, rule_domain) and len(rule_domain) > len(best_match):
            best_match = rule_domain
            best_cat = cat
    return best_cat


def classify_os_window(
    app_name: str,
    window_title: str = "",
    *,
    rules: dict[str, TelemetryCategory] | None = None,
    blocklist: Iterable[str] | None = None,
) -> tuple[TelemetryCategory, str | None]:
    """
    Classify a foreground desktop window purely in memory.
    Returns (category, optional_redacted_domain_hint); raw window_title is never persisted.
    """
    clean_app = app_name.strip().lower()
    lowered_title = (window_title or "").lower()

    if blocklist:
        for item in blocklist:
            token = item.strip().lower()
            if not token:
                continue
            if token == clean_app or token in clean_app or (lowered_title and token in lowered_title):
                return "distraction", token if "." in token else None

    if is_sensitive_window_title(window_title):
        return "uncategorized", "sensitive.redacted"

    if clean_app in BROWSER_PROCESSES and lowered_title:
        if "youtube" in lowered_title:
            if any(kw in lowered_title for kw in _DISTRACTION_TITLE_KEYWORDS):
                return "distraction", "youtube.com"
            if any(kw in lowered_title for kw in _EDUCATIONAL_TITLE_KEYWORDS):
                return "deep_work", "youtube.com"
            return "distraction", "youtube.com"

        for hint, domain in _BROWSER_TITLE_DOMAIN_HINTS:
            if hint in lowered_title:
                return classify_domain(domain, rules=rules, blocklist=blocklist), domain

        return "uncategorized", None

    if clean_app in DEFAULT_APP_RULES:
        return DEFAULT_APP_RULES[clean_app], None

    return "uncategorized", None
