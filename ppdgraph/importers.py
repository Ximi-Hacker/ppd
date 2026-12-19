"""Importers: turn files (Sherlock reports, JSON, CSV/XLSX, PDF, TXT) into graph fragments.

A fragment is {"nodes": [...], "edges": [...], "root": id | None, "summary": str}.
Node: {"id", "type", "value", "props": {..}, "notes": str}. Edge: {"from", "to", "label"}.
Node ids are stable (see entities.make_id), so the UI merges equal phones/emails/etc.
"""
from __future__ import annotations

import base64
import csv
import io
import json
import os
import re

from .entities import (
    RELATIONS, USERNAME_RE, _clean, coerce, detect, detect_plain, make_id, scan_text, social_site,
)


def phone_warning(value: str) -> str:
    """Flag numbers that look truncated/odd but are kept anyway (old or mistyped numbers still matter)."""
    d = re.sub(r"\D", "", value)
    if d.startswith("380") and len(d) != 12:
        return f"номер неполный или с ошибкой ({len(d)} цифр вместо 12) — возможно, опечатка в базе"
    if d.startswith("7") and len(d) == 11:
        return ""
    if len(d) < 10:
        return "короткий номер — возможно, без кода страны"
    return ""


class GraphBuilder:
    def __init__(self, source: str | None = None):
        self.nodes: dict[str, dict] = {}
        self.edges: dict[tuple, dict] = {}
        self.source = source
        self.root: str | None = None

    def add(self, type_: str, value: str, props: dict | None = None, *, normalize=True, node_id=None) -> str | None:
        value = _clean(value) if value is not None else ""
        if not value:
            return None
        if normalize:
            type_, value = coerce(type_, value)
            if type_ == "phone" and not re.fullmatch(r"\+?\d+", value):
                found = [e for e in scan_text(value) if e["type"] == "phone"]
                if not found:
                    return None
                value = found[0]["value"]
        nid = node_id or make_id(type_, value)
        node = self.nodes.get(nid)
        if node is None:
            node = {"id": nid, "type": type_, "value": value, "props": {}, "notes": ""}
            self.nodes[nid] = node
            if type_ == "phone":
                note = phone_warning(value)
                if note:
                    node["props"]["Внимание"] = note
        for k, v in (props or {}).items():
            self.set_prop(nid, k, v)
        return nid

    def set_prop(self, nid: str, key: str, value) -> None:
        if value is None or value == "" or nid not in self.nodes:
            return
        value = _clean(str(value))
        props = self.nodes[nid]["props"]
        old = props.get(key)
        if not old:
            props[key] = value
        elif value not in [p.strip() for p in old.split(";")]:
            props[key] = f"{old}; {value}"

    def link(self, a: str | None, b: str | None, label: str = "") -> None:
        if not a or not b or a == b:
            return
        key = (a, b) if (b, a) not in self.edges else (b, a)
        edge = self.edges.get(key)
        label = _clean(label or "")
        if edge is None:
            self.edges[key] = {"from": key[0], "to": key[1], "label": label}
        elif label and label not in edge["label"].split(", "):
            edge["label"] = f"{edge['label']}, {label}" if edge["label"] else label

    def fragment(self, summary: str = "") -> dict:
        n, e = len(self.nodes), len(self.edges)
        return {
            "nodes": list(self.nodes.values()),
            "edges": list(self.edges.values()),
            "root": self.root,
            "summary": summary or f"Узлов: {n}, связей: {e}",
        }


# ----------------------------------------------------------------------------------
# Field-name mapping (JSON keys, CSV headers, "Key: value" lines)
# ----------------------------------------------------------------------------------

def _norm_key(key) -> str:
    k = str(key).strip().lower().replace("_", " ").replace("-", " ")
    return re.sub(r"\s+", " ", k)


NAME_KEYS = {"фио", "name", "full name", "fullname", "fio", "пиб", "піб", "имя получателя", "person",
             "полное имя", "ф.и.о.", "ф.и.о"}
