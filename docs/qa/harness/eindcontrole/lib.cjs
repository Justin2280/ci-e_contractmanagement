/* eslint-disable @typescript-eslint/no-require-imports */
// Hulpfuncties voor de eindcontrole in de draaiende app (Playwright). BASE = adres van de app.
const { chromium } = require("playwright");
const base = process.env.BASE || "http://localhost:3210";
async function start(viewport = { width: 1400, height: 900 }) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport });
  const p = await ctx.newPage();
  const fouten = [];
  p.on("console", (m) => m.type() === "error" && fouten.push(m.text().slice(0, 200)));
  p.on("pageerror", (e) => fouten.push("pageerror: " + String(e).slice(0, 200)));
  p.on("response", (r) => r.status() >= 500 && fouten.push(`HTTP ${r.status()} ${r.url().replace(base, "")}`));
  const go = (u) => p.goto(base + u, { waitUntil: "networkidle", timeout: 120000 });
  const tekst = async (sel = "main") => (await p.locator(sel).first().innerText()).replace(/\n{2,}/g, "\n");
  const stil = () => p.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  return { b, p, go, tekst, stil, fouten, base };
}
const regels = (t, re, n = 6) => t.split("\n").filter((l) => re.test(l)).slice(0, n);
module.exports = { start, regels };
