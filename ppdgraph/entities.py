"""Entity types and automatic detection of an entity type from a raw value."""
from __future__ import annotations

import re
import unicodedata
from urllib.parse import urlparse

# key -> (label, color, Maltego entity type, Maltego main property)
ENTITY_TYPES: dict[str, dict] = {
    "person":       {"label": "Человек",        "color": "#4f8cff", "maltego": "maltego.Person",        "mprop": "person.fullname"},
    "phone":        {"label": "Телефон",        "color": "#2ecc71", "maltego": "maltego.PhoneNumber",   "mprop": "phonenumber"},
    "email":        {"label": "Email",          "color": "#f1c40f", "maltego": "maltego.EmailAddress",  "mprop": "email"},
    "username":     {"label": "Никнейм",        "color": "#9b59b6", "maltego": "maltego.Alias",         "mprop": "alias"},
    "social":       {"label": "Соцсеть",        "color": "#e67e22", "maltego": "maltego.URL",           "mprop": "url"},
    "website":      {"label": "Сайт / URL",     "color": "#1abc9c", "maltego": "maltego.URL",           "mprop": "url"},
    "domain":       {"label": "Домен",          "color": "#16a085", "maltego": "maltego.Domain",        "mprop": "fqdn"},
    "ip":           {"label": "IP-адрес",       "color": "#7f8c8d", "maltego": "maltego.IPv4Address",   "mprop": "ipv4-address"},
    "address":      {"label": "Адрес",          "color": "#e74c3c", "maltego": "maltego.Location",      "mprop": "location.name"},
    "location":     {"label": "Город / место",  "color": "#c0392b", "maltego": "maltego.Location",      "mprop": "location.name"},
    "document":     {"label": "Документ",       "color": "#d35400", "maltego": "maltego.Phrase",        "mprop": "text"},
    "organization": {"label": "Организация",    "color": "#34495e", "maltego": "maltego.Organization",  "mprop": "title"},
    "birthdate":    {"label": "Дата рождения",  "color": "#ff6b9d", "maltego": "maltego.Phrase",        "mprop": "text"},
    "car":          {"label": "Автомобиль",     "color": "#95a5a6", "maltego": "maltego.Phrase",        "mprop": "text"},
    "card":         {"label": "Банк. карта",    "color": "#27ae60", "maltego": "maltego.Phrase",        "mprop": "text"},
    "record":       {"label": "Запись источника", "color": "#6c7a89", "maltego": "maltego.Phrase",      "mprop": "text"},
    "file":         {"label": "Отчёт / файл",  "color": "#bdc3c7", "maltego": "maltego.Document",      "mprop": "url"},
    "note":         {"label": "Заметка",        "color": "#a0a4ab", "maltego": "maltego.Phrase",        "mprop": "text"},
}

# Relation words: "брат: Иванов Иван" -> person linked with label "брат".
RELATIONS = {
    "мать", "мама", "отец", "папа", "брат", "сестра", "сын", "дочь", "жена", "муж",
    "супруг", "супруга", "бабушка", "дедушка", "внук", "внучка", "дядя", "тётя", "тетя",
    "племянник", "племянница", "двоюродный брат", "двоюродная сестра", "тесть", "тёща",
    "теща", "свекор", "свекровь", "зять", "невестка", "родственник", "родственница",
    "друг", "подруга", "знакомый", "знакомая", "коллега", "партнер", "партнёр",
    "сожитель", "сожительница", "бывший муж", "бывшая жена", "работодатель",
    # Ukrainian
    "мати", "батько", "сестра", "син", "донька", "дружина", "чоловік", "дід", "баба",
    "родич",
    # English
    "mother", "father", "brother", "sister", "son", "daughter", "wife", "husband",
    "spouse", "relative", "friend", "colleague", "partner",
}

