/* GHOSTNET core: entity types, type detection, importers and exporters.
   Runs in the browser (window.PPDCore) and in Node (module.exports) for tests. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PPDCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ============================================================ entity types
  const ENTITY_TYPES = {
    person:       { label: "Человек",          color: "#22d3ee", maltego: "maltego.Person",       mprop: "person.fullname" },
    phone:        { label: "Телефон",          color: "#34d399", maltego: "maltego.PhoneNumber",  mprop: "phonenumber" },
    email:        { label: "Email",            color: "#facc15", maltego: "maltego.EmailAddress", mprop: "email" },
    username:     { label: "Никнейм",          color: "#a78bfa", maltego: "maltego.Alias",        mprop: "alias" },
    social:       { label: "Соцсеть",          color: "#fb923c", maltego: "maltego.URL",          mprop: "url" },
    website:      { label: "Сайт / URL",       color: "#2dd4bf", maltego: "maltego.URL",          mprop: "url" },
    domain:       { label: "Домен",            color: "#5eead4", maltego: "maltego.Domain",       mprop: "fqdn" },
    ip:           { label: "IP-адрес",         color: "#94a3b8", maltego: "maltego.IPv4Address",  mprop: "ipv4-address" },
    address:      { label: "Адрес",            color: "#f87171", maltego: "maltego.Location",     mprop: "location.name" },
    location:     { label: "Город / место",    color: "#ef4444", maltego: "maltego.Location",     mprop: "location.name" },
    document:     { label: "Документ",         color: "#f59e0b", maltego: "maltego.Phrase",       mprop: "text" },
    organization: { label: "Организация",      color: "#60a5fa", maltego: "maltego.Organization", mprop: "title" },
    birthdate:    { label: "Дата рождения",    color: "#f472b6", maltego: "maltego.Phrase",       mprop: "text" },
    car:          { label: "Автомобиль",       color: "#cbd5e1", maltego: "maltego.Phrase",       mprop: "text" },
    card:         { label: "Банк. карта",      color: "#4ade80", maltego: "maltego.Phrase",       mprop: "text" },
    record:       { label: "Запись источника", color: "#64748b", maltego: "maltego.Phrase",       mprop: "text" },
    file:         { label: "Отчёт / файл",     color: "#e2e8f0", maltego: "maltego.Document",     mprop: "url" },
    note:         { label: "Заметка",          color: "#9ca3af", maltego: "maltego.Phrase",       mprop: "text" },
  };

  const RELATIONS = new Set([
    "мать", "мама", "отец", "папа", "брат", "сестра", "сын", "дочь", "жена", "муж",
    "супруг", "супруга", "бабушка", "дедушка", "внук", "внучка", "дядя", "тётя", "тетя",
    "племянник", "племянница", "двоюродный брат", "двоюродная сестра", "тесть", "тёща",
    "теща", "свекор", "свекровь", "зять", "невестка", "родственник", "родственница",
    "друг", "подруга", "знакомый", "знакомая", "коллега", "партнер", "партнёр",
    "сожитель", "сожительница", "бывший муж", "бывшая жена", "работодатель",
    "мати", "батько", "син", "донька", "дружина", "чоловік", "дід", "баба", "родич",
    "mother", "father", "brother", "sister", "son", "daughter", "wife", "husband",
    "spouse", "relative", "friend", "colleague", "partner",
  ]);

  const TYPE_PREFIXES = {
    person: ["фио", "имя", "человек", "пиб", "name", "full name", "fullname", "person"],
    phone: ["тел", "телефон", "моб", "мобильный", "номер", "phone", "mobile", "tel", "whatsapp", "viber"],
    email: ["email", "e-mail", "почта", "мейл", "имейл", "mail"],
    username: ["ник", "никнейм", "логин", "username", "login", "nick", "nickname", "alias"],
    social: ["соцсеть", "профиль", "social", "profile"],
    website: ["сайт", "url", "ссылка", "link", "website"],
    domain: ["домен", "domain"],
    ip: ["ip", "ip-адрес", "айпи"],
    address: ["адрес", "адреса", "прописка", "регистрация", "проживает", "address", "адреса проживания"],
    location: ["город", "место", "city", "location", "місто", "страна", "country"],
    document: ["паспорт", "документ", "инн", "снилс", "рнокпп", "ипн", "загранпаспорт", "id",
      "водительское", "права", "вод. удостоверение", "id-карта", "свидетельство",
      "passport", "document", "tax id", "ssn", "polis", "полис"],
    organization: ["организация", "компания", "работа", "место работы", "фирма", "company",
      "organization", "employer", "work", "учеба", "учёба", "университет", "школа"],
    birthdate: ["др", "д.р.", "дата рождения", "день рождения", "родился", "родилась",
      "birthday", "birth date", "dob", "date of birth"],
    car: ["авто", "автомобиль", "машина", "номер авто", "госномер", "car", "vehicle", "plate"],
    card: ["карта", "банковская карта", "card", "iban", "счет", "счёт"],
    note: ["заметка", "примечание", "note", "комментарий"],
  };
  const PREFIX_LOOKUP = {};
  for (const [t, ps] of Object.entries(TYPE_PREFIXES)) for (const p of ps) PREFIX_LOOKUP[p] = t;

  const SOCIAL_SITES = {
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
    "livejournal.com": "LiveJournal", "my.mail.ru": "Мой Мир", "wa.me": "WhatsApp",
    "vb.me": "Viber", "viber.com": "Viber", "love.ru": "Love.ru",
    "mamba.ru": "Mamba", "badoo.com": "Badoo", "tinder.com": "Tinder", "olx.ua": "OLX", "olx.kz": "OLX",
    "about.me": "About.me", "pastebin.com": "Pastebin", "chess.com": "Chess.com",
    "duolingo.com": "Duolingo", "linktr.ee": "Linktree", "keybase.io": "Keybase",
  };

  // Unicode-aware word boundary (JS \b is ASCII-only).
  // Lookbehind needs Safari 16.4+ (iOS 16.4). On older engines we fall back to simpler patterns
  // instead of failing to load at all.
  const HAS_LOOKBEHIND = (() => { try { new RegExp("(?<=a)b"); return true; } catch (e) { return false; } })();
  const lb = (src, flags) => new RegExp(HAS_LOOKBEHIND ? src : src.replace(/\(\?<[=!](?:\[[^\]]*\]|[^)])*\)/g, ""), flags);
  const W = "\\p{L}\\p{N}_";
  const B = HAS_LOOKBEHIND ? `(?:(?<=[${W}])(?![${W}])|(?<![${W}])(?=[${W}]))` : "\\b";
  const rx = (src, flags = "") => new RegExp(src.replace(/\\b/g, B), flags.includes("u") ? flags : flags + "u");

  const ORG_MARKERS = /(^|\s|")(ООО|ОАО|ЗАО|ПАО|АО|ИП|ТОВ|ФОП|ПП|ЧП|ПрАТ|LLC|Inc\.?|Ltd\.?|GmbH|Corp\.?|Университет|университет|Банк|банк|Bank|University|Company|Компания|компания)(\s|$|"|,)/u;
  const ADDRESS_MARKERS = rx(
    "(\\bул\\.|\\bул\\s|\\bулица\\b|\\bвул\\.|\\bвулиця\\b|\\bпросп|\\bпр-т\\b|\\bпер\\.|\\bпереулок\\b|\\bпров\\.|" +
    "\\bбульв|\\bб-р\\b|\\bшоссе\\b|\\bнаб\\.|\\bплощадь\\b|\\bпл\\.|\\bд\\.\\s*\\d|\\bдом\\s*\\d|\\bкв\\.|\\bкв\\s*\\d|" +
    "\\bг\\.\\s*[А-ЯЁA-Z]|\\bм\\.\\s*[А-ЯІЇЄA-Z]|\\bобл\\.|\\bобласть\\b|\\bр-н\\b|\\bрайон\\b|\\bсело\\b|\\bс\\.\\s*[А-ЯІЇЄ]|" +
    "\\bstreet\\b|\\bst\\.|\\bavenue\\b|\\bave\\.|\\broad\\b|\\bapt\\.?\\b)", "i");

  const EMAIL_RE = /^[\p{L}\p{N}_.+%-]+@[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*\.[A-Za-zА-Яа-я]{2,}$/u;
  const URL_RE = /^(https?:\/\/|www\.)\S+$/i;
  const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,24}$/i;
  const DATE_RE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$|^(\d{4})-(\d{1,2})-(\d{1,2})$/;
  const PLATE_RE = /^[A-ZА-ЯІ]{2}\s?\d{4}\s?[A-ZА-ЯІ]{2}$|^[A-ZА-Я]\s?\d{3}\s?[A-ZА-Я]{2}\s?\d{2,3}$/iu;
  const USERNAME_RE = /^@?[A-Za-z0-9_][A-Za-z0-9_.\-]{2,40}$/;
  const NAME_WORD_RE = /^[A-ZА-ЯЁІЇЄҐ][a-zа-яёіїєґ'’\-]+\.?$|^[A-ZА-ЯЁІЇЄҐ]\.$/u;

  const SCAN_PATTERNS = [
    ["email", /[\p{L}\p{N}_.+%-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[A-Za-z]{2,}/gu],
    ["url", /(?:https?:\/\/|www\.)[^\s<>"'()\[\]]+/giu],
    ["ip", lb(String.raw`(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])`, "gu")],
    ["card", lb(String.raw`(?<!\d)(?:\d{4}[ -]?){3}\d{4}(?!\d)`, "gu")],
    ["phone", lb(String.raw`(?<![\p{L}\p{N}_+])(?:\+\d{1,3}[\s-]?)?(?:\(?\d{2,4}\)?[\s-]?)\d{2,4}[\s-]?\d{2}[\s-]?\d{2}(?!\d)`, "gu")],
  ];
  const ID_CONTEXT_RE = rx("(инн|іпн|ипн|рнокпп|снилс|паспорт|telegram id|tg id|\\bid\\b|\\bид\\b|telegram)[^\\p{L}\\p{N}_]*$");

  // ============================================================ helpers (Python-compatible)
  function clean(value) {
    let s = String(value ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
    return s.replace(/^[,;]+|[,;]+$/g, "");
  }
  const words = (s) => String(s).split(/\s+/u).filter(Boolean);
  const pad2 = (n) => String(n).padStart(2, "0");
  const digitsOf = (s) => String(s).replace(/\D/g, "");
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const basename = (p) => String(p).split(/[\\/]/).pop();
  const stem = (p) => { const b = basename(p); const i = b.lastIndexOf("."); return i > 0 ? b.slice(0, i) : b; };
  function splitlines(text) {
    const parts = String(text).split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/);
    if (parts.length && parts[parts.length - 1] === "") parts.pop();
    return parts;
  }
  const pyStr = (v) => (typeof v === "boolean" ? (v ? "True" : "False") : String(v));

  function normalizePhone(raw) {
    const s = String(raw).trim();
    const plus = s.startsWith("+");
    const d = digitsOf(s);
    if (d.length < 7 || d.length > 15) return null;
    if (/[^\d\s()+\-.]/.test(s)) return null;
    if (plus) return "+" + d;
    if (d.length === 10 && d.startsWith("0")) return "+38" + d;
    if (d.length === 11 && d.startsWith("80")) return "+3" + d;
    if (d.length === 11 && d.startsWith("8")) return "+7" + d.slice(1);
    if (d.length === 12 && d.startsWith("380")) return "+" + d;
    if (d.length === 11 && d.startsWith("7")) return "+" + d;
    if (d.length >= 10) return "+" + d;
    return d;
  }

  function luhnOk(digits) {
    let total = 0;
    const rev = digits.split("").reverse();
    rev.forEach((ch, i) => {
      let d = +ch;
      if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
      total += d;
    });
    return total % 10 === 0;
  }

  function hostOf(url) {
    let s = String(url);
    if (!s.includes("://")) s = "https://" + s;
    const after = s.slice(s.indexOf("://") + 3);
    let netloc = after.split(/[/?#]/)[0];
    netloc = netloc.slice(netloc.lastIndexOf("@") + 1);
    if (netloc.startsWith("[")) return netloc.slice(1, netloc.indexOf("]")).toLowerCase();
    return netloc.split(":")[0].toLowerCase();
  }

  function socialSite(url) {
    let host = hostOf(url);
    if (host.startsWith("www.")) host = host.slice(4);
    if (has(SOCIAL_SITES, host)) return SOCIAL_SITES[host];
    const parts = host.split(".");
    for (let i = 1; i < parts.length - 1; i++) {
      const cand = parts.slice(i).join(".");
      if (has(SOCIAL_SITES, cand)) return SOCIAL_SITES[cand];
    }
    return null;
  }

  function looksLikeName(v) {
    const ws = words(v);
    if (ws.length < 2 || ws.length > 4) return false;
    return ws.every((w) => NAME_WORD_RE.test(w));
  }

  function splitPrefix(value) {
    const m = /^\s*([^:=\-–—]{1,40}?)\s*(?::|=|\s[-–—]\s)\s*(.+)$/u.exec(value);
    if (!m) return [null, value];
    const prefix = m[1].trim().toLowerCase().replace(/\.+$/, "");
    const rest = m[2].trim();
    if (value.includes("://") && /^(http|www)/.test(value.toLowerCase())) return [null, value];
    if (RELATIONS.has(prefix) || has(PREFIX_LOOKUP, prefix)) return [prefix, rest];
    return [null, value];
  }

  function detectPlain(value) {
    const v = clean(value);
    if (!v) return ["note", v];
    if (EMAIL_RE.test(v)) return ["email", v.toLowerCase()];
    if (URL_RE.test(v)) {
      const url = v.toLowerCase().startsWith("http") ? v : "https://" + v;
      return [socialSite(url) ? "social" : "website", url];
    }
    if (IPV4_RE.test(v)) return ["ip", v];
    const dg = v.replace(/[\s-]/gu, "");
    if (/^\d{16}$/.test(dg) && luhnOk(dg)) return ["card", dg.match(/.{4}/g).join(" ")];
    const m = DATE_RE.exec(v);
    if (m) {
      let d, mo, y;
      if (m[1]) { d = +m[1]; mo = +m[2]; y = m[3]; } else { y = m[4]; mo = +m[5]; d = +m[6]; }
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return ["birthdate", `${pad2(d)}.${pad2(mo)}.${y}`];
    }
    if (/^[\d\s()+\-.]+$/u.test(v)) {
      const p = normalizePhone(v);
      if (p && (v.startsWith("+") || digitsOf(v).length >= 9)) return ["phone", p];
    }
    if (PLATE_RE.test(v)) return ["car", v.toUpperCase().replace(/ /g, "")];
    if (ORG_MARKERS.test(v)) return ["organization", v];
    if (ADDRESS_MARKERS.test(v) || (/\d/.test(v) && (v.match(/,/g) || []).length >= 2)) return ["address", v];
    if (DOMAIN_RE.test(v) && !/\.(jpg|png|pdf|txt)$/.test(v.toLowerCase())) return ["domain", v.toLowerCase()];
    if (looksLikeName(v)) return ["person", v];
    if (v.startsWith("@") && USERNAME_RE.test(v)) return ["username", v.slice(1)];
    if (USERNAME_RE.test(v) && !v.includes(" ") && !/^\d+$/.test(v)) return ["username", v];
    return ["note", v];
  }

  function coerce(type, value) {
    const v = clean(value);
    if (type === "phone") return ["phone", normalizePhone(v) || v];
    if (type === "email") return ["email", v.toLowerCase()];
    if (type === "website" || type === "social") {
      const [t, nv] = detectPlain(v);
      if (t === "website" || t === "social") return [t, nv];
      if (type === "social" && USERNAME_RE.test(v)) return ["username", v.replace(/^@+/, "")];
      return [type, v];
    }
    if (type === "username") return ["username", v.replace(/^@+/, "")];
    if (type === "birthdate") { const [t, nv] = detectPlain(v); return ["birthdate", t === "birthdate" ? nv : v]; }
    if (type === "card") {
      const dg = v.replace(/[\s-]/gu, "");
      if (/^\d{16}$/.test(dg)) return ["card", dg.match(/.{4}/g).join(" ")];
      return ["card", v];
    }
    if (type === "car") return ["car", v.toUpperCase()];
    if (type === "domain") return ["domain", v.toLowerCase()];
    return [type, v];
  }

  function makeId(type, value) {
    let v = clean(value).toLowerCase();
    if (type === "phone") v = v.replace(/[^\d+]/g, "");
    else if (type === "website" || type === "social") v = v.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
    else if (type === "person") v = v.replace(/ё/g, "е");
    return `${type}:${v}`;
  }

  /** Detect an entity in a manual-entry line ("брат: Иванов Иван", "+380…", "паспорт: …"). */
  function detect(value) {
    const [prefix, rest] = splitPrefix(clean(value));
    let relation = null, kind = null, t, v;
    if (prefix && RELATIONS.has(prefix)) {
      relation = prefix;
      [t, v] = detectPlain(rest);
      if (t === "note" || t === "username" || t === "organization") { t = "person"; v = clean(rest); }
    } else if (prefix) {
      [t, v] = coerce(PREFIX_LOOKUP[prefix], rest);
      if (t === "document") kind = prefix;
    } else {
      [t, v] = detectPlain(value);
    }
    return { type: t, value: v, id: makeId(t, v), relation, kind };
  }

  const detectLines = (text) => splitlines(String(text)).filter((l) => l.trim()).map(detect);

  /** Find phones, emails, links, IPs, cards (and INN / IDs by context) in free text. */
  function scanText(text) {
    const found = [], seen = new Set(), taken = [];
    const overlaps = (a, b) => taken.some(([x, y]) => a < y && x < b);
    const push = (t, v, extra) => {
      const id = makeId(t, v);
      if (!seen.has(id)) { seen.add(id); found.push(Object.assign({ type: t, value: v, id }, extra || {})); }
    };
    for (const [kind, re] of SCAN_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const start = m.index, end = m.index + m[0].length;
        if (m[0].length === 0) { re.lastIndex++; continue; }
        if (overlaps(start, end)) continue;
        const raw = m[0].replace(/[.,;:]+$/, "");
        let t, v;
        if (kind === "url") {
          if (raw.toLowerCase().includes("sherlock-report")) continue;
          [t, v] = detectPlain(raw);
        } else if (kind === "card") {
          if (!luhnOk(digitsOf(raw))) continue;
          [t, v] = coerce("card", raw);
        } else if (kind === "phone") {
          const d = digitsOf(raw);
          if (d.length < 9 || (!raw.startsWith("+") && new Set(d).size < 3)) continue;
          t = "phone"; v = normalizePhone(raw) || raw;
          const ctx = text.slice(Math.max(0, start - 40), start).toLowerCase();
          const kw = ID_CONTEXT_RE.exec(ctx);
          if (kw && !raw.startsWith("+")) {
            const word = kw[1];
            const kindLabel = ["telegram", "telegram id", "tg id"].includes(word) ? "Telegram ID" : word.toUpperCase();
            taken.push([start, end]);
            push("document", d, { kind: kindLabel });
            continue;
          }
        } else {
          [t, v] = coerce(kind, raw);
        }
        taken.push([start, end]);
        push(t, v);
      }
    }
    return found;
  }

  // ============================================================ graph builder
  function phoneWarning(value) {
    const d = digitsOf(value);
    if (d.startsWith("380") && d.length !== 12) return `номер неполный или с ошибкой (${d.length} цифр вместо 12) — возможно, опечатка в базе`;
    if (d.startsWith("7") && d.length === 11) return "";
    if (d.length < 10) return "короткий номер — возможно, без кода страны";
    return "";
  }

  class GraphBuilder {
    constructor(source) { this.nodes = new Map(); this.edges = new Map(); this.source = source; this.root = null; }

    add(type, value, props, opts = {}) {
      value = value == null ? "" : clean(value);
      if (!value) return null;
      const normalize = opts.normalize !== false;
      if (normalize) {
        [type, value] = coerce(type, value);
        if (type === "phone" && !/^\+?\d+$/.test(value)) {
          const f = scanText(value).filter((e) => e.type === "phone");
          if (!f.length) return null;
          value = f[0].value;
        }
      }
      const id = opts.nodeId || makeId(type, value);
      let node = this.nodes.get(id);
      if (!node) {
        node = { id, type, value, props: {}, notes: "" };
        this.nodes.set(id, node);
        if (type === "phone") { const w = phoneWarning(value); if (w) node.props["Внимание"] = w; }
      }
      for (const [k, v] of Object.entries(props || {})) this.setProp(id, k, v);
      return id;
    }

    setProp(id, key, value) {
      if (value == null || value === "" || !this.nodes.has(id)) return;
      value = clean(pyStr(value));
      const props = this.nodes.get(id).props;
      const old = props[key];
      if (!old) props[key] = value;
      else if (!old.split(";").map((p) => p.trim()).includes(value)) props[key] = `${old}; ${value}`;
    }

    link(a, b, label = "") {
      if (!a || !b || a === b) return;
      const k1 = a + "\u0001" + b, k2 = b + "\u0001" + a;
      const key = this.edges.has(k2) ? k2 : k1;
      const edge = this.edges.get(key);
      label = clean(label || "");
      if (!edge) {
        const [from, to] = key.split("\u0001");
        this.edges.set(key, { from, to, label });
      } else if (label && !edge.label.split(", ").includes(label)) {
        edge.label = edge.label ? `${edge.label}, ${label}` : label;
      }
    }

    fragment(summary) {
      return {
        nodes: [...this.nodes.values()], edges: [...this.edges.values()], root: this.root,
        summary: summary || `Узлов: ${this.nodes.size}, связей: ${this.edges.size}`,
      };
    }
  }

  // ============================================================ field-name mapping
  const normKey = (key) => String(key).trim().toLowerCase().replace(/_/g, " ").replace(/-/g, " ").replace(/\s+/gu, " ");

  const NAME_KEYS = new Set(["фио", "name", "full name", "fullname", "fio", "пиб", "піб", "имя получателя", "person", "полное имя", "ф.и.о.", "ф.и.о"]);
  const FIRST_KEYS = new Set(["first name", "firstname", "имя", "імя", "ім'я", "given name"]);
  const LAST_KEYS = new Set(["last name", "lastname", "фамилия", "прізвище", "surname", "family name"]);
  const MIDDLE_KEYS = new Set(["middle name", "отчество", "по батькові", "patronymic"]);
  const RELATION_FIELD_KEYS = new Set(["relation", "relationship", "role", "кем приходится", "родство", "связь", "тип связи"]);
  const GROUP_RELATION_KEYS = {
    relatives: "родственник", relative: "родственник", family: "родственник",
    "родственники": "родственник", "родня": "родственник", "родичі": "родич", "семья": "родственник",
    friends: "друг", "друзья": "друг", contacts: "контакт", "контакты": "контакт",
    colleagues: "коллега", "коллеги": "коллега", children: "ребёнок", "дети": "ребёнок",
    parents: "родитель", "родители": "родитель", spouse: "супруг(а)", "супруг": "супруг",
    "супруга": "супруга", persons: "", people: "", "люди": "", "личности": "",
  };
  const KEY_RULES = [
    ["^(telegram|телеграм|tg)( username| ник| логин)?$", "username"],
    ["(телефон|phone|tel\\b|mobile|моб|номер тел|whatsapp|viber)", "phone"],
    ["(e ?mail|почта|мейл|имейл)", "email"],
    ["(^ip\\b|ip адрес|ip address|айпи)", "ip"],
    ["(инн|рнокпп|ипн|снилс|паспорт|passport|документ|document|tax id|\\bssn\\b|водител|удостоверени|свидетельств|полис|id card|id карт)", "document"],
    ["(день рождения|дата рождения|birth|\\bdob\\b|\\bдр\\b|д\\.р\\.)", "birthdate"],
    ["(адрес|address|прописк|регистрация по|проживан)", "address"],
    ["(^город|^city$|место рождения|birthplace|^страна$|^country$|^region$|^регион$|^location$|^местоположение$|^місто$)", "location"],
    ["(логин|login|username|user name|^ник|nickname|alias|никнейм)", "username"],
    ["(соцсет|social|profile|профиль|^vk$|^вк$|facebook|instagram|twitter|tiktok|одноклассники|^ok$|linkedin|домен vk)", "social"],
    ["(^ссылка$|^url$|^link$|^links$|^ссылки$|website|^сайт$|^сайты$|homepage)", "website"],
    ["(^domain$|^домен$)", "domain"],
    ["(компан|company|employer|работа|work|организац|organization|место работы|учеба|учёба|education|university|университет|школа|school)", "organization"],
    ["(автомобил|^авто$|^car$|vehicle|госномер|гос номер|plate)", "car"],
    ["(карта|card|iban|счет|счёт)", "card"],
  ].map(([src, t]) => [rx(src), t]);
  const DETAIL_KEYS = new Set(["дата регистрации", "дата обновления", "дата", "сайт", "сайты регистрации",
    "telegram id", "статус", "ссылка на отчёт", "дата заказа", "дата изменения", "аватар", "avatar", "photo", "фото"]);

  function keyType(key) {
    const k = normKey(key);
    if (!k || DETAIL_KEYS.has(k) || (k.startsWith("дата ") && !k.includes("рожден"))) return null;
    if (NAME_KEYS.has(k)) return "person";
    for (const [re, t] of KEY_RULES) if (re.test(k)) return t;
    return null;
  }

  function socialLabel(key) {
    const map = { vk: "VK", "вк": "VK", "домен vk": "VK", telegram: "Telegram", tg: "Telegram",
      instagram: "Instagram", facebook: "Facebook", twitter: "Twitter", tiktok: "TikTok", ok: "Одноклассники" };
    return map[normKey(key)] || "";
  }

  /** Node for a scalar field. Returns [id|null, edgeLabel]; null → caller stores it as a property. */
  function valueNode(b, key, value, strictUnknown = true) {
    const s = clean(pyStr(value));
    if (!s) return [null, ""];
    const kt = key != null ? keyType(key) : null;
    if (kt === "document") return [b.add("document", s, { "Вид": String(key) }), String(key)];
    if (kt === "social") {
      const site = socialLabel(key);
      let [t, v] = detectPlain(s);
      if (t !== "social" && t !== "website") {
        if (site === "VK" && /^[\p{L}\p{N}_.]+$/u.test(s)) return [b.add("social", `https://vk.com/${s}`), "VK"];
        if (USERNAME_RE.test(s)) return [b.add("username", s, site ? { "Площадка": site } : null), site];
        if (s.includes(".") && !s.includes(" ")) { v = "https://" + s; t = socialSite(v) ? "social" : "website"; }
        else return [null, ""];
      }
      return [b.add(t, v), site || socialSite(v) || ""];
    }
    if (kt === "username" && ["telegram", "телеграм", "tg", "telegram username"].includes(normKey(key)))
      return [b.add("username", s, { "Площадка": "Telegram" }), "Telegram"];
    if (kt === "person") return words(s).length >= 2 ? [b.add("person", s), ""] : [null, ""];
    if (kt === "website") {
      const [t, v] = detectPlain(s);
      return ["website", "social", "domain"].includes(t) ? [b.add(t, v), ""] : [null, ""];
    }
    if (kt) {
      const [t, v] = coerce(kt, s);
      if (kt === "phone" && !/\d{5,}/.test(digitsOf(s))) return [null, ""];
      if (kt === "birthdate" && t === "birthdate" && !/^\d\d\.\d\d\.\d{4}$/.test(v)) return [null, ""];
      return [b.add(t, v), ""];
    }
    const [t, v] = detectPlain(s);
    if (["email", "website", "social", "ip", "card"].includes(t) || (t === "phone" && s.trim().startsWith("+"))) return [b.add(t, v), ""];
    if (!strictUnknown && t !== "note") return [b.add(t, v), ""];
    return [null, ""];
  }

  // ============================================================ JSON walker
  function dictName(d) {
    const keys = {};
    for (const k of Object.keys(d)) keys[normKey(k)] = k;
    for (const [nk, k] of Object.entries(keys)) if (NAME_KEYS.has(nk) && typeof d[k] === "string" && d[k].trim()) return d[k];
    const parts = [];
    for (const group of [LAST_KEYS, FIRST_KEYS, MIDDLE_KEYS]) {
      for (const [nk, k] of Object.entries(keys)) {
        if (group.has(nk) && typeof d[k] === "string" && d[k].trim()) { parts.push(d[k].trim()); break; }
      }
    }
    if (parts.length && (parts.length >= 2 || Object.keys(d).some((k) => FIRST_KEYS.has(normKey(k))))) return parts.join(" ");
    return null;
  }
  const isNameKey = (k) => { const nk = normKey(k); return NAME_KEYS.has(nk) || FIRST_KEYS.has(nk) || LAST_KEYS.has(nk) || MIDDLE_KEYS.has(nk); };

  function walk(b, obj, parent, key, getRoot, depth = 0) {
    if (depth > 30 || obj == null) return;
    if (Array.isArray(obj)) { for (const item of obj) walk(b, item, parent, key, getRoot, depth + 1); return; }
    const nk = key != null ? normKey(key) : "";
    if (isObj(obj)) {
      const name = dictName(obj);
      const kt = key != null ? keyType(key) : null;
      if (name) {
        const id = b.add(kt === "organization" ? "organization" : "person", name);
        let rel = "";
        for (const [k, v] of Object.entries(obj)) if (RELATION_FIELD_KEYS.has(normKey(k)) && typeof v === "string") rel = v;
        if (!rel && has(GROUP_RELATION_KEYS, nk)) rel = GROUP_RELATION_KEYS[nk];
        else if (!rel && RELATIONS.has(nk)) rel = nk;
        if (parent) b.link(parent, id, rel);
        else if (b.root == null) b.root = id;
        for (const [k, v] of Object.entries(obj)) {
          if (isNameKey(k) || RELATION_FIELD_KEYS.has(normKey(k))) continue;
          walk(b, v, id, k, getRoot, depth + 1);
        }
        return;
      }
      if ((kt === "address" || kt === "document") && Object.values(obj).every((v) => !(v !== null && typeof v === "object"))) {
        const pid = parent || getRoot();
        if (kt === "address") {
          const val = Object.values(obj).filter((v) => v != null && v !== "").map(pyStr).join(", ");
          b.link(pid, b.add("address", val), "");
        } else {
          const numKeys = Object.keys(obj).filter((k) => /(number|номер|серия|series|value|значение)/.test(normKey(k)));
          const val = numKeys.map((k) => pyStr(obj[k])).join(" ") || Object.values(obj).filter((v) => v).map(pyStr).join(" ");
          const did = b.add("document", val, { "Вид": String(key) });
          for (const [k, v] of Object.entries(obj)) if (!numKeys.includes(k)) b.setProp(did, String(k), v);
          b.link(pid, did, String(key));
        }
        return;
      }
      for (const [k, v] of Object.entries(obj)) walk(b, v, parent, k, getRoot, depth + 1);
      return;
    }
    if (typeof obj === "boolean") {
      if (parent && key != null) b.setProp(parent, String(key), obj ? "да" : "нет");
      return;
    }
    const s = clean(pyStr(obj));
    if (!s) return;
    const pid = parent || getRoot();
    if (key != null && RELATIONS.has(normKey(key))) { b.link(pid, b.add("person", s), normKey(key)); return; }
    const [id, label] = valueNode(b, key, s);
    if (id) b.link(pid, id, label);
    else if (key != null) b.setProp(pid, String(key), s);
    else { const [t, v] = detectPlain(s); b.link(pid, b.add(t, v), ""); }
  }

  function fileRoot(b, filename, attachTo) {
    return () => {
      if (b.root == null) b.root = attachTo || b.add("file", basename(filename), null, { normalize: false });
      return b.root;
    };
  }

  function importJson(data, filename, attachTo) {
    if (isObj(data) && data.format === "ppdgraph")
      return { nodes: data.nodes || [], edges: data.edges || [], root: null, summary: "Проект GHOSTNET", project: true, title: data.title };
    const b = new GraphBuilder(filename);
    walk(b, data, attachTo || null, null, fileRoot(b, filename, attachTo));
    return b.fragment();
  }

  // ============================================================ Sherlock report (TXT export)
  const SECTION_RE = /^===\s*(.+?)\s*===\s*$/u;
  const KV_RE = /^\s*([^:]{1,60}?)\s*:\s*(.*)$/u;
  const IDENTITY_RE = /^(?<name>.+?)\s+(?<dob>\d{2}\.\d{2}\.\d{4})(?:,\s*(?<age>\d+)\s*\S*)?\s*$/u;
  const REPORT_IDENTIFIER_KEYS = new Set(["фио", "имя получателя", "телефон", "телефон получателя", "email", "адрес",
    "адрес доставки", "день рождения", "инн", "логин", "telegram", "ip-адрес", "ссылка", "домен vk", "город",
    "города покупок", "паспорт", "снилс"]);
  const REPORT_PHONE_PROPS = new Set(["страна", "оператор связи", "возможные имена", "имя", "telegram id", "имя пользователя"]);

  const looksLikeSherlockReport = (text) => /^===\s*Об отч[её]те\s*===/mu.test(text) || text.includes("=== Записи по источникам ===");
  const splitList = (value) => value.split(/,\s*(?=[+\p{L}\p{N}_])/u).map((p) => p.trim()).filter(Boolean);
  const shortTitle = (title) => title.replace(/^(Клиенты|Пользователи|Заказы|Заказы из|Информация об)\s+/u, "");

  function nameMatches(candidate, main) {
    const norm = (w) => w.toLowerCase().replace(/ё/g, "е").replace(/\.+$/, "");
    const cw = words(candidate).map(norm), mw = words(main).map(norm);
    if (cw.length < 2) return false;
    const full = cw.filter((w) => w.length > 1), initials = cw.filter((w) => w.length === 1);
    if (!full.length || !full.every((w) => mw.includes(w))) return false;
    const rest = mw.filter((w) => !full.includes(w));
    return initials.every((i) => rest.some((r) => r.startsWith(i)));
  }

  function blocks(lines) {
    const out = [];
    let cur = {};
    for (const ln of lines) {
      if (!ln.trim()) { if (Object.keys(cur).length) { out.push(cur); cur = {}; } continue; }
      const m = KV_RE.exec(ln);
      if (m && !ln.startsWith(" ")) {
        const k = m[1].trim();
        cur[k] = has(cur, k) ? `${cur[k]}; ${m[2].trim()}` : m[2].trim();
      }
    }
    if (Object.keys(cur).length) out.push(cur);
    return out;
  }

  function importSherlockReport(text, filename, attachTo) {
    const b = new GraphBuilder(filename);
    const sections = [];
    let curTitle = "_head", curLines = [];
    for (const line of splitlines(text)) {
      const m = SECTION_RE.exec(line.trim());
      if (m) { sections.push([curTitle, curLines]); curTitle = m[1]; curLines = []; }
      else curLines.push(line.replace(/\s+$/u, ""));
    }
    sections.push([curTitle, curLines]);

    const about = {};
    for (const [title, lines] of sections) {
      if (!title.toLowerCase().startsWith("об отч")) continue;
      for (const ln of lines) { const m = KV_RE.exec(ln); if (m && !ln.startsWith(" ") && m[2]) about[m[1]] = m[2]; }
    }
    const query = about["Запрос"] || "";
    const aboutProps = {};
    for (const [k, v] of Object.entries(about)) if (k !== "Ссылка на отчёт") aboutProps[k] = v;
    const reportId = b.add("file", query ? `Отчёт Sherlock: ${query}` : basename(filename), aboutProps, { normalize: false });
    b.root = reportId;
    if (attachTo) b.link(attachTo, reportId, "отчёт");
    if (query) {
      const [qid] = valueNode(b, null, query, false);
      if (qid) { b.setProp(qid, "Запрос отчёта", "да"); b.link(reportId, qid, "запрос"); }
    }

    let mainPerson = null, mainName = "";
    const persons = [];
    const personFor = (name) => {
      if (mainPerson && nameMatches(name, mainName)) return mainPerson;
      if (words(name).length < 2) return null;
      return b.add("person", name);
    };

    for (const [title, lines] of sections) {
      if (!title.toLowerCase().startsWith("личност")) continue;
      let last = null;
      for (const ln of lines) {
        if (!ln.trim()) continue;
        if (ln.startsWith(" ") && last) {
          const n = b.nodes.get(last);
          n.notes = (n.notes + "\n" + ln.trim()).trim();
          continue;
        }
        const parts = ln.split("|").map((p) => p.trim());
        const m = IDENTITY_RE.exec(parts[0]);
        const name = m ? m.groups.name : parts[0];
        if (!name || name.endsWith(".")) continue;
        const pid = b.add("person", name);
        if (m) {
          b.setProp(pid, "Дата рождения", m.groups.dob);
          if (m.groups.age) b.setProp(pid, "Возраст", m.groups.age);
          b.link(pid, b.add("birthdate", m.groups.dob), "дата рождения");
        }
        for (const p of parts.slice(1)) {
          const kv = KV_RE.exec(p);
          if (kv) b.setProp(pid, kv[1], kv[2]); else b.setProp(pid, "Описание", p);
        }
        b.link(reportId, pid, "личность");
        persons.push(pid);
        last = pid;
      }
    }
    if (persons.length) { mainPerson = persons[0]; mainName = b.nodes.get(mainPerson).value; }
    const anchorMain = mainPerson || reportId;

    for (const [title, lines] of sections) {
      const tl = title.toLowerCase();
      if (tl.startsWith("общая сводка")) {
        for (const ln of lines) {
          const m = KV_RE.exec(ln);
          if (!m) continue;
          for (const v of splitList(m[2])) { const [id, label] = valueNode(b, m[1], v); b.link(anchorMain, id, label || "сводка"); }
        }
      } else if (tl.startsWith("адрес")) {
        let last = null;
        for (const ln of lines) {
          if (!ln.trim()) continue;
          if (ln.startsWith(" ") && last) { const m = KV_RE.exec(ln); if (m) b.setProp(last, m[1].trim(), m[2]); continue; }
          if (!ln.includes("|")) continue;
          const parts = ln.split("|").map((p) => p.trim());
          const aid = b.add("address", parts[0]);
          for (const p of parts.slice(1)) { const kv = KV_RE.exec(p); if (kv) b.setProp(aid, kv[1], kv[2]); }
          b.link(anchorMain, aid, "адрес");
          last = aid;
        }
      } else if (tl.startsWith("социальные профили")) {
        for (const blk of blocks(lines)) {
          const platform = blk["Платформа"] || "", link = blk["Ссылка"] || "", pname = blk["Имя или ID профиля"] || "";
          let sid;
          if (link) {
            const [t, v] = detectPlain(link);
            sid = b.add(["social", "website", "domain"].includes(t) ? "social" : t, v, { "Платформа": platform, "Имя / ID": pname });
          } else sid = b.add("username", pname, { "Платформа": platform });
          b.link(anchorMain, sid, platform);
        }
      }
    }

    let inRecords = false, recNo = 0;
    for (const [title, lines] of sections) {
      if (title.toLowerCase().startsWith("записи по источникам")) { inRecords = true; continue; }
      if (!inRecords) continue;
      for (const blk of blocks(lines)) {
        if (!Object.keys(blk).length) continue;
        recNo++;
        const src = has(blk, "Источник записи") ? blk["Источник записи"] : title;
        const ids = [], names = [], details = {};
        for (const [k, v] of Object.entries(blk)) {
          const nk = k.toLowerCase();
          if (nk === "источник записи") continue;
          if (nk === "фио" || nk === "имя получателя") { names.push(v); continue; }
          if (REPORT_IDENTIFIER_KEYS.has(nk)) {
            let vals;
            if (nk === "города покупок") vals = splitList(v);
            else if (nk.includes("телефон") || nk === "email") vals = v.split(/[,;]\s*/u).filter((x) => x.trim());
            else vals = [v];
            for (const one of vals) {
              const [id] = valueNode(b, k, one);
              if (id) ids.push([id, k]); else details[k] = v;
            }
          } else details[k] = v;
        }
        let person = null;
        for (const n of names) {
          const pid = personFor(n);
          if (pid) {
            person = person || pid;
            if (pid === mainPerson && n !== mainName) b.setProp(pid, "Варианты имени", n);
          } else details["Имя в источнике"] = n;
        }
        const phones = ids.map(([i]) => i).filter((i) => b.nodes.get(i).type === "phone");
        let anchor = person || (phones.length ? phones[0] : ids.length ? ids[0][0] : null);
        const short = shortTitle(title);
        const rid = b.add("record", `${title} #${recNo}`, null, { normalize: false, nodeId: `record:${recNo}:${title.toLowerCase()}` });
        b.nodes.get(rid).value = title;
        b.setProp(rid, "Источник записи", src);
        for (const [k, v] of Object.entries(details)) b.setProp(rid, k, v);
        if (phones.length) for (const [k, v] of Object.entries(details)) if (REPORT_PHONE_PROPS.has(k.toLowerCase())) b.setProp(phones[0], k, v);
        const mentioned = [];
        for (const [k, v] of Object.entries(details)) {
          for (const ent of scanText(`${k}: ${v}`)) {
            if (!["phone", "email", "social", "website", "document"].includes(ent.type)) continue;
            const mid = b.add(ent.type, ent.value, ent.kind ? { "Вид": ent.kind } : null);
            b.setProp(mid, "Упомянут в поле", `${k} (${shortTitle(title)})`);
            mentioned.push(mid);
          }
        }
        if (!anchor && mentioned.length) anchor = mentioned[0];
        for (const [id] of ids) if (id !== anchor) b.link(anchor, id, short);
        for (const mid of mentioned) if (mid !== anchor) b.link(anchor, mid, `${short}: упоминание`);
        b.link(anchor || reportId, rid, "запись");
        if (person && person !== mainPerson && mainPerson) b.link(mainPerson, person, "возможно связан");
      }
    }
    return b.fragment(`Отчёт Sherlock: личностей ${persons.length}, записей ${recNo}, узлов ${b.nodes.size}, связей ${b.edges.size}`);
  }

  // ============================================================ sherlock-project (username search)
  function looksLikeSherlockProject(text) {
    const lines = splitlines(text).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return false;
    const urlish = lines.filter((l) => /^(\[\+\]\s*[^:]+:\s*)?https?:\/\//u.test(l)).length;
    return urlish >= Math.max(1, Math.floor(lines.length * 0.6));
  }

  function importSherlockProject(text, filename, attachTo) {
    const b = new GraphBuilder(filename);
    const root = attachTo || b.add("username", stem(filename));
    b.root = root;
    for (let ln of splitlines(text)) {
      ln = ln.trim();
      const m = /^(?:\[\+\]\s*([^:]+):\s*)?(https?:\/\/\S+)/u.exec(ln);
      if (!m) continue;
      const site = m[1] || socialSite(m[2]) || "";
      const [t, v] = detectPlain(m[2]);
      const id = b.add(t === "social" || t === "website" ? "social" : t, v, site ? { "Площадка": site } : null);
      b.link(root, id, site);
    }
    return b.fragment(`Sherlock: найдено профилей ${b.nodes.size - 1}`);
  }

  // ============================================================ tables
  function parseCsv(text) {
    const first = splitlines(text.slice(0, 4096)).slice(0, 5).join("\n");
    let delim = ",", best = -1;
    for (const d of [",", ";", "\t", "|"]) { const n = first.split(d).length; if (n > best) { best = n; delim = d; } }
    const rows = [];
    let row = [], field = "", q = false, i = 0;
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"' && field === "") q = true;
      else if (c === delim) { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
      i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const nonEmpty = rows.filter((r) => r.some((c) => c !== ""));
    if (!nonEmpty.length) return [];
    const header = nonEmpty[0];
    return nonEmpty.slice(1).map((r) => { const o = {}; header.forEach((h, j) => { if (j < r.length) o[h] = r[j]; }); return o; });
  }

  function rowsFromMatrix(matrix) {
    const rows = [];
    let header = null;
    for (const r of matrix) {
      const filled = r && r.some((c) => c != null && c !== "");
      if (!header) { if (filled) header = r.map((c, i) => (c != null ? String(c).trim() : `col${i}`)); continue; }
      if (filled) { const o = {}; r.forEach((c, i) => { if (i < header.length && c != null && c !== "") o[header[i]] = c; }); rows.push(o); }
    }
    return rows;
  }

  function importTable(rows, filename, attachTo) {
    const headers = rows.length ? Object.keys(rows[0]) : [];
    const hn = new Set(headers.map(normKey));
    if (hn.has("url user") && hn.has("exists")) {
      const b = new GraphBuilder(filename);
      for (const r0 of rows) {
        const r = {};
        for (const [k, v] of Object.entries(r0)) r[normKey(k)] = v;
        if (!["claimed", "true", "1", "yes"].includes(String(r.exists ?? "").toLowerCase())) continue;
        const uid = attachTo || b.add("username", r.username || "");
        b.root = b.root || uid;
        const [t, v] = detectPlain(r["url user"] || "");
        const site = r.name || "";
        const id = b.add(t === "social" || t === "website" ? "social" : t, v, { "Площадка": site });
        b.link(uid, id, site);
      }
      return b.fragment(`Sherlock CSV: профилей ${b.nodes.size - 1}`);
    }
    const b = new GraphBuilder(filename);
    const getRoot = fileRoot(b, filename, attachTo);
    for (const row0 of rows) {
      const row = {};
      for (const [k, v] of Object.entries(row0)) if (k != null && v != null && v !== "") row[k] = v;
      if (!Object.keys(row).length) continue;
      if (dictName(row)) { walk(b, row, attachTo || null, null, getRoot); continue; }
      let anchor = null;
      for (const [k, v] of Object.entries(row)) { const [id] = valueNode(b, k, v, false); if (id) { anchor = id; break; } }
      if (anchor == null) continue;
      if (attachTo) b.link(attachTo, anchor, "");
      for (const [k, v] of Object.entries(row)) walk(b, v, anchor, k, getRoot);
    }
    return b.fragment(`Таблица: строк ${rows.length}, узлов ${b.nodes.size}`);
  }

  // ============================================================ free text
  function importText(text, filename, attachTo) {
    if (looksLikeSherlockReport(text)) return importSherlockReport(text, filename, attachTo);
    if (looksLikeSherlockProject(text)) return importSherlockProject(text, filename, attachTo);
    const b = new GraphBuilder(filename);
    let root = attachTo || null;
    for (const ln of splitlines(text)) {
      const m = KV_RE.exec(ln);
      if (m && NAME_KEYS.has(normKey(m[1])) && words(m[2]).length >= 2) {
        const pid = b.add("person", m[2]);
        if (root) b.link(root, pid, "");
        root = pid;
        break;
      }
    }
    if (root == null) root = b.add("file", basename(filename), null, { normalize: false });
    b.root = root;
    const taken = new Set();
    for (const ln of splitlines(text)) {
      const m = KV_RE.exec(ln);
      if (!m || !m[2].trim()) continue;
      const key = m[1].trim(), val = m[2].trim();
      if (NAME_KEYS.has(normKey(key))) continue;
      if (RELATIONS.has(normKey(key))) {
        const d = detect(`${key}: ${val}`);
        const id = b.add(d.type, d.value);
        b.link(root, id, d.relation || "");
        taken.add(id);
        continue;
      }
      const [id, label] = valueNode(b, key, val);
      if (id) { b.link(root, id, label); taken.add(id); }
    }
    for (const ent of scanText(text)) {
      if (taken.has(ent.id)) continue;
      const id = b.add(ent.type, ent.value, ent.kind ? { "Вид": ent.kind } : null);
      b.link(root, id, ent.kind || "");
    }
    return b.fragment(`Текст: найдено узлов ${b.nodes.size}`);
  }

  const repairPdfText = (text) => text.replace(/(https?):\/\s+\//g, "$1://");


  // ============================================================ XLSX reader (no external library)
  async function inflateRaw(data) {
    if (typeof DecompressionStream === "undefined") throw new Error("Чтение Excel не поддерживается этим браузером");
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("Повреждённый файл Excel");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const files = {};
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + clen;
      files[name] = async () => {
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const raw = bytes.subarray(start, start + csize);
        if (method === 0) return raw;
        if (method === 8) return inflateRaw(raw);
        throw new Error("Неподдерживаемое сжатие в файле Excel");
      };
    }
    return files;
  }

  const xmlUnesc = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const map = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
    if (map[e.toLowerCase()]) return map[e.toLowerCase()];
    return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  });
  const tText = (xml) => { let out = ""; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; let m; while ((m = re.exec(xml))) out += xmlUnesc(m[1]); return out; };
  const colIndex = (ref) => { const letters = (/^[A-Z]+/.exec(ref) || ["A"])[0]; let n = 0; for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  /** Returns one matrix (array of rows) per worksheet, in workbook order. */
  async function readXlsx(bytes) {
    const files = await unzip(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const dec = new TextDecoder();
    const read = async (n) => (files[n] ? dec.decode(await files[n]()) : "");
    const shared = [];
    const ss = await read("xl/sharedStrings.xml");
    { const re = /<si>([\s\S]*?)<\/si>/g; let m; while ((m = re.exec(ss))) shared.push(tText(m[1])); }
    // workbook order via relationships
    const wb = await read("xl/workbook.xml"), rels = await read("xl/_rels/workbook.xml.rels");
    const relMap = {};
    { const re = /<Relationship\b[^>]*>/g; let m; while ((m = re.exec(rels))) { const id = /Id="([^"]+)"/.exec(m[0]), t = /Target="([^"]+)"/.exec(m[0]); if (id && t) relMap[id[1]] = t[1].replace(/^\/?(xl\/)?/, "xl/"); } }
    let sheets = [];
    { const re = /<sheet\b[^>]*>/g; let m; while ((m = re.exec(wb))) { const rid = /r:id="([^"]+)"/.exec(m[0]); if (rid && relMap[rid[1]]) sheets.push(relMap[rid[1]]); } }
    if (!sheets.length) sheets = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const out = [];
    for (const sheet of sheets) {
      const xml = await read(sheet);
      const rows = [];
      const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g;
      let rm;
      while ((rm = rowRe.exec(xml))) {
        const row = [];
        const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm, auto = 0;
        while ((cm = cellRe.exec(rm[1] || ""))) {
          const attrs = cm[1], body = cm[2] || "";
          const r = /\br="([A-Z]+)\d*"/.exec(attrs), t = (/\bt="([^"]+)"/.exec(attrs) || [])[1];
          const ci = r ? colIndex(r[1]) : auto;
          auto = ci + 1;
          const v = /<v>([\s\S]*?)<\/v>/.exec(body);
          let val = null;
          if (t === "s" && v) val = shared[+v[1]] ?? null;
          else if (t === "inlineStr") val = tText(body);
          else if (t === "b" && v) val = v[1] === "1";
          else if ((t === "str" || t === "e") && v) val = xmlUnesc(v[1]);
          else if (v) { const num = Number(v[1]); val = Number.isFinite(num) ? num : xmlUnesc(v[1]); }
          while (row.length < ci) row.push(null);
          row[ci] = val;
        }
        rows.push(row);
      }
      out.push(rows);
    }
    return out;
  }

  // ============================================================ entry point
  function decodeText(bytes) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { /* not utf-8 */ }
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try { return new TextDecoder("windows-1251").decode(bytes); } catch (e) { return new TextDecoder("utf-8").decode(bytes); }
  }

  /**
   * Import any supported file. deps: { pdfText(bytes) → Promise<string> } (PDF needs pdf.js in the page).
   * Returns a fragment {nodes, edges, root, summary[, project]}.
   */
  async function importBytes(filename, bytes, attachTo, deps = {}) {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const name = String(filename).toLowerCase();
    const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : "";
    const head = String.fromCharCode(...bytes.slice(0, 5));
    if (ext === ".pdf" || head === "%PDF-") {
      if (!deps.pdfText) throw new Error("PDF не поддерживается в этом режиме");
      const frag = importText(repairPdfText(await deps.pdfText(bytes)), filename, attachTo);
      frag.summary = "PDF → " + frag.summary;
      return frag;
    }
    if (ext === ".xls") throw new Error("Старый формат .xls не поддерживается — сохраните файл как .xlsx");
    if (ext === ".xlsx" || ext === ".xlsm" || head.startsWith("PK")) {
      const sheets = await readXlsx(bytes);
      return importTable(sheets.flatMap(rowsFromMatrix), filename, attachTo);
    }
    const text = decodeText(bytes);
    const stripped = text.replace(/^\s+/u, "");
    if (ext === ".json" || ext === ".ppdg" || stripped[0] === "{" || stripped[0] === "[") {
      try { return importJson(JSON.parse(stripped), filename, attachTo); }
      catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
        if (ext === ".json" || ext === ".ppdg") {
          const lines = splitlines(stripped).filter((l) => l.trim().startsWith("{")).map((l) => JSON.parse(l));
          return importJson(lines, filename, attachTo);
        }
      }
    }
    if (ext === ".csv" || ext === ".tsv") return importTable(parseCsv(text), filename, attachTo);
    return importText(text, filename, attachTo);
  }

  // ============================================================ exporters
  const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const xmlAttr = (s) => '"' + xmlEsc(s).replace(/"/g, "&quot;") + '"';
  const typeMeta = (t) => ENTITY_TYPES[t] || ENTITY_TYPES.note;

  function exportGraphml(g) {
    const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<graphml xmlns="http://graphml.graphdrawing.org/xmlns">'];
    for (const [kid, target, name] of [["label", "node", "label"], ["type", "node", "type"], ["type_label", "node", "type_label"],
      ["notes", "node", "notes"], ["props", "node", "properties"], ["color", "node", "color"], ["x", "node", "x"], ["y", "node", "y"], ["elabel", "edge", "label"]]) {
      out.push(`  <key id="${kid}" for="${target}" attr.name="${name}" attr.type="${kid === "x" || kid === "y" ? "double" : "string"}"/>`);
    }
    out.push('  <graph id="G" edgedefault="directed">');
    const idmap = {};
    (g.nodes || []).forEach((n, i) => {
      idmap[n.id] = `n${i}`;
      const meta = typeMeta(n.type);
      const vals = { label: n.value || "", type: n.type || "", type_label: meta.label, notes: n.notes || "", color: meta.color,
        props: Object.entries(n.props || {}).map(([k, v]) => `${k}: ${v}`).join("; ") };
      if (n.x != null) { vals.x = n.x; vals.y = n.y; }
      out.push(`    <node id="n${i}">`);
      for (const [k, v] of Object.entries(vals)) if (v !== "" && v != null) out.push(`      <data key="${k}">${xmlEsc(v)}</data>`);
      out.push("    </node>");
    });
    (g.edges || []).forEach((e, i) => {
      if (!(e.from in idmap) || !(e.to in idmap)) return;
      out.push(`    <edge id="e${i}" source="${idmap[e.from]}" target="${idmap[e.to]}">` +
        (e.label ? `<data key="elabel">${xmlEsc(e.label)}</data>` : "") + "</edge>");
    });
    out.push("  </graph>", "</graphml>", "");
    return out.join("\n");
  }

  function csvRow(fields) {
    return fields.map((f) => { const s = String(f ?? ""); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",") + "\r\n";
  }

  function exportMaltegoCsv(g) {
    const nodes = new Map((g.nodes || []).map((n) => [n.id, n]));
    let out = "\ufeff" + csvRow(["Source Entity Type", "Source Value", "Link Label", "Target Entity Type", "Target Value"]);
    const linked = new Set();
    for (const e of g.edges || []) {
      const a = nodes.get(e.from), b = nodes.get(e.to);
      if (!a || !b) continue;
      linked.add(a.id); linked.add(b.id);
      out += csvRow([typeMeta(a.type).maltego, a.value, e.label || "", typeMeta(b.type).maltego, b.value]);
    }
    for (const n of nodes.values()) if (!linked.has(n.id)) out += csvRow([typeMeta(n.type).maltego, n.value, "", "", ""]);
    return out;
  }

  const uuid = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); }));
  const mtgProp = (name, display, value) =>
    `<mtg:Property displayName=${xmlAttr(display)} hidden="false" name=${xmlAttr(name)} nullable="true" readonly="false" type="string"><mtg:Value>${xmlEsc(value)}</mtg:Value></mtg:Property>`;

  function mtgxGraphml(g) {
    const x = ['<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
      '<graphml xmlns="http://graphml.graphdrawing.org/xmlns" xmlns:mtg="http://maltego.paterva.com/xml/mtgx">',
      '  <key attr.name="MaltegoEntity" for="node" id="d0"/>', '  <key attr.name="EntityRenderer" for="node" id="d1"/>',
      '  <key attr.name="MaltegoLink" for="edge" id="d2"/>', '  <key attr.name="LinkRenderer" for="edge" id="d3"/>',
      '  <graph edgedefault="directed" id="G">'];
    const idmap = {};
    (g.nodes || []).forEach((n, i) => {
      const meta = typeMeta(n.type);
      idmap[n.id] = `n${i}`;
      const props = [mtgProp(meta.mprop, "Value", n.value || "")];
      if (meta.maltego === "maltego.URL") { props.push(mtgProp("short-title", "Short title", (n.value || "").slice(0, 60))); props.push(mtgProp("title", "Title", n.value || "")); }
      if (meta.maltego === "maltego.Phrase" && n.type !== "note") props.push(mtgProp("ppd.kind", "Тип", meta.label));
      Object.entries(n.props || {}).forEach(([k, v], j) => props.push(mtgProp(`ppd.p${j}`, String(k), String(v))));
      if (n.notes) props.push(mtgProp("notes#", "Notes", n.notes));
      x.push(`    <node id="n${i}">`,
        `      <data key="d0"><mtg:MaltegoEntity id="${uuid()}" type="${meta.maltego}"><mtg:Properties>${props.join("")}</mtg:Properties></mtg:MaltegoEntity></data>`,
        `      <data key="d1"><mtg:EntityRenderer><mtg:Position x="${(+n.x || 0).toFixed(1)}" y="${(+n.y || 0).toFixed(1)}"/></mtg:EntityRenderer></data>`,
        "    </node>");
    });
    (g.edges || []).forEach((e, i) => {
      if (!(e.from in idmap) || !(e.to in idmap)) return;
      const label = e.label || "";
      x.push(`    <edge id="e${i}" source="${idmap[e.from]}" target="${idmap[e.to]}">`,
        `      <data key="d2"><mtg:MaltegoLink id="${uuid()}" type="maltego.link.manual-link"><mtg:Properties>${mtgProp("maltego.link.manual.type", "Label", label)}${mtgProp("maltego.link.show-label", "Show Label", label ? "0" : "1")}</mtg:Properties></mtg:MaltegoLink></data>`,
        "    </edge>");
    });
    x.push("  </graph>", "</graphml>", "");
    return x.join("\n");
  }

  // minimal ZIP writer (STORE)
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    const enc = new TextEncoder(), chunks = [], central = [];
    let offset = 0;
    for (const [name, content] of files) {
      const nameB = enc.encode(name), data = typeof content === "string" ? enc.encode(content) : content, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nameB.length, true);
      chunks.push(new Uint8Array(lh.buffer), nameB, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nameB.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
    let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  const exportMtgx = (g) => zip([["Graphs/Graph1.graphml", mtgxGraphml(g)], ["Graphs/Graph1.properties", ""],
    ["version.properties", "maltego.client.version=4.3.0\nmaltego.graph.version=1.2\n"]]);

  const scriptSafe = (js) => js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  const jsonForScript = (o) => JSON.stringify(o).replace(/<\//g, "<\\/").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

  /** Self-contained read-only viewer. assets: {html, css, vis, icons, core, app}. */
  function exportHtml(g, assets) {
    // images/fonts first, while the template has no inlined code yet
    const withImages = (t) => {
      for (const [path, uri] of Object.entries(assets.images || {})) t = t.split(`"${path}"`).join(`"${uri}"`);
      return t;
    };
    let html = withImages(assets.html);
    const css = withImages(assets.css);
    const inline = [
      [/<link rel="stylesheet" href="style.css">/, `<style>\n${css}\n</style>`],
      [/<script src="vendor\/vis-network.min.js"><\/script>/, `<script>${scriptSafe(assets.vis)}</script>`],
      [/<script src="icons.js"><\/script>/, `<script>${scriptSafe(assets.icons)}</script>`],
      [/<script src="core.js"><\/script>/, `<script>${scriptSafe(assets.core)}</script>`],
      [/<!--PPD_DATA-->/, `<script>window.PPD_VIEWER = true;window.PPD_DATA = ${jsonForScript(g)};</script>`],
      [/<script src="app.js"><\/script>/, `<script>${scriptSafe(assets.app)}</script>`],
    ];
    for (const [re, repl] of inline) {
      if (!re.test(html)) throw new Error("template tag missing: " + re);
      html = html.replace(re, () => repl);
    }
    // drop things the standalone viewer does not need (PWA, lazy libs)
    html = html.replace(/<link rel="(manifest|apple-touch-icon)[^>]*>\s*/g, "").replace(/<!--APP_ONLY-->[\s\S]*?<!--\/APP_ONLY-->/g, "");
    const title = (g && g.title) || "GHOSTNET";
    return html.replace(/<title>[^<]*<\/title>/, () => `<title>${xmlEsc(title)}</title>`);
  }

  function safeName(s) {
    const base = String(s || "graph").trim() || "graph";
    return Array.from(base).map((c) => (/[\p{L}\p{N} ._-]/u.test(c) ? c : "_")).join("").slice(0, 80);
  }

  // ------------------------------------------------------------------ share links
  // A shared graph is compressed and encrypted on the device (AES-GCM, random 256-bit key).
  // Only the ciphertext is uploaded; the key travels in the link's #fragment, which browsers never send to a server.
  const SHARE_MAGIC = [71, 78, 49]; // "GN1"
  const b64url = (u8) => { let s = ""; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64url = (s) => { const t = atob(s.replace(/-/g, "+").replace(/_/g, "/")); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  async function streamBytes(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }
  async function packShare(g) {
    const json = new TextEncoder().encode(JSON.stringify({ format: "ghostnet-share", version: 1, title: g.title, nodes: g.nodes, edges: g.edges }));
    const packed = await streamBytes(json, new CompressionStream("deflate-raw"));
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, packed));
    const blob = new Uint8Array(3 + 12 + ct.length);
    blob.set(SHARE_MAGIC, 0); blob.set(iv, 3); blob.set(ct, 15);
    return { blob, key: b64url(raw) };
  }
  // Raw DEFLATE decoder (RFC 1951) for browsers without DecompressionStream (iOS < 16.4).
  function inflateRaw(src) {
    let pos = 0, bit = 0, out = new Uint8Array(Math.max(1024, src.length * 6)), len = 0;
    const need = (n) => { if (len + n > out.length) { const o = new Uint8Array(Math.max(out.length * 2, len + n)); o.set(out.subarray(0, len)); out = o; } };
    const bits = (n) => { let v = 0; for (let i = 0; i < n; i++) { if (pos >= src.length) throw new Error("inflate: unexpected end"); v |= ((src[pos] >> bit) & 1) << i; if (++bit === 8) { bit = 0; pos++; } } return v; };
    const table = (lengths) => {
      const count = new Uint16Array(16), offs = new Uint16Array(16), sym = new Uint16Array(lengths.length);
      for (const l of lengths) count[l]++;
      count[0] = 0;
      for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
      lengths.forEach((l, i) => { if (l) sym[offs[l]++] = i; });
      return { count, sym };
    };
    const decode = (t) => {
      let code = 0, first = 0, index = 0;
      for (let l = 1; l < 16; l++) {
        code |= bits(1); const c = t.count[l];
        if (code - c < first) return t.sym[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw new Error("inflate: bad code");
    };
    const LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
    const LEXT = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
    const DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
    const DEXT = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
    let fixed = null;
    for (let last = 0; !last;) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        if (bit) { bit = 0; pos++; }
        const n = src[pos] | (src[pos + 1] << 8); pos += 4;
        need(n); out.set(src.subarray(pos, pos + n), len); len += n; pos += n;
        continue;
      }
      let lt, dt;
      if (type === 1) {
        if (!fixed) {
          const l = new Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280, 288);
          fixed = [table(l), table(new Array(30).fill(5))];
        }
        [lt, dt] = fixed;
      } else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        const ORD = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
        const cl = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) cl[ORD[i]] = bits(3);
        const ct = table(cl), lens = [];
        while (lens.length < hlit + hdist) {
          const sy = decode(ct);
          if (sy < 16) lens.push(sy);
          else if (sy === 16) { const p = lens[lens.length - 1]; for (let r = 3 + bits(2); r; r--) lens.push(p); }
          else if (sy === 17) for (let r = 3 + bits(3); r; r--) lens.push(0);
          else for (let r = 11 + bits(7); r; r--) lens.push(0);
        }
        lt = table(lens.slice(0, hlit)); dt = table(lens.slice(hlit));
      } else throw new Error("inflate: bad block");
      for (;;) {
        const sy = decode(lt);
        if (sy < 256) { need(1); out[len++] = sy; }
        else if (sy === 256) break;
        else {
          const li = sy - 257, n = LBASE[li] + bits(LEXT[li]);
          const di = decode(dt), d = DBASE[di] + bits(DEXT[di]);
          need(n);
          for (let i = 0; i < n; i++, len++) out[len] = out[len - d];
        }
      }
    }
    return out.slice(0, len);
  }
  const inflateBytes = (bytes) => (typeof DecompressionStream === "function"
    ? streamBytes(bytes, new DecompressionStream("deflate-raw")) : Promise.resolve(inflateRaw(bytes)));

  async function unpackShare(blob, keyStr) {
    blob = new Uint8Array(blob);
    if (blob.length < 31 || SHARE_MAGIC.some((b, i) => blob[i] !== b)) throw new Error("ссылка повреждена");
    let raw;
    try { raw = unb64url(keyStr); } catch (e) { throw new Error("ссылка повреждена"); }
    if (raw.length !== 32) throw new Error("ссылка повреждена");
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    let packed;
    try { packed = await crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.slice(3, 15) }, key, blob.slice(15)); }
    catch (e) { throw new Error("неверный ключ в ссылке (ссылку скопировали не полностью?)"); }
    const json = await inflateBytes(new Uint8Array(packed));
    const g = JSON.parse(new TextDecoder().decode(json));
    if (!g || !Array.isArray(g.nodes)) throw new Error("ссылка повреждена");
    return { title: g.title, nodes: g.nodes, edges: g.edges || [] };
  }

  /** Returns {filename, mime, text} or {filename, mime, bytes}. */
  function exportGraph(fmt, g, assets) {
    const base = safeName(g.title);
    if (fmt === "html") return { filename: `${base}.html`, mime: "text/html", text: exportHtml(g, assets) };
    if (fmt === "graphml") return { filename: `${base}.graphml`, mime: "application/xml", text: exportGraphml(g) };
    if (fmt === "maltego_csv") return { filename: `${base}_maltego.csv`, mime: "text/csv", text: exportMaltegoCsv(g) };
    if (fmt === "mtgx") return { filename: `${base}.mtgx`, mime: "application/zip", bytes: exportMtgx(g) };
    if (fmt === "project") return { filename: `${base}.ppdg`, mime: "application/json", text: JSON.stringify(g, null, 1) };
    throw new Error("unknown format: " + fmt);
  }

  return {
    ENTITY_TYPES, detect, detectLines, detectPlain, coerce, makeId, normalizePhone, scanText, socialSite,
    importBytes, importText, importJson, importTable, parseCsv, rowsFromMatrix, repairPdfText, readXlsx,
    exportGraph, exportHtml, packShare, unpackShare, inflateRaw, exportGraphml, exportMaltegoCsv, exportMtgx, mtgxGraphml, zip, GraphBuilder,
  };
});