FIRST_KEYS = {"first name", "firstname", "имя", "імя", "ім'я", "given name"}
LAST_KEYS = {"last name", "lastname", "фамилия", "прізвище", "surname", "family name"}
MIDDLE_KEYS = {"middle name", "отчество", "по батькові", "patronymic"}
RELATION_FIELD_KEYS = {"relation", "relationship", "role", "кем приходится", "родство", "связь", "тип связи"}
GROUP_RELATION_KEYS = {
    "relatives": "родственник", "relative": "родственник", "family": "родственник",
    "родственники": "родственник", "родня": "родственник", "родичі": "родич", "семья": "родственник",
    "friends": "друг", "друзья": "друг", "contacts": "контакт", "контакты": "контакт",
    "colleagues": "коллега", "коллеги": "коллега", "children": "ребёнок", "дети": "ребёнок",
    "parents": "родитель", "родители": "родитель", "spouse": "супруг(а)", "супруг": "супруг",
    "супруга": "супруга", "persons": "", "people": "", "люди": "", "личности": "",
}

_KEY_RULES: list[tuple[str, str]] = [
    # (regex on normalized key, entity type)
    (r"^(telegram|телеграм|tg)( username| ник| логин)?$", "username"),
    (r"(телефон|phone|tel\b|mobile|моб|номер тел|whatsapp|viber)", "phone"),
    (r"(e ?mail|почта|мейл|имейл)", "email"),
    (r"(^ip\b|ip адрес|ip address|айпи)", "ip"),
    (r"(инн|рнокпп|ипн|снилс|паспорт|passport|документ|document|tax id|\bssn\b|водител|"
     r"удостоверени|свидетельств|полис|id card|id карт)", "document"),
    (r"(день рождения|дата рождения|birth|\bdob\b|\bдр\b|д\.р\.)", "birthdate"),
    (r"(адрес|address|прописк|регистрация по|проживан)", "address"),
    (r"(^город|^city$|место рождения|birthplace|^страна$|^country$|^region$|^регион$|"
     r"^location$|^местоположение$|^місто$)", "location"),
    (r"(логин|login|username|user name|^ник|nickname|alias|никнейм)", "username"),
    (r"(соцсет|social|profile|профиль|^vk$|^вк$|facebook|instagram|twitter|tiktok|"
     r"одноклассники|^ok$|linkedin|домен vk)", "social"),
    (r"(^ссылка$|^url$|^link$|^links$|^ссылки$|website|^сайт$|^сайты$|homepage)", "website"),
    (r"(^domain$|^домен$)", "domain"),
    (r"(компан|company|employer|работа|work|организац|organization|место работы|"
     r"учеба|учёба|education|university|университет|школа|school)", "organization"),
    (r"(автомобил|^авто$|^car$|vehicle|госномер|гос номер|plate)", "car"),
    (r"(карта|card|iban|счет|счёт)", "card"),
]
_KEY_RULES_C = [(re.compile(rx), t) for rx, t in _KEY_RULES]

# Keys that look like identifiers but are actually descriptive details.
_DETAIL_KEYS = {"дата регистрации", "дата обновления", "дата", "сайт", "сайты регистрации",
                "telegram id", "статус", "ссылка на отчёт", "дата заказа", "дата изменения",
                "аватар", "avatar", "photo", "фото"}


def key_type(key) -> str | None:
    k = _norm_key(key)
    if not k or k in _DETAIL_KEYS or k.startswith("дата ") and "рожден" not in k:
        return None
    if k in NAME_KEYS:
        return "person"
    for rx, t in _KEY_RULES_C:
        if rx.search(k):
            return t
    return None


def _social_label(key) -> str:
    k = _norm_key(key)
    return {"vk": "VK", "вк": "VK", "домен vk": "VK", "telegram": "Telegram", "tg": "Telegram",
            "instagram": "Instagram", "facebook": "Facebook", "twitter": "Twitter",
            "tiktok": "TikTok", "ok": "Одноклассники"}.get(k, "")