# Prefix keyword -> forced type. Matching is case-insensitive on the whole prefix.
TYPE_PREFIXES = {
    "person": ["фио", "имя", "человек", "пиб", "name", "full name", "fullname", "person"],
    "phone": ["тел", "телефон", "моб", "мобильный", "номер", "phone", "mobile", "tel", "whatsapp", "viber"],
    "email": ["email", "e-mail", "почта", "мейл", "имейл", "mail"],
    "username": ["ник", "никнейм", "логин", "username", "login", "nick", "nickname", "alias"],
    "social": ["соцсеть", "профиль", "social", "profile"],
    "website": ["сайт", "url", "ссылка", "link", "website"],
    "domain": ["домен", "domain"],
    "ip": ["ip", "ip-адрес", "айпи"],
    "address": ["адрес", "адреса", "прописка", "регистрация", "проживает", "address", "адреса проживания"],
    "location": ["город", "место", "city", "location", "місто", "страна", "country"],
    "document": [
        "паспорт", "документ", "инн", "снилс", "рнокпп", "ипн", "загранпаспорт", "id",
        "водительское", "права", "вод. удостоверение", "id-карта", "свидетельство",
        "passport", "document", "tax id", "ssn", "polis", "полис",
    ],
    "organization": ["организация", "компания", "работа", "место работы", "фирма", "company",
                     "organization", "employer", "work", "учеба", "учёба", "университет", "школа"],
    "birthdate": ["др", "д.р.", "дата рождения", "день рождения", "родился", "родилась",
                  "birthday", "birth date", "dob", "date of birth"],
    "car": ["авто", "автомобиль", "машина", "номер авто", "госномер", "car", "vehicle", "plate"],
    "card": ["карта", "банковская карта", "card", "iban", "счет", "счёт"],
    "note": ["заметка", "примечание", "note", "комментарий"],
}
_PREFIX_LOOKUP = {p: t for t, ps in TYPE_PREFIXES.items() for p in ps}

SOCIAL_SITES = {
    "vk.com": "VK", "m.vk.com": "VK", "vk.ru": "VK", "facebook.com": "Facebook", "fb.com": "Facebook",
    "m.facebook.com": "Facebook", "instagram.com": "Instagram", "t.me": "Telegram",
    "telegram.me": "Telegram", "twitter.com": "Twitter", "x.com": "X", "tiktok.com": "TikTok",
    "youtube.com": "YouTube", "linkedin.com": "LinkedIn", "ok.ru": "Одноклассники",
    "github.com": "GitHub", "gitlab.com": "GitLab", "reddit.com": "Reddit",
    "pinterest.com": "Pinterest", "snapchat.com": "Snapchat", "tumblr.com": "Tumblr",
    "twitch.tv": "Twitch", "soundcloud.com": "SoundCloud", "medium.com": "Medium",
    "habr.com": "Habr", "steamcommunity.com": "Steam", "discord.com": "Discord",
    "threads.net": "Threads", "mastodon.social": "Mastodon", "spotify.com": "Spotify",
    "flickr.com": "Flickr", "vimeo.com": "Vimeo", "patreon.com": "Patreon",
    "behance.net": "Behance", "dribbble.com": "Dribbble", "quora.com": "Quora",
    "livejournal.com": "LiveJournal", "my.mail.ru": "Мой Мир", "wa.me": "WhatsApp", "vb.me": "Viber", "viber.com": "Viber", "love.ru": "Love.ru",
    "mamba.ru": "Mamba", "badoo.com": "Badoo", "tinder.com": "Tinder", "olx.ua": "OLX", "olx.kz": "OLX",
    "about.me": "About.me", "pastebin.com": "Pastebin", "chess.com": "Chess.com",
    "duolingo.com": "Duolingo", "linktr.ee": "Linktree", "keybase.io": "Keybase",
}

