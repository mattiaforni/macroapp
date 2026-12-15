// Prova senza rete dell'accesso a Wansport (functions/src/tennis/wansport.js): un sito finto che si comporta come il
// modulo di accesso di Joomla visto il 14/12 — /start rimanda alla pagina col modulo dando il cookie di sessione, il
// POST di `user.login` con il gettone giusto apre la sessione e rimanda alla pagina di chi è entrato, uno sbagliato
// torna al modulo.   node functions/strumenti/prova-wansport.mjs
import assert from "node:assert/strict";
import { accedi, chiedi, sitoValido, moduloAccesso, dentro, gettoneDi, WansportError, leggiGiorno, campiLiberi, liberiNeiGiorni } from "../src/tennis/wansport.js";

const SITO = "https://circolo.wansport.com";
const GETTONE = "0123456789abcdef0123456789abcdef";
const MODULO = `<html><body><form id="signin-form_id" action="/" method="post" name="login">
  <input type="text" name="username" value=""/><input type="password" name="password"/>
  <input type="hidden" name="option" value="com_users"/><input type="hidden" name="task" value="user.login"/>
  <input type="hidden" name="return" value="aW5kZXgucGhw"/><input type="hidden" name="${GETTONE}" value="1" /></form>
  <input type="hidden" id="jFormToken" value="${GETTONE}" /></body></html>`;
const CASA = `<html><body><a href="/index.php?option=com_users&task=user.logout">Esci</a><input type="hidden" id="jFormToken" value="${GETTONE}" /></body></html>`;

/** Il sito finto: `fetch(url, opzioni)` → Response; tiene le sessioni aperte e l'elenco delle richieste ricevute. */
function sitoFinto() {
  const aperte = new Set();
  const viste = [];
  let n = 0;
  const risposta = (status, corpo, intestazioni = {}) => {
    const h = new Headers({ "content-type": "text/html; charset=utf-8" });
    for (const [k, v] of Object.entries(intestazioni)) for (const x of [].concat(v)) h.append(k, x);
    return new Response(status >= 300 && status < 400 ? null : corpo, { status, headers: h });
  };
  const fetch = async (url, o = {}) => {
    const u = new URL(url);
    const cookie = Object.fromEntries(String(o.headers?.Cookie || "").split("; ").filter(Boolean).map((c) => c.split("=")));
    viste.push({ metodo: o.method, percorso: u.pathname + u.search, cookie: { ...cookie }, corpo: o.body ? Object.fromEntries(new URLSearchParams(o.body)) : null, redirect: o.redirect });
    assert.equal(u.origin, SITO, "solo verso il sito del circolo");
    const sessione = cookie.sess || `s${++n}`;
    const dai = cookie.sess ? {} : { "set-cookie": [`sess=${sessione}; path=/; secure; HttpOnly`, "HASID=x1; path=/"] };
    if (o.method === "POST" && u.pathname === "/") {
      const c = Object.fromEntries(new URLSearchParams(o.body));
      if (c.task === "user.login" && c[GETTONE] === "1" && c.username === "io@example.com" && c.password === "segreta") { aperte.add(sessione); return risposta(303, "", { location: "/index.php", ...dai }); }
      return risposta(303, "", { location: "/component/users/?view=login&Itemid=230", ...dai });
    }
    if (u.pathname === "/start") return risposta(303, "", { location: aperte.has(sessione) ? "/index.php" : "/component/users/?view=login&Itemid=230", ...dai });
    if (u.pathname === "/component/users/") return risposta(303, "", { location: `${SITO}/index.php`, ...dai });
    if (u.pathname === "/index.php" && u.searchParams.get("task") === "prenotazioni.getPannelloPrenotazioni") {
      if (!aperte.has(sessione)) return risposta(200, MODULO);
      if (u.searchParams.get("filtroData") > "2027") return risposta(200, JSON.stringify({ success: false, messaggio: "fuori" }));
      return risposta(200, JSON.stringify({ success: true, dati: grigliaFinta(u.searchParams.get("filtroData")) }));
    }
    if (u.pathname === "/index.php" && u.searchParams.get("task") === "dati") return risposta(200, aperte.has(sessione) ? '{"success":true}' : MODULO, { "content-type": "application/json" });
    if (u.pathname === "/index.php") return risposta(200, aperte.has(sessione) ? CASA : MODULO, dai);
    if (u.pathname === "/via") return risposta(302, "", { location: "https://altrove.example/" });
    return risposta(404, "niente");
  };
  return { fetch, viste, aperte };
}