def _value_node(b: GraphBuilder, key, value, *, strict_unknown=True) -> tuple[str | None, str]:
    """Create a node for a scalar field. Returns (node_id or None, edge_label).

    If the key gives no type and the value is not a strong identifier, returns (None, "")
    so the caller stores it as a property instead.
    """
    s = _clean(str(value))
    if not s:
        return None, ""
    kt = key_type(key) if key is not None else None
    label = ""
    if kt == "document":
        return b.add("document", s, {"Вид": str(key)}), str(key)
    if kt == "social":
        site = _social_label(key)
        t, v = detect_plain(s)
        if t not in ("social", "website"):
            if site == "VK" and re.match(r"^[\w.]+$", s):
                return b.add("social", f"https://vk.com/{s}"), "VK"
            if USERNAME_RE.match(s):
                return b.add("username", s, {"Площадка": site} if site else None), site
            if "." in s and " " not in s:
                v = "https://" + s
                t = "social" if social_site(v) else "website"
            else:
                return None, ""
        return b.add(t, v), site or (social_site(v) or "")
    if kt == "username" and _norm_key(key) in ("telegram", "телеграм", "tg", "telegram username"):
        return b.add("username", s, {"Площадка": "Telegram"}), "Telegram"
    if kt == "person":
        if len(s.split()) >= 2:
            return b.add("person", s), ""
        return None, ""
    if kt == "website":
        t, v = detect_plain(s)
        if t in ("website", "social", "domain"):
            return b.add(t, v), ""
        return None, ""
    if kt:
        t, v = coerce(kt, s)
        if kt == "phone" and not re.search(r"\d{5,}", re.sub(r"\D", "", s) or ""):
            return None, ""
        if kt == "birthdate" and t == "birthdate" and not re.match(r"\d\d\.\d\d\.\d{4}$", v):
            return None, ""
        return b.add(t, v), label
    t, v = detect_plain(s)
    strong = {"email", "website", "social", "ip", "card"}
    if t in strong or (t == "phone" and s.strip().startswith("+")):
        return b.add(t, v), ""
    if not strict_unknown and t not in ("note",):
        return b.add(t, v), ""
    return None, ""


# ----------------------------------------------------------------------------------
# Generic JSON / dict walker
# ----------------------------------------------------------------------------------

def _dict_name(d: dict) -> str | None:
    keys = {_norm_key(k): k for k in d}
    for nk, k in keys.items():
        if nk in NAME_KEYS and isinstance(d[k], str) and d[k].strip():
            return d[k]
    parts = []
    for group in (LAST_KEYS, FIRST_KEYS, MIDDLE_KEYS):
        for nk, k in keys.items():
            if nk in group and isinstance(d[k], str) and d[k].strip():
                parts.append(d[k].strip())
                break
    if parts and (len(parts) >= 2 or any(_norm_key(k) in FIRST_KEYS for k in d)):
        return " ".join(parts)
    return None


def _is_name_key(k) -> bool:
    nk = _norm_key(k)
    return nk in NAME_KEYS or nk in FIRST_KEYS or nk in LAST_KEYS or nk in MIDDLE_KEYS


