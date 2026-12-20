// Builds the Cloudflare Pages site: the app (ppdgraph/web) + a self-contained read-only viewer at /v/.
//   node ppdgraph/cloud/build_site.js <out-dir>
const fs = require("fs");
const path = require("path");
const WEB = path.join(__dirname, "..", "web");
const Core = require(path.join(WEB, "core.js"));
const out = process.argv[2];
if (!out) { console.error("usage: build_site.js <out-dir>"); process.exit(2); }
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(WEB, out, { recursive: true, filter: (p) => !p.includes("__pycache__") });
const read = (f) => fs.readFileSync(path.join(WEB, f), "utf8");
const uri = (f, mime) => `data:${mime};base64,` + fs.readFileSync(path.join(WEB, f)).toString("base64");
const assets = {
  html: read("index.html"), css: read("style.css"), vis: read("vendor/vis-network.min.js"), icons: read("icons.js"),
  core: read("core.js"), app: read("app.js"),
  images: {
    "brand/logo.png": uri("brand/logo.png", "image/png"), "brand/icon-192.png": uri("brand/icon-192.png", "image/png"),
    "brand/splash-bg.jpg": uri("brand/splash-bg.jpg", "image/jpeg"),
    "vendor/fonts/orbitron-500.woff2": uri("vendor/fonts/orbitron-500.woff2", "font/woff2"),
    "vendor/fonts/orbitron-700.woff2": uri("vendor/fonts/orbitron-700.woff2", "font/woff2"),
  },
};
fs.mkdirSync(path.join(out, "v"), { recursive: true });
fs.writeFileSync(path.join(out, "v", "index.html"), Core.exportHtml(null, assets));
console.log("site built:", out);