// Un giorno come lo dà il sito (forma vista con l'esploratore): ore della griglia, blocchi, prenotazioni.
const oraFinta = (g, h, m, altro = {}) => {
  const p = (x) => String(x).padStart(2, "0");
  return { id: 100 + h, starttime: `${p(h)}:${p(m)}`, starttimeHMS: `${p(h)}:${p(m)}:00`, endtime: `${p(h + 1)}:${p(m)}`, endtimeHMS: `${p(h + 1)}:${p(m)}:00`,
    ts_start: `${g} ${p(h)}:${p(m)}:00`, published: true, durata_tslot: 60, full_tslot: true, is_inizio_prenotazioni_disabilitato: false, ...altro };
};
function grigliaFinta(g) {
  const ore = (m, nascoste = []) => [...Array.from({ length: 15 }, (_, i) => oraFinta(g, 8 + i, m, nascoste.includes(8 + i) ? { hide_tslot: true } : {})),
    oraFinta(g, 23, m, { durata_tslot: 0, full_tslot: false })];
  return { maxTimeslots: 16, sportId: 1, isPrenotazioneNonPossibilePerFuoriApertura: false, sedi: [{ id_sede: "1", risorse: [
    // Campo 1: griglia ai quarti, tutto libero tranne una prenotazione 19:15–20:15
    { id: 1, nome: "Campo 1", isFuoriFinestraTemporale: false, tslots: ore(15),
      listaPrenotazioni: [{ starttime: "19:15:00", endtime: "20:15:00", listaPartecipanti: { 1: { nome: "Qualcuno" } } }] },
    // Campo 2: corsi dalle 16 alle 22 (ore nascoste), una prenotazione a cavallo 9:30–10:30
    { id: 2, nome: "Campo 2 ", isFuoriFinestraTemporale: false, tslots: ore(0, [16, 17, 18, 19, 20, 21]),
      listaBlocchi: [{ starttime: "16:00:00", endtime: "21:00:00", nome_causale: "Corsi" }, { starttime: "21:00:00", endtime: "22:00:00" }],
      listaPrenotazioni: [{ starttime: "09:30:00", endtime: "10:30:00" }] },
    // Campo 3: fuori dalla finestra in cui si prenota
    { id: 3, nome: "", isFuoriFinestraTemporale: true, tslots: ore(0) },
  ] }] };
}

let fatte = 0;
async function caso(nome, fn) { await fn(); fatte++; console.log(`  ✓ ${nome}`); }
const rifiuta = async (p, codice) => { await assert.rejects(p, (e) => e instanceof WansportError && e.codice === codice); };