def walk(b: GraphBuilder, obj, parent: str | None, key=None, get_root=None, depth=0):
    if depth > 30 or obj is None:
        return
    if isinstance(obj, list):
        for item in obj:
            walk(b, item, parent, key, get_root, depth + 1)
        return
    nk = _norm_key(key) if key is not None else ""
    if isinstance(obj, dict):
        name = _dict_name(obj)
        kt = key_type(key) if key is not None else None
        if name:
            etype = "organization" if kt == "organization" else "person"
            nid = b.add(etype, name)
            rel = ""
            for k, v in obj.items():
                if _norm_key(k) in RELATION_FIELD_KEYS and isinstance(v, str):
                    rel = v
            if not rel and nk in GROUP_RELATION_KEYS:
                rel = GROUP_RELATION_KEYS[nk]
            elif not rel and nk in RELATIONS:
                rel = nk
            if parent:
                b.link(parent, nid, rel)
            elif b.root is None:
                b.root = nid
            for k, v in obj.items():
                if _is_name_key(k) or _norm_key(k) in RELATION_FIELD_KEYS:
                    continue
                walk(b, v, nid, k, get_root, depth + 1)
            return
        if kt in ("address", "document") and all(not isinstance(v, (dict, list)) for v in obj.values()):
            pid = parent or get_root()
            if kt == "address":
                val = ", ".join(str(v) for v in obj.values() if v not in (None, ""))
                b.link(pid, b.add("address", val), "")
            else:
                num_keys = [k for k in obj if re.search(r"(number|номер|серия|series|value|значение)", _norm_key(k))]
                val = " ".join(str(obj[k]) for k in num_keys) or " ".join(str(v) for v in obj.values() if v)
                did = b.add("document", val, {"Вид": str(key)})
                for k, v in obj.items():
                    if k not in num_keys:
                        b.set_prop(did, str(k), v)
                b.link(pid, did, str(key))
            return
        for k, v in obj.items():
            walk(b, v, parent, k, get_root, depth + 1)
        return
    # scalar
    if isinstance(obj, bool):
        if parent and key is not None:
            b.set_prop(parent, str(key), "да" if obj else "нет")
        return
    s = _clean(str(obj))
    if not s:
        return
    pid = parent or get_root()
    if key is not None and _norm_key(key) in RELATIONS:
        nid = b.add("person", s)
        b.link(pid, nid, _norm_key(key))
        return
    nid, label = _value_node(b, key, s)
    if nid:
        b.link(pid, nid, label)
    elif key is not None:
        b.set_prop(pid, str(key), s)
    else:
        t, v = detect_plain(s)
        b.link(pid, b.add(t, v), "")


def _file_root(b: GraphBuilder, filename: str, attach_to: str | None):
    def get_root():
        if b.root is None:
            if attach_to:
                b.root = attach_to
            else:
                b.root = b.add("file", os.path.basename(filename), normalize=False)
        return b.root
    return get_root


def import_json(data, filename: str, attach_to: str | None = None) -> dict:
    if isinstance(data, dict) and data.get("format") == "ppdgraph":
        return {"nodes": data.get("nodes", []), "edges": data.get("edges", []), "root": None,
                "summary": "Проект PPD Graph", "project": True}
    b = GraphBuilder(filename)
    get_root = _file_root(b, filename, attach_to)
    walk(b, data, attach_to, None, get_root)
    return b.fragment()


# ----------------------------------------------------------------------------------
# Sherlock report (sherlock-report.ai) text export
# ----------------------------------------------------------------------------------

SECTION_RE = re.compile(r"^===\s*(.+?)\s*===\s*$")
KV_RE = re.compile(r"^\s*([^:]{1,60}?)\s*:\s*(.*)$")
IDENTITY_RE = re.compile(r"^(?P<name>.+?)\s+(?P<dob>\d{2}\.\d{2}\.\d{4})(?:,\s*(?P<age>\d+)\s*\S*)?\s*$")

# fields of a record block that become separate nodes (others become record properties)
_REPORT_IDENTIFIER_KEYS = {
    "фио", "имя получателя", "телефон", "телефон получателя", "email", "адрес", "адрес доставки",
    "день рождения", "инн", "логин", "telegram", "ip-адрес", "ссылка", "домен vk", "город",
    "города покупок", "паспорт", "снилс",
}
_REPORT_PHONE_PROPS = {"страна", "оператор связи", "возможные имена", "имя", "telegram id",
                       "имя пользователя"}


def looks_like_sherlock_report(text: str) -> bool:
    return bool(re.search(r"^===\s*Об отч[её]те\s*===", text, re.M)) or (
        "=== Записи по источникам ===" in text)


def _split_list(value: str) -> list[str]:
    return [p.strip() for p in re.split(r",\s*(?=[+\w])", value) if p.strip()]


