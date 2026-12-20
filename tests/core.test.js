// Run: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../ppdgraph/web/core.js");

const FIX = path.join(__dirname, "fixtures");
const report = () => C.importBytes("report.txt", fs.readFileSync(path.join(FIX, "sherlock_report_sample.txt")));
const enc = (s) => new TextEncoder().encode(s);

test("detect", () => {
  const cases = [
    ["+380 67 123 45 67", "phone", "+380671234567"],
    ["0671234567", "phone", "+380671234567"],
    ["80671234567", "phone", "+380671234567"],
    ["8 (916) 123-45-67", "phone", "+79161234567"],
    ["Ivan@Mail.com", "email", "ivan@mail.com"],
    ["https://instagram.com/ivan", "social", "https://instagram.com/ivan"],
    ["https://example.org/page", "website", "https://example.org/page"],
    ["192.168.1.10", "ip", "192.168.1.10"],
    ["Иванов Иван Иванович", "person", "Иванов Иван Иванович"],
    ["г. Киев, ул. Крещатик, д. 1, кв. 5", "address", "г. Киев, ул. Крещатик, д. 1, кв. 5"],
    ["вул. Шевченка 5", "address", "вул. Шевченка 5"],
    ["ООО Ромашка", "organization", "ООО Ромашка"],
    ["01.02.1990", "birthdate", "01.02.1990"],
    ["AA1234BB", "car", "AA1234BB"],
    ["4111 1111 1111 1111", "card", "4111 1111 1111 1111"],
    ["@ivan_99", "username", "ivan_99"],
    ["example.com", "domain", "example.com"],
  ];
  for (const [text, type, value] of cases) {
    const d = C.detect(text);
    assert.deepEqual([d.type, d.value], [type, value], text);
  }
});

test("detect prefixes", () => {
  let d = C.detect("мать: Петрова Мария Ивановна");
  assert.equal(d.type, "person"); assert.equal(d.relation, "мать"); assert.equal(d.value, "Петрова Мария Ивановна");
  d = C.detect("паспорт: АВ123456");
  assert.equal(d.type, "document"); assert.equal(d.kind, "паспорт");
  d = C.detect("тел: 050 111 22 33");
  assert.equal(d.type, "phone"); assert.equal(d.value, "+380501112233");
  assert.equal(C.detect("+380 50 111 22 33").id, C.detect("0501112233").id);
});

test("scan text", () => {
  const found = new Set(C.scanText("Тел. +380 50 111 22 33, почта a@b.com, сайт https://x.org").map((e) => e.type + "|" + e.value));
  assert.ok(found.has("phone|+380501112233"));
  assert.ok(found.has("email|a@b.com"));
  assert.ok(found.has("website|https://x.org"));
  const ids = C.scanText("ИНН 1234567890, Telegram 9876543210, тел. 0501112233").map((e) => [e.type, e.kind || null]);
  assert.deepEqual(ids.find((x) => x[1] === "ИНН"), ["document", "ИНН"]);
  assert.deepEqual(ids.find((x) => x[1] === "Telegram ID"), ["document", "Telegram ID"]);
  assert.ok(ids.some((x) => x[0] === "phone"));
});

test("sherlock report structure", async () => {
  const fr = await report();
  const nodes = Object.fromEntries(fr.nodes.map((n) => [n.id, n]));
  const byType = {};
  for (const n of fr.nodes) (byType[n.type] ||= []).push(n.value);
  const person = "person:тестова анна петровна";
  assert.ok(nodes[person]);
  assert.equal(nodes[person].props["Дата рождения"], "01.02.2000");
  assert.match(nodes[person].props["Варианты имени"], /Тестова Анна/);
  assert.match(nodes[person].props["Варианты имени"], /Анна Т/);
  assert.ok(byType.person.includes("Тестова Ольга"));
  for (const p of ["+380501112233", "+380679998877"]) assert.ok(byType.phone.includes(p));
  assert.deepEqual(new Set(byType.email), new Set(["anna.test@example.com", "anna.second@example.com"]));
  assert.ok(byType.document.includes("1234567890"));
  assert.ok(byType.ip.includes("10.20.30.40"));
  assert.ok(byType.username.includes("anna_test") && byType.username.includes("anna2000"));
  assert.ok(byType.social.some((v) => v.includes("vb.me")));
  assert.ok(byType.social.some((v) => v.includes("vk.com/anna.testova")));
  assert.equal(byType.record.length, 11);
  assert.ok(!JSON.stringify(fr.nodes).includes("bundle="), "report access link must not leak");
  assert.equal(nodes["phone:+380501112233"].props["Оператор связи"], "Kyivstar");
  const linked = new Set(fr.edges.flatMap((e) => [e.from, e.to]));
  for (const id of Object.keys(nodes)) assert.ok(linked.has(id), "isolated: " + id);
  const pairs = new Set(fr.edges.flatMap((e) => [e.from + ">" + e.to, e.to + ">" + e.from]));
  assert.ok(pairs.has(person + ">phone:+380501112233"));
  assert.ok(pairs.has(person + ">person:тестова ольга"));
});