console.log("Wansport: accesso");
await caso("l'indirizzo del circolo: solo https://<circolo>.wansport.com, senza il resto", async () => {
  assert.equal(sitoValido("https://Circolo.wansport.com/start"), SITO);
  assert.equal(sitoValido(" https://circolo.wansport.com "), SITO);
  for (const no of ["http://circolo.wansport.com", "https://wansport.com.cattivo.example", "https://circolo.wansport.com.cattivo.example/x", "https://169.254.169.254/", "circolo", ""]) assert.equal(sitoValido(no), "", no);
});
await caso("il modulo di accesso: campi nascosti e gettone", async () => {
  const m = moduloAccesso(MODULO);
  assert.deepEqual(m, { azione: "/", campi: { option: "com_users", task: "user.login", return: "aW5kZXgucGhw", [GETTONE]: "1" } });
  assert.equal(dentro(MODULO), false);
  assert.equal(dentro(CASA), true);
  assert.equal(gettoneDi(CASA), GETTONE);
  assert.equal(moduloAccesso("<html></html>"), null);
});
await caso("accesso riuscito: cookie tenuti tra i reindirizzamenti, POST col gettone, pagina di chi è entrato", async () => {
  const f = sitoFinto();
  const s = await accedi({ sito: `${SITO}/start`, utente: " io@example.com ", password: "segreta", fetch: f.fetch });
  assert.equal(s.sito, SITO);
  assert.equal(s.gettone, GETTONE);
  assert.ok(dentro(s.pagina));
  assert.deepEqual(f.viste.map((v) => `${v.metodo} ${v.percorso}`), ["GET /start", "GET /component/users/?view=login&Itemid=230", "GET /index.php", "POST /", "GET /index.php"]);
  assert.ok(f.viste.every((v) => v.redirect === "manual"));
  assert.equal(f.viste[0].cookie.sess, undefined);
  assert.ok(f.viste.slice(1).every((v) => v.cookie.sess === "s1"), "la stessa sessione dalla seconda richiesta in poi");
  const post = f.viste[3].corpo;
  assert.deepEqual(post, { option: "com_users", task: "user.login", return: "aW5kZXgucGhw", [GETTONE]: "1", username: "io@example.com", password: "segreta", remember: "yes" });
  // Con la sessione si chiede il resto
  const r = await chiedi(s, "/index.php?option=com_x&task=dati&format=raw", { fetch: f.fetch });
  assert.equal(r.testo, '{"success":true}');
  assert.match(r.tipo, /json/);
});
await caso("password sbagliata: errore «credenziali», nessuna sessione", async () => {
  const f = sitoFinto();
  await rifiuta(accedi({ sito: SITO, utente: "io@example.com", password: "sbagliata", fetch: f.fetch }), "credenziali");
  assert.equal(f.aperte.size, 0);
  await rifiuta(accedi({ sito: SITO, utente: "", password: "x", fetch: f.fetch }), "credenziali");
});
await caso("indirizzo non valido, sito che non risponde, sito che rimanda altrove", async () => {
  const f = sitoFinto();
  await rifiuta(accedi({ sito: "https://altrove.example", utente: "a", password: "b", fetch: f.fetch }), "sito");
  assert.equal(f.viste.length, 0, "a un altro host non si chiede niente");
  await rifiuta(accedi({ sito: SITO, utente: "a", password: "b", fetch: async () => { throw new Error("ECONNRESET"); } }), "rete");
  const s = await accedi({ sito: SITO, utente: "io@example.com", password: "segreta", fetch: f.fetch });
  await rifiuta(chiedi(s, "/via", { fetch: f.fetch }), "sito");
  assert.ok(!f.viste.some((v) => v.percorso.includes("altrove")));
});
await caso("pagina senza modulo: errore «modulo»", async () => {
  await rifiuta(accedi({ sito: SITO, utente: "a", password: "b", fetch: async () => new Response("<html>manutenzione</html>", { status: 200 }) }), "modulo");
});
console.log("Wansport: campi liberi");
await caso("ore libere di un giorno: griglia meno blocchi, prenotazioni e ore nascoste", async () => {
  const campi = campiLiberi(grigliaFinta("2026-12-16"));
  assert.deepEqual(campi.map((c) => [c.id, c.nome, c.prenotabile]), [["1", "Campo 1", true], ["2", "Campo 2", true], ["3", "Campo 3", false]]);
  assert.deepEqual(campi[0].liberi, ["08:15", "09:15", "10:15", "11:15", "12:15", "13:15", "14:15", "15:15", "16:15", "17:15", "18:15", "20:15", "21:15", "22:15"]);
  assert.deepEqual(campi[1].liberi, ["08:00", "11:00", "12:00", "13:00", "14:00", "15:00", "22:00"], "9 e 10 toccano la prenotazione a cavallo");
  assert.equal(campi[2].liberi.length, 15);
  assert.ok(!JSON.stringify(campi).includes("Qualcuno"), "niente nomi di chi ha prenotato");
});
await caso("un'ora e mezza: serve posto fino alla fine, e non oltre la chiusura", async () => {
  const campi = campiLiberi(grigliaFinta("2026-12-16"), { durata: 90 });
  assert.ok(!campi[0].liberi.includes("18:15"), "18:15 + 90 tocca la prenotazione delle 19:15");
  assert.ok(campi[0].liberi.includes("17:15") && campi[0].liberi.includes("20:15"));
  assert.ok(!campi[0].liberi.includes("22:15"), "finirebbe dopo la chiusura");
  assert.deepEqual(campi[1].liberi, ["08:00", "11:00", "12:00", "13:00", "14:00"]);
  assert.deepEqual(campiLiberi(null), []);
  assert.deepEqual(campiLiberi({ sedi: [{ risorse: [{ id: 9 }] }] }), [{ id: "9", nome: "Campo 9", liberi: [], prenotabile: true }]);
});
await caso("più giorni con una sessione sola; senza sessione errore «sessione»; mai un POST", async () => {
  const f = sitoFinto();
  const s = await accedi({ sito: SITO, utente: "io@example.com", password: "segreta", fetch: f.fetch });
  const prima = f.viste.length;
  const esito = await liberiNeiGiorni(s, ["2026-12-16", "2026-12-17", "2026-12-16", "2026-12-18"], { fetch: f.fetch, insieme: 2 });
  assert.deepEqual(Object.keys(esito).sort(), ["2026-12-16", "2026-12-17", "2026-12-18"]);
  assert.equal(esito["2026-12-17"][0].liberi.length, 14);
  const dopo = f.viste.slice(prima);
  assert.equal(dopo.length, 3);
  assert.ok(dopo.every((v) => v.metodo === "GET" && /task=prenotazioni\.getPannelloPrenotazioni&format=raw&filtroData=2026-12-1\d&isWannaplay=0$/.test(v.percorso)), "solo la lettura della griglia");
  await rifiuta(leggiGiorno(s, "domani", { fetch: f.fetch }), "risposta");
  assert.deepEqual(await liberiNeiGiorni(s, ["2027-01-04"], { fetch: f.fetch }), { "2027-01-04": null }, "un giorno troppo avanti non ferma niente");
  const misto = await liberiNeiGiorni(s, ["2026-12-31", "2027-01-01"], { fetch: f.fetch });
  assert.ok(misto["2026-12-31"].length === 3 && misto["2027-01-01"] === null);
  f.aperte.clear();
  await rifiuta(leggiGiorno(s, "2026-12-16", { fetch: f.fetch }), "sessione");
});
console.log(`${fatte} casi a posto`);
