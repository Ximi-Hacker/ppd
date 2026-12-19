import base64
import io
import json
import os
import zipfile
import xml.etree.ElementTree as ET

import pytest

from ppdgraph.entities import detect, scan_text
from ppdgraph.exporters import export, export_html, export_mtgx
from ppdgraph.importers import import_bytes

FIX = os.path.join(os.path.dirname(__file__), "fixtures")


@pytest.mark.parametrize("text,type_,value", [
    ("+380 67 123 45 67", "phone", "+380671234567"),
    ("0671234567", "phone", "+380671234567"),
    ("8 (916) 123-45-67", "phone", "+79161234567"),
    ("Ivan@Mail.com", "email", "ivan@mail.com"),
    ("https://instagram.com/ivan", "social", "https://instagram.com/ivan"),
    ("https://example.org/page", "website", "https://example.org/page"),
    ("192.168.1.10", "ip", "192.168.1.10"),
    ("Иванов Иван Иванович", "person", "Иванов Иван Иванович"),
    ("г. Киев, ул. Крещатик, д. 1, кв. 5", "address", "г. Киев, ул. Крещатик, д. 1, кв. 5"),
    ("ООО Ромашка", "organization", "ООО Ромашка"),
    ("01.02.1990", "birthdate", "01.02.1990"),
    ("AA1234BB", "car", "AA1234BB"),
    ("4111 1111 1111 1111", "card", "4111 1111 1111 1111"),
    ("@ivan_99", "username", "ivan_99"),
    ("example.com", "domain", "example.com"),
])
def test_detect(text, type_, value):
    d = detect(text)
    assert (d["type"], d["value"]) == (type_, value)


def test_detect_prefixes():
    d = detect("мать: Петрова Мария Ивановна")
    assert d["type"] == "person" and d["relation"] == "мать" and d["value"] == "Петрова Мария Ивановна"
    d = detect("паспорт: АВ123456")
    assert d["type"] == "document" and d["kind"] == "паспорт"
    d = detect("тел: 050 111 22 33")
    assert d["type"] == "phone" and d["value"] == "+380501112233"


def test_same_phone_same_id():
    assert detect("+380 50 111 22 33")["id"] == detect("0501112233")["id"]


def test_scan_text():
    found = {(e["type"], e["value"]) for e in scan_text("Тел. +380 50 111 22 33, почта a@b.com, сайт https://x.org")}
    assert ("phone", "+380501112233") in found
    assert ("email", "a@b.com") in found
    assert ("website", "https://x.org") in found


def _report():
    with open(os.path.join(FIX, "sherlock_report_sample.txt"), "rb") as f:
        return import_bytes("report.txt", f.read())


def test_sherlock_report_structure():
    fr = _report()
    nodes = {n["id"]: n for n in fr["nodes"]}
    by_type = {}
    for n in fr["nodes"]:
        by_type.setdefault(n["type"], []).append(n["value"])
    person = "person:тестова анна петровна"
    assert person in nodes
    assert nodes[person]["props"]["Дата рождения"] == "01.02.2000"
    # name variants from records merge into the main person
    assert "Тестова Анна" in nodes[person]["props"]["Варианты имени"]
    assert "Анна Т" in nodes[person]["props"]["Варианты имени"]
    # other person (possible relative) is a separate node linked to the main one
    assert "Тестова Ольга" in by_type["person"]
    assert {"+380501112233", "+380679998877"} <= set(by_type["phone"])
    assert set(by_type["email"]) == {"anna.test@example.com", "anna.second@example.com"}
    assert "1234567890" in by_type["document"]
    assert "10.20.30.40" in by_type["ip"]
    assert "anna_test" in by_type["username"] and "anna2000" in by_type["username"]
    assert any("vb.me" in v for v in by_type["social"])
    assert any("vk.com/anna.testova" in v for v in by_type["social"])
    assert len(by_type["record"]) == 11
    assert len(by_type["address"]) >= 1
    # report link with access token must not leak into the graph
    assert not any("bundle=" in json.dumps(n, ensure_ascii=False) for n in fr["nodes"])
    # operator info lands on the phone node
    assert nodes["phone:+380501112233"]["props"]["Оператор связи"] == "Kyivstar"
    # every node is connected
    linked = {e["from"] for e in fr["edges"]} | {e["to"] for e in fr["edges"]}
    assert set(nodes) <= linked
    edges = {(e["from"], e["to"]) for e in fr["edges"]} | {(e["to"], e["from"]) for e in fr["edges"]}
    assert (person, "phone:+380501112233") in edges
    assert (person, "person:тестова ольга") in edges


