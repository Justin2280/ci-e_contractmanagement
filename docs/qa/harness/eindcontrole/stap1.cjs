/* eslint-disable @typescript-eslint/no-require-imports */
// Eindcontrole stap 1: dagelijkse run → apart blok Klanttevredenheid → concept met formulierlink → zelf verstuurd.
// Gebruik: BASE=http://localhost:3210 SHOTS=<map> NAAM="Boris Prins" node stap1.cjs
const { start, regels } = require("./lib.cjs");
(async () => {
  const { b, p, go, tekst, stil, fouten, base } = await start();
  const shots = process.env.SHOTS || __dirname + "/shots";
  require("fs").mkdirSync(shots, { recursive: true });
  const NAAM = process.env.NAAM || "Boris Prins";
  // 1. dagelijkse run
  await go("/acties");
  await p.getByRole("button", { name: "Acties bijwerken" }).click();
  await p.waitForTimeout(4000); await stil();
  console.log("[1] na 'Acties bijwerken':", regels(await tekst("body"), /bijgewerkt|nieuw|afgerond/i, 3).join(" | "));
  // 2. apart venster
  await go("/");
  const dash = await tekst();
  const i = dash.indexOf("Klanttevredenheid");
  console.log("[2] Dashboard tegels:", dash.split("\n").slice(2, 12).join(" | "));
  console.log("[2] Dashboard blok Klanttevredenheid:", dash.slice(i, dash.indexOf("Loopt binnenkort af")).split("\n").join(" | "));
  await p.screenshot({ path: shots + "/1-dashboard.png", fullPage: true });
  await go("/acties");
  const act = await tekst();
  const j = act.indexOf("Klanttevredenheid");
  console.log("[2] Acties blok Klanttevredenheid:", act.slice(j, act.indexOf("Indexatie en CBS")).split("\n").join(" | ").slice(0, 700));
  console.log("[2] gewone groepen bevatten tevredenheid?", /tevredenheid/i.test(act.slice(0, j)) ? "JA (fout)" : "nee");
  // 3. concept
  await go("/tevredenheid");
  const href = await p.locator("tr", { hasText: NAAM }).filter({ hasText: "Klaar om te versturen" }).locator("a", { hasText: "Mail" }).getAttribute("href");
  await go(href);
  await p.getByRole("button", { name: "Concept genereren" }).click();
  await p.waitForTimeout(3000); await stil();
  console.log("[3] mailpagina:", href);
  console.log("[3] velden:", await p.locator("main input:not([type=hidden]), main textarea, main select").evaluateAll((els) => els.map((e) => `${e.name}=${JSON.stringify(String(e.value).slice(0, 80))}`).join(" ; ")));
  const body = await p.locator("textarea[name=body]").inputValue().catch(() => "(geen veld body)");
  console.log("[3] concepttekst:\n" + body);
  console.log("[3] knoppen:", (await p.locator("main button").evaluateAll((els) => els.map((e) => `${e.innerText.trim()}${e.disabled ? " (uit)" : ""}`).filter(Boolean).join(" | "))));
  console.log("[3] uitleg bij uitgeschakelde knoppen:", regels(await tekst(), /niet ingesteld|niet beschikbaar|koppeling/i, 4).join(" | "));
  await p.screenshot({ path: shots + "/3-concept.png", fullPage: true });
  await go(href);
  await p.getByRole("button", { name: "Opslaan", exact: true }).click();
  await p.waitForTimeout(2500); await stil();
  const t4 = await tekst();
  console.log("[4] na Opslaan:", regels(t4, /opgeslagen|concept/i, 4).join(" | "));
  console.log("[4] knoppen:", (await p.locator("main button").evaluateAll((els) => els.map((e) => `${e.innerText.trim()}${e.disabled ? " (uit)" : ""}`).filter(Boolean).join(" | "))));
  const knop = p.getByRole("button", { name: /verstuurd/i });
  console.log("[4] knop 'verstuurd' aanwezig:", await knop.count());
  if (await knop.count()) {
    await knop.first().click();
    await p.waitForTimeout(3000); await stil();
    console.log("[4] url na klik:", p.url().replace(base, ""));
    console.log("[4] na 'Verstuurd vanuit Outlook':", regels(await tekst("body"), /verstuurd|wacht|opvolgen/i, 6).join(" | "));
  }
  await go("/tevredenheid");
  console.log("[4] /tevredenheid rij:", (await p.locator("tr", { hasText: NAAM }).filter({ hasText: "Medewerkerformulier" }).first().innerText()).replace(/\s+/g, " "));
  await go("/acties");
  const act4 = await tekst();
  console.log("[4] /acties blok:", act4.slice(act4.indexOf("Klanttevredenheid"), act4.indexOf("Indexatie en CBS")).split("\n").join(" | ").slice(0, 600));
  console.log("consolefouten:", fouten.length, fouten.slice(0, 5));
  await b.close();
})().catch((e) => {
  console.error("FOUT", e);
  process.exit(1);
});