ORG_MARKERS = re.compile(
    r"(^|\s|\")(ООО|ОАО|ЗАО|ПАО|АО|ИП|ТОВ|ФОП|ПП|ЧП|ПрАТ|LLC|Inc\.?|Ltd\.?|GmbH|Corp\.?|"
    r"Университет|университет|Банк|банк|Bank|University|Company|Компания|компания)(\s|$|\"|,)"
)
ADDRESS_MARKERS = re.compile(
    r"(\bул\.|\bул\s|\bулица\b|\bвул\.|\bвулиця\b|\bпросп|\bпр-т\b|\bпер\.|\bпереулок\b|\bпров\.|"
    r"\bбульв|\bб-р\b|\bшоссе\b|\bнаб\.|\bплощадь\b|\bпл\.|\bд\.\s*\d|\bдом\s*\d|\bкв\.|\bкв\s*\d|"
    r"\bг\.\s*[А-ЯЁA-Z]|\bм\.\s*[А-ЯІЇЄA-Z]|\bобл\.|\bобласть\b|\bр-н\b|\bрайон\b|\bсело\b|\bс\.\s*[А-ЯІЇЄ]|"
    r"\bstreet\b|\bst\.|\bavenue\b|\bave\.|\broad\b|\bapt\.?\b)",
    re.IGNORECASE,
)