def _name_matches(candidate: str, main: str) -> bool:
    """'Иванова Мария' or 'Мария И' or 'Мария И.' matches 'Иванова Мария Петровна'."""
    norm = lambda w: w.lower().replace("ё", "е").rstrip(".")
    cw = [norm(w) for w in candidate.split()]
    mw = [norm(w) for w in main.split()]
    if len(cw) < 2:
        return False
    full = [w for w in cw if len(w) > 1]
    initials = [w for w in cw if len(w) == 1]
    if not full or not all(w in mw for w in full):
        return False
    rest = [w for w in mw if w not in full]
    return all(any(r.startswith(i) for r in rest) for i in initials)


def import_sherlock_report(text: str, filename: str, attach_to: str | None = None) -> dict:
    b = GraphBuilder(filename)
    sections: list[tuple[str, list[str]]] = []
    cur_title, cur_lines = "_head", []
    for line in text.splitlines():
        m = SECTION_RE.match(line.strip())
        if m:
            sections.append((cur_title, cur_lines))
            cur_title, cur_lines = m.group(1), []
        else:
            cur_lines.append(line.rstrip())
    sections.append((cur_title, cur_lines))

    about = {}
    for title, lines in sections:
        if title.lower().startswith("об отч"):
            for ln in lines:
                m = KV_RE.match(ln)
                if m and not ln.startswith(" ") and m.group(2):
                    about[m.group(1)] = m.group(2)
    query = about.get("Запрос", "")
    report_id = b.add("file", f"Отчёт Sherlock: {query}" if query else os.path.basename(filename),
                      {k: v for k, v in about.items() if k != "Ссылка на отчёт"}, normalize=False)
    b.root = report_id
    if attach_to:
        b.link(attach_to, report_id, "отчёт")
    if query:
        qid, _ = _value_node(b, None, query, strict_unknown=False)
        if qid:
            b.set_prop(qid, "Запрос отчёта", "да")
            b.link(report_id, qid, "запрос")

    main_person: str | None = None
    main_name = ""
    persons: list[str] = []

    def person_for(name: str) -> str | None:
        if main_person and (_name_matches(name, main_name)):
            return main_person
        if len(name.split()) < 2:
            return None
        return b.add("person", name)

    # pass 1: identities
    for title, lines in sections:
        if not title.lower().startswith("личност"):
            continue
        last = None
        for ln in lines:
            if not ln.strip():
                continue
            if ln.startswith(" ") and last:
                b.nodes[last]["notes"] = (b.nodes[last]["notes"] + "\n" + ln.strip()).strip()
                continue
            parts = [p.strip() for p in ln.split("|")]
            m = IDENTITY_RE.match(parts[0])
            name = m.group("name") if m else parts[0]
            if not name or name.endswith("."):
                continue
            pid = b.add("person", name)
            if m:
                b.set_prop(pid, "Дата рождения", m.group("dob"))
                if m.group("age"):
                    b.set_prop(pid, "Возраст", m.group("age"))
                b.link(pid, b.add("birthdate", m.group("dob")), "дата рождения")
            for p in parts[1:]:
                kv = KV_RE.match(p)
                if kv:
                    b.set_prop(pid, kv.group(1), kv.group(2))
                else:
                    b.set_prop(pid, "Описание", p)
            b.link(report_id, pid, "личность")
            persons.append(pid)
            last = pid
    if persons:
        main_person = persons[0]
        main_name = b.nodes[main_person]["value"]
    anchor_main = main_person or report_id

    for title, lines in sections:
        tl = title.lower()
        if tl.startswith("общая сводка"):
            for ln in lines:
                m = KV_RE.match(ln)
                if not m:
                    continue
                for v in _split_list(m.group(2)):
                    nid, label = _value_node(b, m.group(1), v)
                    b.link(anchor_main, nid, label or "сводка")
        elif tl.startswith("адрес"):
            last = None
            for ln in lines:
                if not ln.strip():
                    continue
                if ln.startswith(" ") and last:
                    m = KV_RE.match(ln)
                    if m:
                        b.set_prop(last, m.group(1).strip(), m.group(2))
                    continue
                if "|" not in ln:
                    continue
                parts = [p.strip() for p in ln.split("|")]
                aid = b.add("address", parts[0])
                for p in parts[1:]:
                    kv = KV_RE.match(p)
                    if kv:
                        b.set_prop(aid, kv.group(1), kv.group(2))
                b.link(anchor_main, aid, "адрес")
                last = aid
        elif tl.startswith("социальные профили"):
            for block in _blocks(lines):
                platform = block.get("Платформа", "")
                link = block.get("Ссылка", "")
                pname = block.get("Имя или ID профиля", "")
                if link:
                    t, v = detect_plain(link)
                    sid = b.add("social" if t in ("social", "website", "domain") else t, v,
                                {"Платформа": platform, "Имя / ID": pname})
                else:
                    sid = b.add("username", pname, {"Платформа": platform})
                b.link(anchor_main, sid, platform)

    # records by source
    in_records = False
    rec_no = 0
    for title, lines in sections:
        tl = title.lower()
        if tl.startswith("записи по источникам"):
            in_records = True
            continue
        if not in_records:
            continue
        for block in _blocks(lines):
            if not block:
                continue
            rec_no += 1
            src = block.get("Источник записи", title)
            ids: list[tuple[str, str]] = []
            names: list[str] = []
            details: dict = {}
            for k, v in block.items():
                nk = k.lower()
                if nk == "источник записи":
                    continue
                if nk in ("фио", "имя получателя"):
                    names.append(v)
                    continue
                if nk in _REPORT_IDENTIFIER_KEYS:
                    if nk in ("города покупок",):
                        vals = _split_list(v)
                    elif "телефон" in nk or nk == "email":
                        vals = [x for x in re.split(r"[,;]\s*", v) if x.strip()]
                    else:
                        vals = [v]
                    for one in vals:
                        nid, label = _value_node(b, k, one)
                        if nid:
                            ids.append((nid, k))
                        else:
                            details[k] = v
                else:
                    details[k] = v
            person = None
            for n in names:
                pid = person_for(n)
                if pid:
                    person = person or pid
                    if pid == main_person and n != main_name:
                        b.set_prop(pid, "Варианты имени", n)
                else:
                    details["Имя в источнике"] = n
            phones = [i for i, _ in ids if b.nodes[i]["type"] == "phone"]
            anchor = person or (phones[0] if phones else (ids[0][0] if ids else None))
            short = short_title(title)
            rid = b.add("record", f"{title} #{rec_no}", None, normalize=False,
                        node_id=f"record:{rec_no}:{title.lower()}")
            b.nodes[rid]["value"] = title
            b.set_prop(rid, "Источник записи", src)
            for k, v in details.items():
                b.set_prop(rid, k, v)
            # phone-specific info goes onto the phone node too
            if phones:
                for k, v in details.items():
                    if k.lower() in _REPORT_PHONE_PROPS:
                        b.set_prop(phones[0], k, v)
            # any phone / email / link mentioned inside other fields is kept as a node too
            mentioned = []
            for k, v in details.items():
                for ent in scan_text(f"{k}: {v}"):
                    if ent["type"] in ("phone", "email", "social", "website", "document"):
                        mid = b.add(ent["type"], ent["value"], {"Вид": ent["kind"]} if ent.get("kind") else None)
                        b.set_prop(mid, "Упомянут в поле", f"{k} ({short_title(title)})")
                        mentioned.append(mid)
            if not anchor and mentioned:
                anchor = mentioned[0]
            for nid, _k in ids:
                if nid != anchor:
                    b.link(anchor, nid, short)
            for mid in mentioned:
                if mid != anchor:
                    b.link(anchor, mid, f"{short}: упоминание")
            b.link(anchor or report_id, rid, "запись")
            if person and person != main_person and main_person:
                b.link(main_person, person, "возможно связан")
    n_rec = rec_no
    summary = (f"Отчёт Sherlock: личностей {len(persons)}, записей {n_rec}, "
               f"узлов {len(b.nodes)}, связей {len(b.edges)}")
    return b.fragment(summary)


