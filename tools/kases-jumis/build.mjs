// Builds the "Kases pārskati -> Jumis" tool from one set of sources.
//
//   node tools/kases-jumis/build.mjs
//       -> src/app/riki/kases/tool-html.generated.ts (served by Shadowy at
//          /riki/kases; photos are read with AI through Shadowy, Azure EU)
//
//   node tools/kases-jumis/build.mjs --offline <vendor dir> <out.html> [preset.json]
//       -> a single offline HTML file with Tesseract inside (nothing leaves the
//          PC). The vendor dir holds tesseract.min.js, worker.min.js,
//          tesseract-core-simd-lstm.wasm.js and lav.traineddata; they are not
//          in git because of their size.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const read = (p) => readFileSync(p, "utf8");
const b64 = (p) => readFileSync(p).toString("base64");

const src = read(join(here, "kases.src.html"));
// pdf.js renders scanned PDF pages to images inside the page (nothing is sent).
const pdfMain = read(join(here, "pdfjs", "pdf.min.js"));
if (/<\/script/i.test(pdfMain)) throw new Error("pdf.min.js contains </script");
const pdfScripts = `<script>${pdfMain}</script>
<script type="application/octet-stream" id="b64pdfworker">${b64(join(here, "pdfjs", "pdf.worker.min.js"))}</script>`;
const ocr = read(join(here, "ocr.js"));
const logo = "data:image/svg+xml;base64," + b64(join(here, "logo.svg"));
if (/<\/script/i.test(ocr)) throw new Error("ocr.js must not contain </script");

// Poppins inside the page, so the tool loads no fonts from the internet.
const LATIN = "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const EXT = "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";
let fonts = "";
for (const w of [300, 400, 500, 600]) {
  for (const [sub, range] of [["latin-ext", EXT], ["latin", LATIN]]) {
    const data = b64(join(here, "fonts", `poppins-${sub}-${w}-normal.woff2`));
    fonts += `@font-face{font-family:'Poppins';font-style:normal;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${range}}`;
  }
}

const TEXT = {
  ai: {
    banner: "<b>Foto tiek nolasīts ar AI Eiropas Savienībā</b> (Azure OpenAI, Zviedrija): netiek glabāts un netiek izmantots apmācībai. Ievadītie pārskati tiek saglabāti tikai šajā pārlūkā.",
    hint: "Ielādē foto vai skenēto PDF un apvelc ar peli <b>katru lenti ar savu rāmi</b> (vienā foto var būt vairākas), tad spied «Nolasīt ar AI». Bez rāmjiem tiek sūtīts viss foto, bet tad šauras lentes nolasās sliktāk.",
  },
  offline: {
    banner: "<b>✓ Dati paliek šajā datorā.</b> Nekas netiek sūtīts internetā. Ievadītie pārskati tiek saglabāti šajā pārlūkā.",
    hint: "Ielādē foto vai skenēto PDF ar pārskatiem. Apvelc rāmi ap <b>vienu</b> pārskatu (ar peli) un spied «Nolasīt». Tad nākamo. Foto tiek apstrādāts tikai šajā datorā, nekas netiek sūtīts internetā.",
  },
};

function page(mode, offlineScripts) {
  // split/join: no special "$" handling as with String.replace.
  const put = (s, k, v) => s.split(k).join(v);
  let s = src;
  s = put(s, "__FONTS__", fonts);
  s = put(s, "__LOGO__", logo);
  s = put(s, "__BANNER__", TEXT[mode].banner);
  s = put(s, "__OCR_HINT__", TEXT[mode].hint);
  s = put(s, "__MODE__", mode);
  s = put(s, "__PDF_SCRIPTS__", pdfScripts);
  s = put(s, "__OFFLINE_SCRIPTS__", offlineScripts);
  s = put(s, "__OCR_JS__", ocr);
  if (/__[A-Z_]+__/.test(s)) throw new Error("placeholder left: " + s.match(/__[A-Z_]+__/)[0]);
  return s;
}

const args = process.argv.slice(2);
if (args[0] === "--offline") {
  const [, vendor, out, presetFile] = args;
  if (!vendor || !out) throw new Error("usage: --offline <vendor dir> <out.html> [preset.json]");
  // tesseract.js 5.1.1 bug: with language data given in memory ({code, data}),
  // initialize() joins l.data (the bytes) instead of l.code (the name).
  let worker = read(join(vendor, "worker.min.js"));
  const BUG = '"string"==typeof t?t:t.data})).join("+"),h="initializing api"';
  if (worker.split(BUG).length !== 2) throw new Error("tesseract worker bug pattern not found");
  worker = worker.split(BUG).join('"string"==typeof t?t:t.code})).join("+"),h="initializing api"');
  const main = read(join(vendor, "tesseract.min.js"));
  if (/<\/script/i.test(main)) throw new Error("tesseract.min.js contains </script");
  const scripts = [
    `<script type="application/octet-stream" id="b64lav">${b64(join(vendor, "lav.traineddata"))}</script>`,
    `<script type="application/octet-stream" id="b64worker">${Buffer.from(worker, "utf8").toString("base64")}</script>`,
    `<script type="application/octet-stream" id="b64core">${b64(join(vendor, "tesseract-core-simd-lstm.wasm.js"))}</script>`,
    `<script>${main}</script>`,
  ].join("\n");
  // The firm's settings (kept outside git) go into the offline file.
  const preset = presetFile ? JSON.stringify(JSON.parse(read(presetFile))).replace(/</g, "\\u003c") : "null";
  const html = page("offline", scripts).replace("</head>", `<script>window.KASES_PRESET = ${preset};</script></head>`);
  writeFileSync(out, html, "utf8");
  console.log("offline", out, (html.length / 1e6).toFixed(1) + " MB");
} else {
  const html = page("ai", "");
  const out = join(root, "src", "app", "riki", "kases", "tool-html.generated.ts");
  writeFileSync(
    out,
    "// Generated by tools/kases-jumis/build.mjs - do not edit by hand.\n" +
      "/* eslint-disable */\n" +
      `export const KASES_TOOL_HTML = ${JSON.stringify(html)};\n`,
    "utf8",
  );
  console.log("ai", out, (html.length / 1e3).toFixed(0) + " kB");
}

