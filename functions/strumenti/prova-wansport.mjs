// Prova senza rete dell'accesso a Wansport (functions/src/tennis/wansport.js): un sito finto che si comporta come il
// modulo di accesso di Joomla visto il 14/12 — /start rimanda alla pagina col modulo dando il cookie di sessione, il
// POST di `user.login` con il gettone giusto apre la sessione e rimanda alla pagina di chi è entrato, uno sbagliato
// torna al modulo.   node functions/strumenti/prova-wansport.mjs
import assert from "node:assert/strict";
import { accedi, chiedi, sitoValido, moduloAccesso, dentro, gettoneDi, WansportError } from "../src/tennis/wansport.js";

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
    if (u.pathname === "/index.php" && u.searchParams.get("task") === "dati") return risposta(200, aperte.has(sessione) ? '{"success":true}' : MODULO, { "content-type": "application/json" });
    if (u.pathname === "/index.php") return risposta(200, aperte.has(sessione) ? CASA : MODULO, dai);
    if (u.pathname === "/via") return risposta(302, "", { location: "https://altrove.example/" });
    return risposta(404, "niente");
  };
  return { fetch, viste, aperte };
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
console.log(`${fatte} casi a posto`);