test("every phone number is kept", async () => {
  const fr = await report();
  const nodes = Object.fromEntries(fr.nodes.map((n) => [n.id, n]));
  assert.ok(nodes["phone:+380501234567"], "UA number without leading 3");
  assert.ok(nodes["phone:+380931112233"], "second number in one field");
  assert.ok(nodes["phone:+380665554433"], "number inside a comment");
  assert.match(nodes["phone:+380665554433"].props["Упомянут в поле"], /Комментарий/);
  assert.ok(nodes["phone:+38050111223"], "truncated number kept");
  assert.match(nodes["phone:+38050111223"].props["Внимание"], /неполный/);
  assert.ok(!nodes["phone:+9876543210"], "Telegram ID is not a phone");
});

test("generic json", async () => {
  const data = {
    full_name: "Иванов Иван", phones: ["+380501234567", "0671112233"], email: "ivan@example.com", gender: "male",
    passport: { series: "АВ", number: "123456", issued: "2010" }, address: { city: "Киев", street: "Крещатик 1" },
    relatives: [{ name: "Иванова Мария", relation: "мать", phone: "+380509998877" }],
    social: { instagram: "ivan_ig", vk: "https://vk.com/ivan" },
  };
  const fr = await C.importBytes("x.json", enc(JSON.stringify(data)));
  const nodes = Object.fromEntries(fr.nodes.map((n) => [n.id, n]));
  const root = "person:иванов иван";
  assert.equal(fr.root, root);
  assert.equal(nodes[root].props.gender, "male");
  assert.ok(nodes["phone:+380671112233"] && nodes["phone:+380509998877"]);
  assert.ok(fr.nodes.some((n) => n.type === "document" && n.value === "АВ 123456"));
  assert.ok(fr.nodes.some((n) => n.type === "address" && n.value.includes("Крещатик")));
  assert.equal(fr.edges.find((e) => e.to === "person:иванова мария").label, "мать");
  assert.ok(fr.nodes.some((n) => n.type === "username" && n.value === "ivan_ig"));
});

test("csv, sherlock-project, text", async () => {
  let fr = await C.importBytes("t.csv", enc("ФИО;Телефон;Email\nПетров Петр;+380501234567;p@example.com\nСидоров Сидор;0671234567;\n"));
  const ids = new Set(fr.nodes.map((n) => n.id));
  for (const id of ["person:петров петр", "phone:+380501234567", "email:p@example.com", "phone:+380671234567"]) assert.ok(ids.has(id), id);
  fr = await C.importBytes("johndoe.txt", enc("https://www.instagram.com/johndoe\nhttps://github.com/johndoe\nTotal Websites Username Detected On : 2\n"));
  assert.equal(fr.root, "username:johndoe");
  assert.equal(fr.nodes.filter((n) => n.type === "social").length, 2);
  fr = await C.importBytes("note.txt", enc("ФИО: Петров Петр Петрович\nТелефон: +380501234567\nбрат: Петров Павел\nпочта ppp@example.com\n"));
  assert.equal(fr.root, "person:петров петр петрович");
  assert.ok(fr.edges.some((e) => e.to === "person:петров павел" && e.label === "брат"));
  assert.ok(fr.nodes.some((n) => n.id === "email:ppp@example.com"));
});