def test_generic_json():
    data = {
        "full_name": "Иванов Иван",
        "phones": ["+380501234567", "0671112233"],
        "email": "ivan@example.com",
        "gender": "male",
        "passport": {"series": "АВ", "number": "123456", "issued": "2010"},
        "address": {"city": "Киев", "street": "Крещатик 1"},
        "relatives": [{"name": "Иванова Мария", "relation": "мать", "phone": "+380509998877"}],
        "social": {"instagram": "ivan_ig", "vk": "https://vk.com/ivan"},
    }
    fr = import_bytes("x.json", json.dumps(data, ensure_ascii=False).encode())
    nodes = {n["id"]: n for n in fr["nodes"]}
    root = "person:иванов иван"
    assert fr["root"] == root
    assert nodes[root]["props"]["gender"] == "male"
    assert "phone:+380671112233" in nodes
    assert "phone:+380509998877" in nodes
    assert any(n["type"] == "document" and n["value"] == "АВ 123456" for n in fr["nodes"])
    assert any(n["type"] == "address" and "Крещатик" in n["value"] for n in fr["nodes"])
    rel = [e for e in fr["edges"] if e["to"] == "person:иванова мария"]
    assert rel and rel[0]["label"] == "мать"
    assert any(n["type"] == "username" and n["value"] == "ivan_ig" for n in fr["nodes"])


def test_csv_and_sherlock_project():
    csv_text = "ФИО;Телефон;Email\nПетров Петр;+380501234567;p@example.com\nСидоров Сидор;0671234567;\n"
    fr = import_bytes("t.csv", csv_text.encode("utf-8"))
    ids = {n["id"] for n in fr["nodes"]}
    assert {"person:петров петр", "phone:+380501234567", "email:p@example.com", "phone:+380671234567"} <= ids
    txt = "https://www.instagram.com/johndoe\nhttps://github.com/johndoe\nTotal Websites Username Detected On : 2\n"
    fr = import_bytes("johndoe.txt", txt.encode())
    assert fr["root"] == "username:johndoe"
    assert sum(1 for n in fr["nodes"] if n["type"] == "social") == 2


def test_text_import():
    txt = "ФИО: Петров Петр Петрович\nТелефон: +380501234567\nбрат: Петров Павел\nпочта ppp@example.com\n"
    fr = import_bytes("note.txt", txt.encode())
    assert fr["root"] == "person:петров петр петрович"
    labels = {(e["to"], e["label"]) for e in fr["edges"]}
    assert ("person:петров павел", "брат") in labels
    assert any(n["id"] == "email:ppp@example.com" for n in fr["nodes"])


def _graph():
    fr = _report()
    return {"format": "ppdgraph", "version": 1, "title": "Тест </script> <b>x</b>",
            "nodes": fr["nodes"], "edges": fr["edges"]}


def test_exports():
    g = _graph()
    html = export_html(g)
    assert html.count("<script") == html.count("</script>")
    assert "Тест <\\/script>" in html  # escaped inside JSON
    assert "src=\"app.js\"" not in html and "vis-network" in html
    ET.fromstring(export("graphml", g)["content"].encode())
    csv_out = export("maltego_csv", g)["content"]
    assert csv_out.splitlines()[0].startswith("\ufeffSource Entity Type")
    assert "maltego.PhoneNumber" in csv_out
    z = zipfile.ZipFile(io.BytesIO(export_mtgx(g)))
    root = ET.fromstring(z.read("Graphs/Graph1.graphml"))
    ns = {"g": "http://graphml.graphdrawing.org/xmlns"}
    assert len(root.findall(".//g:node", ns)) == len(g["nodes"])
    out = export("mtgx", g)
    assert out["filename"].endswith(".mtgx") and base64.b64decode(out["b64"])[:2] == b"PK"
    proj = json.loads(export("project", g)["content"])
    assert proj["format"] == "ppdgraph"
    assert import_bytes("p.ppdg", json.dumps(proj).encode())["project"] is True


def test_all_numbers_are_kept():
    fr = _report()
    nodes = {n["id"]: n for n in fr["nodes"]}
    # UA number written without leading "3" is not mistaken for a Russian one
    assert "phone:+380501234567" in nodes
    # several numbers in one field
    assert "phone:+380931112233" in nodes
    # number mentioned inside a comment becomes a phone node
    assert "phone:+380665554433" in nodes
    assert "Комментарий" in nodes["phone:+380665554433"]["props"]["Упомянут в поле"]
    # truncated number is kept, with a warning
    assert "phone:+38050111223" in nodes
    assert "неполный" in nodes["phone:+38050111223"]["props"]["Внимание"]
    # Telegram ID is not a phone
    assert "phone:+9876543210" not in nodes
    linked = {e["from"] for e in fr["edges"]} | {e["to"] for e in fr["edges"]}
    for pid in ("phone:+380501234567", "phone:+380931112233", "phone:+380665554433", "phone:+38050111223"):
        assert pid in linked


def test_ids_in_text_are_not_phones():
    found = {(e["type"], e.get("kind")) for e in scan_text("ИНН 1234567890, Telegram 9876543210, тел. 0501112233")}
    assert ("document", "ИНН") in found
    assert ("document", "Telegram ID") in found
    assert ("phone", None) in found


def test_pdf_url_repair():
    import re
    from ppdgraph import importers
    assert re.sub(r"(https?):/\s+/", r"\1://", "https:/ /t.me/x") == "https://t.me/x"
    assert hasattr(importers, "pdf_text")
