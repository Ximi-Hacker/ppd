"""Exporters. `graph` is the project dict produced by the UI:
{"format": "ppdgraph", "version": 1, "title": str,
 "nodes": [{"id", "type", "value", "props", "notes", "x", "y"}], "edges": [{"from", "to", "label"}]}
"""
from __future__ import annotations

import base64
import csv
import io
import json
import os
import uuid
import zipfile
from xml.sax.saxutils import escape, quoteattr

from .entities import ENTITY_TYPES

WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")


def _read(name: str) -> str:
    with open(os.path.join(WEB_DIR, name), encoding="utf-8") as f:
        return f.read()


def _script_safe(js: str) -> str:
    return js.replace("</script", "<\\/script").replace("<!--", "<\\!--")


def _json_for_script(obj) -> str:
    return (json.dumps(obj, ensure_ascii=False)
            .replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def export_html(graph: dict) -> str:
    """One self-contained HTML file: opens in any browser, works offline, read-only viewer."""
    html = _read("index.html")
    css = _read("style.css")
    inline = {
        '<link rel="stylesheet" href="style.css">': f"<style>\n{css}\n</style>",
        '<script src="vendor/vis-network.min.js"></script>':
            f"<script>{_script_safe(_read('vendor/vis-network.min.js'))}</script>",
        '<script src="icons.js"></script>': f"<script>{_script_safe(_read('icons.js'))}</script>",
        '<script src="mode.js"></script>':
            "<script>window.PPD_VIEWER = true;"
            f"window.PPD_TYPES = {_json_for_script(ENTITY_TYPES)};"
            f"window.PPD_DATA = {_json_for_script(graph)};</script>",
        '<script src="app.js"></script>': f"<script>{_script_safe(_read('app.js'))}</script>",
    }
    for tag, repl in inline.items():
        if tag not in html:
            raise RuntimeError(f"template tag missing: {tag}")
        html = html.replace(tag, repl)
    title = graph.get("title") or "Граф связей"
    html = html.replace("<title>PPD Graph</title>", f"<title>{escape(title)} — PPD Graph</title>")
    return html


def export_graphml(graph: dict) -> str:
    out = io.StringIO()
    out.write('<?xml version="1.0" encoding="UTF-8"?>\n')
    out.write('<graphml xmlns="http://graphml.graphdrawing.org/xmlns">\n')
    for kid, target, name in [("label", "node", "label"), ("type", "node", "type"),
                              ("type_label", "node", "type_label"), ("notes", "node", "notes"),
                              ("props", "node", "properties"), ("color", "node", "color"),
                              ("x", "node", "x"), ("y", "node", "y"), ("elabel", "edge", "label")]:
        t = "double" if kid in ("x", "y") else "string"
        out.write(f'  <key id="{kid}" for="{target}" attr.name="{name}" attr.type="{t}"/>\n')
    out.write('  <graph id="G" edgedefault="directed">\n')
    idmap = {}
    for i, n in enumerate(graph.get("nodes", [])):
        nid = f"n{i}"
        idmap[n["id"]] = nid
        meta = ENTITY_TYPES.get(n.get("type"), ENTITY_TYPES["note"])
        out.write(f'    <node id="{nid}">\n')
        vals = {"label": n.get("value", ""), "type": n.get("type", ""), "type_label": meta["label"],
                "notes": n.get("notes", ""), "color": meta["color"],
                "props": "; ".join(f"{k}: {v}" for k, v in (n.get("props") or {}).items())}
        if n.get("x") is not None:
            vals["x"], vals["y"] = n["x"], n["y"]
        for k, v in vals.items():
            if v not in ("", None):
                out.write(f'      <data key="{k}">{escape(str(v))}</data>\n')
        out.write("    </node>\n")
    for i, e in enumerate(graph.get("edges", [])):
        if e["from"] in idmap and e["to"] in idmap:
            out.write(f'    <edge id="e{i}" source="{idmap[e["from"]]}" target="{idmap[e["to"]]}">')
            if e.get("label"):
                out.write(f'<data key="elabel">{escape(e["label"])}</data>')
            out.write("</edge>\n")
    out.write("  </graph>\n</graphml>\n")
    return out.getvalue()


def export_maltego_csv(graph: dict) -> str:
    """Table for Maltego 'Import → Import Graph from Table': one row per link."""
    nodes = {n["id"]: n for n in graph.get("nodes", [])}
    out = io.StringIO()
    out.write("\ufeff")
    w = csv.writer(out)
    w.writerow(["Source Entity Type", "Source Value", "Link Label", "Target Entity Type", "Target Value"])
    linked = set()
    for e in graph.get("edges", []):
        a, b = nodes.get(e["from"]), nodes.get(e["to"])
        if not a or not b:
            continue
        linked.update((a["id"], b["id"]))
        w.writerow([ENTITY_TYPES.get(a["type"], ENTITY_TYPES["note"])["maltego"], a["value"], e.get("label", ""),
                    ENTITY_TYPES.get(b["type"], ENTITY_TYPES["note"])["maltego"], b["value"]])
    for n in nodes.values():
        if n["id"] not in linked:
            w.writerow([ENTITY_TYPES.get(n["type"], ENTITY_TYPES["note"])["maltego"], n["value"], "", "", ""])
    return out.getvalue()


def _mtg_prop(name: str, display: str, value: str) -> str:
    return (f'<mtg:Property displayName={quoteattr(display)} hidden="false" name={quoteattr(name)} '
            f'nullable="true" readonly="false" type="string"><mtg:Value>{escape(value)}</mtg:Value></mtg:Property>')


def export_mtgx(graph: dict) -> bytes:
    """Maltego graph file (.mtgx = zip with Graphs/Graph1.graphml in Maltego's GraphML dialect)."""
    nodes = graph.get("nodes", [])
    x = io.StringIO()
    x.write('<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n')
    x.write('<graphml xmlns="http://graphml.graphdrawing.org/xmlns" '
            'xmlns:mtg="http://maltego.paterva.com/xml/mtgx">\n')
    x.write('  <key attr.name="MaltegoEntity" for="node" id="d0"/>\n')
    x.write('  <key attr.name="EntityRenderer" for="node" id="d1"/>\n')
    x.write('  <key attr.name="MaltegoLink" for="edge" id="d2"/>\n')
    x.write('  <key attr.name="LinkRenderer" for="edge" id="d3"/>\n')
    x.write('  <graph edgedefault="directed" id="G">\n')
    idmap = {}
    for i, n in enumerate(nodes):
        meta = ENTITY_TYPES.get(n.get("type"), ENTITY_TYPES["note"])
        nid = f"n{i}"
        idmap[n["id"]] = nid
        props = [_mtg_prop(meta["mprop"], "Value", n.get("value", ""))]
        if meta["maltego"] == "maltego.URL":
            props.append(_mtg_prop("short-title", "Short title", n.get("value", "")[:60]))
            props.append(_mtg_prop("title", "Title", n.get("value", "")))
        if meta["maltego"] == "maltego.Phrase" and n.get("type") != "note":
            props.append(_mtg_prop("ppd.kind", "Тип", meta["label"]))
        for j, (k, v) in enumerate((n.get("props") or {}).items()):
            props.append(_mtg_prop(f"ppd.p{j}", str(k), str(v)))
        if n.get("notes"):
            props.append(_mtg_prop("notes#", "Notes", n["notes"]))
        x.write(f'    <node id="{nid}">\n      <data key="d0"><mtg:MaltegoEntity id="{uuid.uuid4()}" '
                f'type="{meta["maltego"]}"><mtg:Properties>{"".join(props)}</mtg:Properties>'
                f'</mtg:MaltegoEntity></data>\n')
        px, py = n.get("x") or 0, n.get("y") or 0
        x.write(f'      <data key="d1"><mtg:EntityRenderer><mtg:Position x="{float(px):.1f}" '
                f'y="{float(py):.1f}"/></mtg:EntityRenderer></data>\n    </node>\n')
    for i, e in enumerate(graph.get("edges", [])):
        if e["from"] not in idmap or e["to"] not in idmap:
            continue
        label = e.get("label", "")
        x.write(f'    <edge id="e{i}" source="{idmap[e["from"]]}" target="{idmap[e["to"]]}">\n'
                f'      <data key="d2"><mtg:MaltegoLink id="{uuid.uuid4()}" type="maltego.link.manual-link">'
                f'<mtg:Properties>{_mtg_prop("maltego.link.manual.type", "Label", label)}'
                f'{_mtg_prop("maltego.link.show-label", "Show Label", "0" if label else "1")}'
                f'</mtg:Properties></mtg:MaltegoLink></data>\n    </edge>\n')
    x.write("  </graph>\n</graphml>\n")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("Graphs/Graph1.graphml", x.getvalue())
        z.writestr("Graphs/Graph1.properties", "")
        z.writestr("version.properties", "maltego.client.version=4.3.0\nmaltego.graph.version=1.2\n")
    return buf.getvalue()


def export(fmt: str, graph: dict) -> dict:
    """Returns {"filename", "mime", "content"} for text or {"filename", "mime", "b64"} for binary."""
    base = (graph.get("title") or "graph").strip() or "graph"
    base = "".join(c if c.isalnum() or c in " ._-" else "_" for c in base)[:80]
    if fmt == "html":
        return {"filename": f"{base}.html", "mime": "text/html", "content": export_html(graph)}
    if fmt == "graphml":
        return {"filename": f"{base}.graphml", "mime": "application/xml", "content": export_graphml(graph)}
    if fmt == "maltego_csv":
        return {"filename": f"{base}_maltego.csv", "mime": "text/csv", "content": export_maltego_csv(graph)}
    if fmt == "mtgx":
        return {"filename": f"{base}.mtgx", "mime": "application/zip",
                "b64": base64.b64encode(export_mtgx(graph)).decode()}
    if fmt == "project":
        return {"filename": f"{base}.ppdg", "mime": "application/json",
                "content": json.dumps(graph, ensure_ascii=False, indent=1)}
    raise ValueError(f"unknown format: {fmt}")