test("xlsx without external library", async () => {
  const fr = await C.importBytes("t.xlsx", fs.readFileSync(path.join(FIX, "sample.xlsx")));
  const ids = new Set(fr.nodes.map((n) => n.id));
  for (const id of ["person:петров петр", "phone:+380501234567", "email:p@example.com", "phone:+380931112233"]) assert.ok(ids.has(id), id);
  assert.equal(fr.nodes.find((n) => n.id === "person:петров петр").props["Активен"], "да");
});

test("pdf text goes through the same parser", async () => {
  const fake = "%PDF-1.4 fake";
  const fr = await C.importBytes("r.pdf", enc(fake), null, { pdfText: async () => "Отчёт\nТелефон: 0501112233\nПрофиль https:/ /t.me/abc\nконец" });
  assert.ok(fr.nodes.some((n) => n.id === "phone:+380501112233"));
  assert.ok(fr.nodes.some((n) => n.type === "social" && n.value === "https://t.me/abc"));
  await assert.rejects(C.importBytes("r.pdf", enc(fake)), /PDF/);
});

test("exports", async () => {
  const fr = await report();
  const g = { format: "ppdgraph", version: 1, title: "Тест </script> <b>x</b>", nodes: fr.nodes, edges: fr.edges };
  const web = path.join(__dirname, "..", "ppdgraph", "web");
  const read = (f) => fs.readFileSync(path.join(web, f), "utf8");
  const assets = { html: read("index.html"), css: read("style.css"), vis: read("vendor/vis-network.min.js"), icons: read("icons.js"),
    core: read("core.js"), app: read("app.js"), images: { "brand/logo.png": "data:image/png;base64,AAAA", "brand/icon-192.png": "data:image/png;base64,BBBB",
      "brand/splash-bg.jpg": "data:image/jpeg;base64,CCCC", "vendor/fonts/orbitron-500.woff2": "data:font/woff2;base64,DDDD",
      "vendor/fonts/orbitron-700.woff2": "data:font/woff2;base64,EEEE" } };
  const html = C.exportGraph("html", g, assets).text;
  // 6 <script> elements (error hint, vis, icons, core, data, app); nothing inside may close a script early
  assert.equal((html.match(/<\/script>/g) || []).length, 6);
  assert.ok(!/<!--(?!PPD)/.test(html.slice(html.indexOf("<script>"))));
  assert.ok(html.includes("Тест <\\/script>"));
  const outside = html.replace(/<script>[\s\S]*?<\/script>/g, "");  // markup outside inlined code
  assert.ok(!/<script src=|href="style.css"|brand\/|manifest/.test(outside), outside.match(/<script src=|href="style.css"|brand\/|manifest/));
  assert.ok(!/url\("(brand|vendor)\//.test(html), "css assets must be inlined too");
  assert.ok(html.includes("window.PPD_VIEWER = true"));
  const gm = C.exportGraph("graphml", g).text;
  assert.equal((gm.match(/<node /g) || []).length, g.nodes.length);
  const csv = C.exportGraph("maltego_csv", g).text;
  assert.ok(csv.startsWith("\ufeffSource Entity Type") && csv.includes("maltego.PhoneNumber"));
  const mt = C.exportGraph("mtgx", g);
  assert.ok(mt.filename.endsWith(".mtgx"));
  assert.equal(mt.bytes[0], 0x50); assert.equal(mt.bytes[1], 0x4b);
  const proj = JSON.parse(C.exportGraph("project", g).text);
  assert.equal(proj.format, "ppdgraph");
  assert.equal((await C.importBytes("p.ppdg", enc(JSON.stringify(proj)))).project, true);
});

test("share links: encrypt/decrypt round trip, also without DecompressionStream (old iOS)", async () => {
  const fr = await report();
  const { blob, key } = await C.packShare({ title: "T", nodes: fr.nodes, edges: fr.edges });
  assert.equal(key.length, 43);
  const g = await C.unpackShare(blob, key);
  assert.equal(g.nodes.length, fr.nodes.length);
  const saved = globalThis.DecompressionStream;
  try {
    delete globalThis.DecompressionStream;
    const g2 = await C.unpackShare(blob, key);
    assert.equal(g2.edges.length, fr.edges.length);
  } finally { globalThis.DecompressionStream = saved; }
  await assert.rejects(C.unpackShare(blob, key.slice(0, -2) + "AA"));
});