EMAIL_RE = re.compile(r"^[\w.+%-]+@[\w-]+(\.[\w-]+)*\.[A-Za-zА-Яа-я]{2,}$")
URL_RE = re.compile(r"^(https?://|www\.)\S+$", re.IGNORECASE)
IPV4_RE = re.compile(r"^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$")
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$", re.IGNORECASE)
DATE_RE = re.compile(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$")
PLATE_RE = re.compile(
    r"^[A-ZА-ЯІ]{2}\s?\d{4}\s?[A-ZА-ЯІ]{2}$|^[A-ZА-Я]\s?\d{3}\s?[A-ZА-Я]{2}\s?\d{2,3}$", re.IGNORECASE
)
USERNAME_RE = re.compile(r"^@?[A-Za-z0-9_][A-Za-z0-9_.\-]{2,40}$")
NAME_WORD_RE = re.compile(r"^[A-ZА-ЯЁІЇЄҐ][a-zа-яёіїєґ'’\-]+\.?$|^[A-ZА-ЯЁІЇЄҐ]\.$")

# Patterns used when scanning free text (PDF, TXT).
SCAN_PATTERNS = [
    ("email", re.compile(r"[\w.+%-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}")),
    ("url", re.compile(r"(?:https?://|www\.)[^\s<>\"'()\[\]]+", re.IGNORECASE)),
    ("ip", re.compile(r"(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])")),
    ("card", re.compile(r"(?<!\d)(?:\d{4}[ -]?){3}\d{4}(?!\d)")),
    ("phone", re.compile(r"(?<![\w+])(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?)\d{2,4}[\s-]?\d{2}[\s-]?\d{2}(?!\d)")),
]


def _clean(value: str) -> str:
    value = unicodedata.normalize("NFC", str(value))
    return re.sub(r"\s+", " ", value).strip().strip(",;")


def normalize_phone(raw: str) -> str | None:
    s = raw.strip()
    plus = s.startswith("+")
    digits = re.sub(r"\D", "", s)
    if not (7 <= len(digits) <= 15):
        return None
    if re.search(r"[^\d\s()+\-.]", s):
        return None
    if plus:
        return "+" + digits
    if len(digits) == 10 and digits.startswith("0"):       # 0671234567 -> +380671234567
        return "+38" + digits
    if len(digits) == 11 and digits.startswith("80"):      # 80671234567 -> +380671234567 (UA, "3" lost)
        return "+3" + digits
    if len(digits) == 11 and digits.startswith("8"):       # 89161234567 -> +79161234567
        return "+7" + digits[1:]
    if len(digits) == 12 and digits.startswith("380"):
        return "+" + digits
    if len(digits) == 11 and digits.startswith("7"):
        return "+" + digits
    if len(digits) >= 10:
        return "+" + digits
    return digits


def luhn_ok(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def social_site(url: str) -> str | None:
    try:
        host = urlparse(url if "://" in url else "https://" + url).hostname or ""
    except ValueError:
        return None
    host = host.lower()
    if host.startswith("www."):
        host = host[4:]
    if host in SOCIAL_SITES:
        return SOCIAL_SITES[host]
    parts = host.split(".")
    for i in range(1, len(parts) - 1):
        cand = ".".join(parts[i:])
        if cand in SOCIAL_SITES:
            return SOCIAL_SITES[cand]
    return None


def _looks_like_name(value: str) -> bool:
    words = value.split()
    if not 2 <= len(words) <= 4:
        return False
    return all(NAME_WORD_RE.match(w) for w in words)


def _split_prefix(value: str):
    """'брат: Иванов Иван' -> ('брат', 'Иванов Иван'). Returns (None, value) if no known prefix."""
    m = re.match(r"^\s*([^:=\-–—]{1,40}?)\s*(?::|=|\s[-–—]\s)\s*(.+)$", value)
    if not m:
        return None, value
    prefix = m.group(1).strip().lower().rstrip(".")
    rest = m.group(2).strip()
    if "://" in value and value.lower().startswith(("http", "www")):
        return None, value
    if prefix in RELATIONS or prefix in _PREFIX_LOOKUP:
        return prefix, rest
    return None, value


def detect_plain(value: str) -> tuple[str, str]:
    """Detect entity type for a value without prefix. Returns (type, normalized_value)."""
    v = _clean(value)
    if not v:
        return "note", v
    if EMAIL_RE.match(v):
        return "email", v.lower()
    if URL_RE.match(v):
        url = v if v.lower().startswith("http") else "https://" + v
        return ("social" if social_site(url) else "website"), url
    if IPV4_RE.match(v):
        return "ip", v
    digits = re.sub(r"[\s-]", "", v)
    if re.fullmatch(r"\d{16}", digits) and luhn_ok(digits):
        return "card", " ".join(digits[i:i + 4] for i in range(0, 16, 4))
    m = DATE_RE.match(v)
    if m:
        if m.group(1):
            d, mo, y = int(m.group(1)), int(m.group(2)), m.group(3)
        else:
            y, mo, d = m.group(4), int(m.group(5)), int(m.group(6))
        if 1 <= d <= 31 and 1 <= mo <= 12:
            return "birthdate", f"{d:02d}.{mo:02d}.{y}"
    if re.fullmatch(r"[\d\s()+\-.]+", v):
        p = normalize_phone(v)
        if p and (v.startswith("+") or len(re.sub(r"\D", "", v)) >= 9):
            return "phone", p
    if PLATE_RE.match(v):
        return "car", v.upper().replace(" ", "")
    if ORG_MARKERS.search(v):
        return "organization", v
    if ADDRESS_MARKERS.search(v) or (re.search(r"\d", v) and v.count(",") >= 2):
        return "address", v
    if DOMAIN_RE.match(v) and not v.lower().endswith((".jpg", ".png", ".pdf", ".txt")):
        return "domain", v.lower()
    if _looks_like_name(v):
        return "person", v
    if v.startswith("@") and USERNAME_RE.match(v):
        return "username", v[1:]
    if USERNAME_RE.match(v) and " " not in v and not v.isdigit():
        return "username", v
    return "note", v


def coerce(type_: str, value: str) -> tuple[str, str]:
    """Normalize a value whose type is already known (e.g. from prefix or JSON key)."""
    v = _clean(value)
    if type_ == "phone":
        p = normalize_phone(v)
        return "phone", p or v
    if type_ == "email":
        return "email", v.lower()
    if type_ in ("website", "social"):
        t, nv = detect_plain(v)
        if t in ("website", "social"):
            return t, nv
        if type_ == "social" and USERNAME_RE.match(v):
            return "username", v.lstrip("@")
        return type_, v
    if type_ == "username":
        return "username", v.lstrip("@")
    if type_ == "birthdate":
        t, nv = detect_plain(v)
        return "birthdate", nv if t == "birthdate" else v
    if type_ == "card":
        digits = re.sub(r"[\s-]", "", v)
        if re.fullmatch(r"\d{16}", digits):
            return "card", " ".join(digits[i:i + 4] for i in range(0, 16, 4))
        return "card", v
    if type_ == "car":
        return "car", v.upper()
    if type_ == "domain":
        return "domain", v.lower()
    return type_, v


def detect(value: str) -> dict:
    """Detect entity in a manual-entry line.

    Returns {"type", "value", "id", "relation", "kind"}; relation is the edge label
    when the line started with a relation word ("брат: ..."), kind is the document
    kind for document prefixes ("паспорт: ...").
    """
    prefix, rest = _split_prefix(_clean(value))
    relation = None
    kind = None
    if prefix and prefix in RELATIONS:
        relation = prefix
        t, v = detect_plain(rest)
        if t in ("note", "username", "organization"):
            t, v = "person", _clean(rest)
    elif prefix:
        t, v = coerce(_PREFIX_LOOKUP[prefix], rest)
        if t == "document":
            kind = prefix
    else:
        t, v = detect_plain(value)
    return {"type": t, "value": v, "id": make_id(t, v), "relation": relation, "kind": kind}


def make_id(type_: str, value: str) -> str:
    """Stable id so the same phone/email from different sources merges into one node."""
    v = _clean(value).lower()
    if type_ == "phone":
        v = re.sub(r"[^\d+]", "", v)
    elif type_ in ("website", "social"):
        v = re.sub(r"^https?://(www\.)?", "", v).rstrip("/")
    elif type_ == "person":
        v = v.replace("ё", "е")
    return f"{type_}:{v}"


def scan_text(text: str) -> list[dict]:
    """Find entities (emails, phones, URLs, IPs, cards, dates) in free text."""
    found: list[dict] = []
    seen: set[str] = set()
    taken: list[tuple[int, int]] = []

    def overlaps(a: int, b: int) -> bool:
        return any(a < y and x < b for x, y in taken)

    for kind, rx in SCAN_PATTERNS:
        for m in rx.finditer(text):
            if overlaps(m.start(), m.end()):
                continue
            raw = m.group(0).rstrip(".,;:")
            if kind == "url":
                if "sherlock-report" in raw.lower():
                    continue
                t, v = detect_plain(raw)
            elif kind == "card":
                digits = re.sub(r"\D", "", raw)
                if not luhn_ok(digits):
                    continue
                t, v = coerce("card", raw)
            elif kind == "phone":
                digits = re.sub(r"\D", "", raw)
                if len(digits) < 9 or (not raw.startswith("+") and len(set(digits)) < 3):
                    continue
                t, v = "phone", normalize_phone(raw) or raw
                ctx = text[max(0, m.start() - 40):m.start()].lower()
                kw = re.search(r"(инн|іпн|ипн|рнокпп|снилс|паспорт|telegram id|tg id|\bid\b|\bид\b|telegram)\W*$", ctx)
                if kw and not raw.startswith("+"):
                    word = kw.group(1)
                    kind_ = "Telegram ID" if word in ("telegram", "telegram id", "tg id") else word.upper()
                    v = re.sub(r"\D", "", raw)
                    taken.append((m.start(), m.end()))
                    eid = make_id("document", v)
                    if eid not in seen:
                        seen.add(eid)
                        found.append({"type": "document", "value": v, "id": eid, "kind": kind_})
                    continue
            elif kind == "birthdate":
                t, v = detect_plain(raw)
                if t != "birthdate":
                    continue
            else:
                t, v = coerce(kind, raw)
            taken.append((m.start(), m.end()))
            eid = make_id(t, v)
            if eid not in seen:
                seen.add(eid)
                found.append({"type": t, "value": v, "id": eid})
    return found