def short_title(title: str) -> str:
    return re.sub(r"^(Клиенты|Пользователи|Заказы|Заказы из|Информация об)\s+", "", title)


def _blocks(lines: list[str]) -> list[dict]:
    """Split section lines into blank-line separated 'Key: value' blocks."""
    blocks, cur = [], {}
    for ln in lines:
        if not ln.strip():
            if cur:
                blocks.append(cur)
                cur = {}
            continue
        m = KV_RE.match(ln)
        if m and not ln.startswith(" "):
            k = m.group(1).strip()
            if k in cur:
                cur[k] = f"{cur[k]}; {m.group(2).strip()}"
            else:
                cur[k] = m.group(2).strip()
    if cur:
        blocks.append(cur)
    return blocks


# ----------------------------------------------------------------------------------
# Sherlock (github sherlock-project) username search output
# ----------------------------------------------------------------------------------

def looks_like_sherlock_project(text: str) -> bool:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return False
    urlish = sum(1 for ln in lines if re.match(r"^(\[\+\]\s*[^:]+:\s*)?https?://", ln))
    return urlish >= max(1, int(len(lines) * 0.6))


def import_sherlock_project(text: str, filename: str, attach_to: str | None = None) -> dict:
    b = GraphBuilder(filename)
    stem = os.path.splitext(os.path.basename(filename))[0]
    root = attach_to or b.add("username", stem)
    b.root = root
    for ln in text.splitlines():
        ln = ln.strip()
        m = re.match(r"^(?:\[\+\]\s*([^:]+):\s*)?(https?://\S+)", ln)
        if not m:
            continue
        site = m.group(1) or social_site(m.group(2)) or ""
        t, v = detect_plain(m.group(2))
        nid = b.add("social" if t in ("social", "website") else t, v, {"Площадка": site} if site else None)
        b.link(root, nid, site)
    return b.fragment(f"Sherlock: найдено профилей {len(b.nodes) - 1}")


# ----------------------------------------------------------------------------------
# Tables (CSV / XLSX)
# ----------------------------------------------------------------------------------

def _rows_from_csv(text: str) -> list[dict]:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    return list(csv.DictReader(io.StringIO(text), dialect=dialect))


def _rows_from_xlsx(raw: bytes) -> list[dict]:
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    rows: list[dict] = []
    for ws in wb.worksheets:
        it = ws.iter_rows(values_only=True)
        header = None
        for r in it:
            if header is None:
                if r and any(c not in (None, "") for c in r):
                    header = [str(c).strip() if c is not None else f"col{i}" for i, c in enumerate(r)]
                continue
            if r and any(c not in (None, "") for c in r):
                rows.append({header[i]: c for i, c in enumerate(r) if i < len(header) and c not in (None, "")})
    return rows


def import_table(rows: list[dict], filename: str, attach_to: str | None = None) -> dict:
    headers = list(rows[0].keys()) if rows else []
    hn = {_norm_key(h) for h in headers}
    if {"url user", "exists"} <= hn:   # Sherlock-project CSV
        b = GraphBuilder(filename)
        for r in rows:
            r = {_norm_key(k): v for k, v in r.items()}
            if str(r.get("exists", "")).lower() not in ("claimed", "true", "1", "yes"):
                continue
            uid = attach_to or b.add("username", r.get("username", ""))
            b.root = b.root or uid
            t, v = detect_plain(r.get("url user", ""))
            site = r.get("name", "")
            nid = b.add("social" if t in ("social", "website") else t, v, {"Площадка": site})
            b.link(uid, nid, site)
        return b.fragment(f"Sherlock CSV: профилей {len(b.nodes) - 1}")
    b = GraphBuilder(filename)
    get_root = _file_root(b, filename, attach_to)
    for row in rows:
        row = {k: v for k, v in row.items() if k is not None and v not in (None, "")}
        if not row:
            continue
        if _dict_name(row):
            walk(b, row, attach_to, None, get_root)
            continue
        # no name column: first identifier-like column is the row anchor
        anchor = None
        for k, v in row.items():
            nid, _ = _value_node(b, k, v, strict_unknown=False)
            if nid:
                anchor = nid
                break
        if anchor is None:
            continue
        if attach_to:
            b.link(attach_to, anchor, "")
        for k, v in row.items():
            walk(b, v, anchor, k, get_root)
    return b.fragment(f"Таблица: строк {len(rows)}, узлов {len(b.nodes)}")


# ----------------------------------------------------------------------------------
# Free text (TXT / PDF)
# ----------------------------------------------------------------------------------

def import_text(text: str, filename: str, attach_to: str | None = None) -> dict:
    if looks_like_sherlock_report(text):
        return import_sherlock_report(text, filename, attach_to)
    if looks_like_sherlock_project(text):
        return import_sherlock_project(text, filename, attach_to)
    b = GraphBuilder(filename)
    root = attach_to
    # "ФИО: ..." line defines the root person
    for ln in text.splitlines():
        m = KV_RE.match(ln)
        if m and _norm_key(m.group(1)) in NAME_KEYS and len(m.group(2).split()) >= 2:
            pid = b.add("person", m.group(2))
            if root:
                b.link(root, pid, "")
            root = pid
            break
    if root is None:
        root = b.add("file", os.path.basename(filename), normalize=False)
    b.root = root
    taken = set()
    for ln in text.splitlines():
        m = KV_RE.match(ln)
        if not m or not m.group(2).strip():
            continue
        key, val = m.group(1).strip(), m.group(2).strip()
        if _norm_key(key) in NAME_KEYS:
            continue
        if _norm_key(key) in RELATIONS:
            d = detect(f"{key}: {val}")
            nid = b.add(d["type"], d["value"])
            b.link(root, nid, d["relation"] or "")
            taken.add(nid)
            continue
        nid, label = _value_node(b, key, val)
        if nid:
            b.link(root, nid, label)
            taken.add(nid)
    for ent in scan_text(text):
        if ent["id"] in taken:
            continue
        nid = b.add(ent["type"], ent["value"], {"Вид": ent["kind"]} if ent.get("kind") else None)
        b.link(root, nid, ent.get("kind") or "")
    return b.fragment(f"Текст: найдено узлов {len(b.nodes)}")


def pdf_text(raw: bytes) -> str:
    import logging
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(raw))
    text = "\n".join((p.extract_text() or "") for p in reader.pages)
    return re.sub(r"(https?):/\s+/", r"\1://", text)  # PDF breaks "https://" into "https:/ /"


# ----------------------------------------------------------------------------------
# Entry point
# ----------------------------------------------------------------------------------

def _decode_text(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16", "cp1251"):
        try:
            text = raw.decode(enc)
            if enc == "utf-16" and not raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
                continue
            return text
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def import_bytes(filename: str, raw: bytes, attach_to: str | None = None) -> dict:
    ext = os.path.splitext(filename.lower())[1]
    if ext == ".pdf" or raw[:5] == b"%PDF-":
        frag = import_text(pdf_text(raw), filename, attach_to)
        frag["summary"] = "PDF → " + frag["summary"]
        return frag
    if ext in (".xlsx", ".xlsm") or raw[:2] == b"PK":
        return import_table(_rows_from_xlsx(raw), filename, attach_to)
    text = _decode_text(raw)
    stripped = text.lstrip()
    if ext in (".json", ".ppdg") or stripped[:1] in ("{", "["):
        try:
            return import_json(json.loads(stripped), filename, attach_to)
        except json.JSONDecodeError:
            if ext in (".json", ".ppdg"):
                lines = [json.loads(ln) for ln in stripped.splitlines() if ln.strip().startswith("{")]
                return import_json(lines, filename, attach_to)
    if ext in (".csv", ".tsv"):
        return import_table(_rows_from_csv(text), filename, attach_to)
    return import_text(text, filename, attach_to)


def import_base64(filename: str, b64: str, attach_to: str | None = None) -> dict:
    return import_bytes(filename, base64.b64decode(b64), attach_to)
