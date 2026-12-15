// Esplora il sito Wansport del circolo dopo l'accesso, per capire come chiede le disponibilità dei campi (14/12).
// Il sito non ha API pubbliche e le pagine delle prenotazioni si vedono solo da dentro: questo strumento entra con
// l'account della persona e scrive un rapporto sulla STRUTTURA di ciò che trova — indirizzi, moduli, script, comandi
// (`option` / `task`) e la forma delle risposte — senza i contenuti: i testi diventano «xxx» e i numeri «999» (restano
// date e orari), perché il rapporto finisce nelle annotazioni del flusso «Wansport» e il repository è pubblico.
//
//   WANSPORT_SITO=https://<circolo>.wansport.com WANSPORT_UTENTE=… WANSPORT_PASSWORD=… \
//     node functions/strumenti/wansport-esplora.mjs [--richieste functions/strumenti/wansport-richieste.json] > rapporto.txt
//   node functions/strumenti/wansport-esplora.mjs --annota rapporto.txt <parte>   # annotazioni di GitHub, 9 per parte
//
// `--richieste`: [{ "nota", "percorso", "dati"? }] da chiedere con la sessione (con `dati` è un POST, a cui si aggiunge
// il gettone anti-falsificazione): si usa dal secondo giro in poi, quando si sa quali comandi provare. Solo letture:
// niente che prenoti, disdica o cambi qualcosa.
import { readFileSync } from "node:fs";
import { accedi, chiedi, gettoneDi, WansportError, campiLiberi } from "../src/tennis/wansport.js";

const PEZZO = 3600;        // caratteri per annotazione: GitHub le taglia a 4096 byte (visto il 15/12)
const PER_PARTE = 9;       // annotazioni per passo del flusso (GitHub ne tiene 10 per passo)
const MAX_PAGINE = 14;
const MAX_SCRIPT = 12;

// ───────────── Annotazioni ─────────────
if (process.argv[2] === "--annota") {
  const testo = readFileSync(process.argv[3], "utf8");
  const parte = Number(process.argv[4] || 0);
  const pezzi = [];
  for (let i = 0; i < testo.length; i += PEZZO) pezzi.push(testo.slice(i, i + PEZZO));
  const cod = (s) => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
  pezzi.slice(parte * PER_PARTE, (parte + 1) * PER_PARTE).forEach((p, k) => {
    console.log(`::notice title=Wansport ${parte * PER_PARTE + k + 1} di ${pezzi.length}::${cod(p)}`);
  });
  process.exit(0);
}

// ───────────── Maschere ─────────────
const utente = process.env.WANSPORT_UTENTE || "";
const DA_NASCONDERE = [...new Set([...utente.toLowerCase().split(/[^a-zà-ù0-9]+/), ...(process.env.WANSPORT_NASCONDI || "").toLowerCase().split(/[\s,]+/)]
  .filter((w) => w.length >= 3 && !/^(gmail|hotmail|libero|yahoo|outlook|com|net|org|www)$/.test(w)))];
const senzaNomi = (s) => DA_NASCONDERE.reduce((t, w) => t.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "•••"), String(s));

const DATA_ORA = /^(\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?|\d{1,2}[:.]\d{2}(:\d{2})?|\d{1,2}\/\d{1,2}\/\d{2,4})$/;
/** Un valore senza il suo contenuto: lettere → x, cifre → 9; restano date, orari, vero/falso e i numeri piccoli. */
function maschera(v) {
  if (v == null || typeof v === "boolean") return v;
  if (typeof v === "number") return Math.abs(v) <= 60 ? v : Number(String(Math.trunc(Math.abs(v))).replace(/\d/g, "9"));
  const s = String(v);
  if (DATA_ORA.test(s.trim()) || /^(true|false|null|si|no|[01])$/i.test(s.trim())) return s;
  if (/<[a-z][\s\S]*>/i.test(s)) return `HTML(${s.length}): ${strutturaHtml(s, { breve: true })}`;
  return s.length > 60 ? `${s.slice(0, 60).replace(/[a-zà-ù]/gi, "x").replace(/\d/g, "9")}…(${s.length})` : s.replace(/[a-zà-ù]/gi, "x").replace(/\d/g, "9");
}

/** La forma di un JSON: le chiavi restano, i valori mascherati, degli elenchi i primi tre elementi e quanti sono. */
let QUANTI = 3; // quanti elementi di un elenco mostrare (una richiesta può chiederne di più: «quanti»)
function forma(x, livello = 0) {
  if (Array.isArray(x)) return livello > 6 ? `[…${x.length}]` : [...x.slice(0, QUANTI).map((y) => forma(y, livello + 1)), ...(x.length > QUANTI ? [`… in tutto ${x.length}`] : [])];
  if (x && typeof x === "object") {
    if (livello > 6) return "{…}";
    const chiavi = Object.keys(x);
    // Un oggetto usato come elenco (chiavi = id o date): le prime tre voci bastano.
    const elenco = chiavi.length > 6 && chiavi.every((k) => /^\d+$/.test(k) || DATA_ORA.test(k));
    const viste = elenco ? chiavi.slice(0, 3) : chiavi.slice(0, 60);
    const o = Object.fromEntries(viste.map((k) => [/^\d{4,}$/.test(k) ? k.replace(/\d/g, "9") : k, forma(x[k], livello + 1)]));
    if (viste.length < chiavi.length) o["…"] = `in tutto ${chiavi.length} chiavi`;
    return o;
  }
  return maschera(x);
}

/** Tutti i nodi a un percorso con «*» («dati.sedi.*.risorse.*.tslots.*»). */
function nodi(x, passi) {
  if (!passi.length) return [x];
  if (x == null || typeof x !== "object") return [];
  const [p, ...resto] = passi;
  return (p === "*" ? Object.values(x) : [x[p]]).flatMap((y) => nodi(y, resto));
}
/** Di tanti oggetti uguali: ogni chiave, in quanti c'è e quali valori (mascherati) prende. Dice cosa distingue un'ora dall'altra. */
function riassunto(elenco) {
  const chiavi = new Map();
  for (const o of elenco) {
    if (!o || typeof o !== "object") continue;
    for (const [k, v] of Object.entries(o)) {
      const c = chiavi.get(k) || chiavi.set(k, { n: 0, valori: new Map() }).get(k);
      c.n++;
      const forma1 = JSON.stringify(v && typeof v === "object" ? (Array.isArray(v) ? (v.length ? [`${v.length} voci`, forma(v[0], 5)] : []) : forma(v, 5)) : maschera(v));
      c.valori.set(forma1, (c.valori.get(forma1) || 0) + 1);
    }
  }
  return [`${elenco.length} oggetti`, ...[...chiavi].map(([k, c]) => {
    const v = [...c.valori].sort((a, b) => b[1] - a[1]);
    return `  ${k} (${c.n}): ${v.slice(0, 8).map(([f, n]) => `${f.slice(0, 700)} ×${n}`).join(" | ")}${v.length > 8 ? ` | … ${v.length} valori` : ""}`;
  })].join("\n");
}

// ───────────── Struttura di una pagina ─────────────
const attr = (tag, nome) => new RegExp(`\\s${nome}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? null;
const PRENOTA = /prenot|booking|slot|camp[oi]|court|calend|orari|planning|grigli|tabell|dispon|risors|timeline|sched/i;
const unici = (a) => [...new Set(a)];

/** L'indirizzo senza i valori che non servono: restano `option`, `view`, `task`, `layout`, `format`, `Itemid`, le date. */
function indirizzo(href, base) {
  let u;
  try { u = new URL(href.replace(/&amp;/g, "&"), base); } catch (e) { return null; }
  const fuori = u.origin !== new URL(base).origin;
  const q = [...u.searchParams].map(([k, v]) => `${k}=${/^(option|view|task|layout|format|tmpl|controller|Itemid)$/.test(k) || DATA_ORA.test(v) ? v : maschera(v)}`).join("&");
  return `${fuori ? u.origin : ""}${u.pathname.replace(/\d{3,}/g, "999")}${q ? `?${q}` : ""}`;
}

function strutturaHtml(html, { base = "https://x.wansport.com/", breve = false } = {}) {
  const righe = [];
  const titolo = /<title>([^<]*)<\/title>/i.exec(html)?.[1];
  // Del titolo solo il primo pezzo: dopo il trattino c'è il nome del circolo.
  if (titolo && !breve) righe.push(`titolo: ${senzaNomi(titolo.split(/\s[–|-]\s/)[0].trim()).slice(0, 60)}`);
  // Link: l'indirizzo e, se è corto e senza cifre (una voce di menu, non un nome in una griglia), il testo.
  const link = new Map();
  let esterni = 0;
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attr(`<a ${m[1]}>`, "href");
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) continue;
    const i = indirizzo(href, base);
    if (!i) continue;
    if (/^https?:/.test(i)) { esterni++; continue; } // verso altri siti: non servono, e dicono quale circolo è
    const testo = m[2].replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const voce = testo && testo.split(" ").length <= 4 && !/\d/.test(testo) && !/[?&](id|uid|user|cid)=/.test(href) ? senzaNomi(testo) : "";
    const classe = attr(`<a ${m[1]}>`, "class");
    if (!link.has(i) || (voce && !link.get(i).voce)) link.set(i, { voce, classe: classe && PRENOTA.test(classe) ? classe : "", n: (link.get(i)?.n || 0) + 1 });
    else link.get(i).n++;
  }
  const elenco = [...link].slice(0, breve ? 8 : 120).map(([i, x]) => `  ${i}${x.voce ? `  «${x.voce}»` : ""}${x.classe ? `  .${x.classe}` : ""}${x.n > 1 ? `  ×${x.n}` : ""}`);
  if (elenco.length) righe.push(`link (${link.size}${esterni ? `, più ${esterni} verso altri siti` : ""}):`, ...elenco);
  // Moduli: dove vanno e come si chiamano i campi (i valori solo dei campi nascosti di comando).
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const campi = [...m[2].matchAll(/<(input|select|textarea|button)\b[^>]*>/gi)].map(([tag, tipo]) => {
      const nome = attr(tag, "name");
      if (!nome) return null;
      const valore = attr(tag, "value");
      const mostra = /^(option|task|view|layout|format|controller)$/.test(nome) ? `=${valore}` : /^[0-9a-f]{32}$/.test(nome) ? "" : valore && DATA_ORA.test(valore) ? `=${valore}` : "";
      return `${/^[0-9a-f]{32}$/.test(nome) ? "<gettone>" : nome}${mostra}${tipo.toLowerCase() === "input" ? `:${attr(tag, "type") || "text"}` : `:${tipo.toLowerCase()}`}`;
    }).filter(Boolean);
    righe.push(`modulo id=${attr(`<f ${m[1]}>`, "id") || "-"} azione=${indirizzo(attr(`<f ${m[1]}>`, "action") || "", base) || "-"} metodo=${attr(`<f ${m[1]}>`, "method") || "get"}: ${unici(campi).join(", ").slice(0, 700)}`);
  }
  // Elementi che sembrano la griglia delle prenotazioni: classi e nomi degli attributi data-, con i valori mascherati.
  const griglia = new Map();
  for (const m of html.matchAll(/<([a-z0-9]+)\b([^>]*)>/gi)) {
    const classe = attr(`<x ${m[2]}>`, "class") || "";
    const idEl = attr(`<x ${m[2]}>`, "id") || "";
    const dati = [...m[2].matchAll(/\s(data-[a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi)];
    if (!dati.length && !PRENOTA.test(classe) && !PRENOTA.test(idEl)) continue;
    const chiave = `${m[1].toLowerCase()}${idEl ? `#${idEl.replace(/\d{2,}/g, "9")}` : ""}${classe ? `.${classe.trim().split(/\s+/).slice(0, 6).join(".")}` : ""} [${dati.map((d) => d[1]).join(" ")}]`;
    const g = griglia.get(chiave) || { n: 0, esempio: dati.map((d) => `${d[1]}="${maschera(d[2])}"`).join(" ") };
    g.n++;
    griglia.set(chiave, g);
  }
  const g = [...griglia].sort((a, b) => b[1].n - a[1].n).slice(0, breve ? 12 : 70).map(([k, v]) => `  ${k} ×${v.n}${v.esempio ? `  es. ${v.esempio.slice(0, 260)}` : ""}`);
  if (g.length) righe.push(`elementi (${griglia.size} tipi):`, ...g);
  if (breve) return righe.join(" | ").slice(0, 1500);
  // Script: i file, e nei pezzi scritti nella pagina i comandi e gli oggetti di configurazione.
  const src = unici([...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => indirizzo(m[1].replace(/\?v\d+$/, ""), base))).filter(Boolean);
  if (src.length) righe.push(`script (${src.length}):`, ...src.map((s) => `  ${s}`));
  const dentro = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
  const comandi = unici([...dentro.matchAll(/\b(option|task|view|controller|layout)\s*[:=]\s*["']([\w.]+)["']/g)].map((m) => `${m[1]}=${m[2]}`));
  if (comandi.length) righe.push(`comandi negli script della pagina: ${comandi.join(", ")}`);
  const chiamate = unici([...dentro.matchAll(/\b(load\w*App|new\s+Ws\w+|Ws\w+\.\w+)\s*\(/g)].map((m) => m[1].replace(/\s+/g, " ")));
  if (chiamate.length) righe.push(`chiamate negli script della pagina: ${chiamate.slice(0, 40).join(", ")}`);
  for (const m of dentro.matchAll(/\b([A-Za-z_$][\w$.]*)\s*=\s*(\{[\s\S]{20,6000}?\})\s*;/g)) {
    let o = null;
    try { o = JSON.parse(m[2]); } catch (e) { continue; }
    righe.push(`oggetto ${m[1]}: ${JSON.stringify(forma(o)).slice(0, 1800)}`);
  }
  return righe.join("\n");
}

/** Nei file JavaScript: ogni comando (`task:"…"`) col codice attorno. È codice del sito, uguale per tutti. */
function comandiJs(js) {
  const visti = new Map();
  for (const m of js.matchAll(/task\s*[:=]\s*["']([\w.]+)["']/g)) {
    if (visti.has(m[1])) continue;
    visti.set(m[1], js.slice(Math.max(0, m.index - 260), m.index + 420).replace(/\s+/g, " "));
  }
  return visti;
}

// La struttura di una pagina salvata (per provare lo strumento senza entrare): --pagina file.html
if (process.argv[2] === "--pagina") {
  console.log(strutturaHtml(readFileSync(process.argv[3], "utf8")));
  process.exit(0);
}

// ───────────── Giro ─────────────
const out = [];
const scrivi = (...r) => out.push(...r);
const fine = (codice = 0) => { process.stdout.write(`${out.join("\n")}\n`); process.exit(codice); };

const sito = process.env.WANSPORT_SITO || "";
if (!sito || !utente || !process.env.WANSPORT_PASSWORD) {
  scrivi("Mancano WANSPORT_SITO, WANSPORT_UTENTE o WANSPORT_PASSWORD: niente da esplorare.");
  fine(0);
}

let s;
try {
  s = await accedi({ sito, utente, password: process.env.WANSPORT_PASSWORD });
} catch (e) {
  scrivi(`== accesso == NON riuscito: ${e instanceof WansportError ? `${e.codice}: ${e.message}` : String(e.message || e)}`);
  fine(0);
}
scrivi(`== accesso == riuscito, gettone ${s.gettone ? "trovato" : "NON trovato"}, ${s.jar.quanti()} cookie`);

const base = `${s.sito}/`;
const pubblica = await chiedi({ sito: s.sito, jar: (await import("../src/tennis/wansport.js")).barattolo() }, "/start").catch(() => ({ testo: "" }));
const scriptPubblici = new Set([...pubblica.testo.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1].replace(/\?.*$/, "")));

// La pagina dopo l'accesso è quasi tutta modelli (un'app a pagina sola): va in fondo, accorciata. In cima i comandi.
const inFondo = ["", "== pagina dopo l'accesso ==", strutturaHtml(s.pagina, { base }).slice(0, 7000)];

// Le altre pagine del sito raggiungibili da qui: solo letture (niente comandi, niente uscita).
const daVedere = [];
const scriptVisti = new Map();
function raccogli(html) {
  for (const m of html.matchAll(/<a\b[^>]*\bhref=["']([^"'#]+)["']/gi)) {
    let u;
    try { u = new URL(m[1].replace(/&amp;/g, "&"), base); } catch (e) { continue; }
    if (u.origin !== new URL(base).origin || /logout|task=|\.(png|jpe?g|pdf|css|js|ico)$/i.test(u.href) || /^\/(en-|fr-|de-|es-|manager)/.test(u.pathname)) continue;
    const chiave = u.pathname + u.search;
    if (!daVedere.includes(chiave)) daVedere.push(chiave);
  }
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
    const pulito = m[1].replace(/\?.*$/, "");
    let u;
    try { u = new URL(pulito, base); } catch (e) { continue; }
    if (u.origin === new URL(base).origin && !scriptPubblici.has(pulito) && !/jquery|bootstrap|fontawesome|sweetalert|toastr|lightgallery|select2|moment|spinner|autoNumeric/i.test(pulito)) scriptVisti.set(u.pathname, m[1]);
  }
}
raccogli(s.pagina);
// Prima le pagine che parlano di prenotazioni.
daVedere.sort((a, b) => Number(PRENOTA.test(b)) - Number(PRENOTA.test(a)));
let viste = 0;
for (const p of daVedere) {
  if (viste >= MAX_PAGINE) { inFondo.push("", `(altre ${daVedere.length - viste} pagine non aperte)`); break; }
  if (p === "/" || p === "/index.php" || p === "/start") continue;
  viste++;
  try {
    const r = await chiedi(s, p);
    inFondo.push("", `== pagina ${indirizzo(p, base)} == ${r.status} → ${indirizzo(r.url, base)}`, /html/.test(r.tipo) ? strutturaHtml(r.testo, { base }).slice(0, 2500) : `(${r.tipo}, ${r.testo.length} caratteri)`);
    if (/html/.test(r.tipo)) raccogli(r.testo);
  } catch (e) { inFondo.push("", `== pagina ${indirizzo(p, base)} == errore: ${String(e.message || e).slice(0, 120)}`); }
}

// Gli script che il sito carica solo da dentro: i comandi che usano.
scrivi("", `== script visti solo dopo l'accesso: ${scriptVisti.size} ==`);
let letti = 0;
const testiScript = new Map(); // per «cerca» nel file delle richieste
const contesti = [];
const LEGGE = /planning|disponib|tslot|slot|risors|calendar|orari|campi|sport|get|load|lista|elenco/i;
const SCRIVE = /prenota(?!zioni)|salva|elimina|cancella|disdi|paga|acquist|delete|save|remove|update|insert|upload|set[A-Z]|aggiungi|rimuovi|conferm|invia/;
for (const [percorso, src] of scriptVisti) {
  if (letti >= MAX_SCRIPT) { scrivi(`(altri ${scriptVisti.size - letti} script non letti)`); break; }
  letti++;
  try {
    const r = await chiedi(s, src);
    testiScript.set(percorso, r.testo);
    const c = comandiJs(r.testo);
    // Prima tutti i nomi (pochi caratteri), poi il codice attorno solo a quelli che leggono campi, orari, disponibilità.
    scrivi("", `-- ${percorso} (${r.testo.length} caratteri, ${c.size} comandi)`, `  ${[...c.keys()].join(", ")}`);
    for (const [task, attorno] of c) if (LEGGE.test(task) && !SCRIVE.test(task)) contesti.push(`  ${task} [${percorso.split("/").pop()}]: ${attorno.slice(0, 620)}`);
  } catch (e) { scrivi(`-- ${percorso}: errore ${String(e.message || e).slice(0, 100)}`); }
}
scrivi("", `== comandi che leggono (${contesti.length}, i primi 40) ==`, ...contesti.slice(0, 40), ...inFondo);

// Dal secondo giro: richieste scelte a mano, di sola lettura.
const iRichieste = process.argv.indexOf("--richieste");
if (iRichieste > 0) {
  // Il file: un elenco di richieste, o { cerca: [testi da trovare negli script, col codice attorno], richieste: [...] }.
  let richieste = [];
  let cerca = [];
  try {
    const f = JSON.parse(readFileSync(process.argv[iRichieste + 1], "utf8"));
    richieste = Array.isArray(f) ? f : f.richieste || [];
    cerca = Array.isArray(f) ? [] : f.cerca || [];
    if (!Array.isArray(f) && f.solo) out.splice(1); // solo cerca e richieste: il rapporto generale è già stato letto
  } catch (e) { scrivi("", `(richieste non leggibili: ${e.message})`); }
  // Codice del sito (uguale per tutti, nessun dato): dove compare ciascun testo, col codice attorno. «testo|N» = le prime N volte.
  for (const voce of cerca) {
    const [ago, quante = "2", prima = "250", dopo = "1300"] = String(voce).split("|"); // «testo|volte|caratteri prima|dopo»
    let trovati = 0;
    for (const [percorso, js] of testiScript) {
      for (let i = js.indexOf(ago); i >= 0 && trovati < Number(quante); i = js.indexOf(ago, i + ago.length)) {
        trovati++;
        scrivi("", `== cerca «${ago}» [${percorso.split("/").pop()} @${i}] ==`, js.slice(Math.max(0, i - Number(prima)), i + Number(dopo)).replace(/\s+/g, " "));
      }
    }
    if (!trovati) scrivi("", `== cerca «${ago}» == non trovato`);
  }
  const oggi = new Date();
  const giorno = (n) => new Date(oggi.getTime() + n * 864e5).toISOString().slice(0, 10);
  const conDate = (x) => JSON.parse(JSON.stringify(x).replace(/\{oggi([+-]\d+)?\}/g, (_, n) => giorno(Number(n || 0))).replace(/\{oggi_it([+-]\d+)?\}/g, (_, n) => giorno(Number(n || 0)).split("-").reverse().join("/")));
  for (const grezza of richieste) {
    const r = conDate(grezza);
    if (/prenota(?!zioni)|salva|elimina|cancella|disdi|paga|acquist|delete|save|book(?!ing)|remove|update|insert/i.test(JSON.stringify([r.percorso, r.dati && r.dati.task]))) { scrivi("", `== ${r.nota || r.percorso} == saltata: non è una lettura`); continue; }
    try {
      const gettone = s.gettone || gettoneDi(s.pagina);
      const risposta = await chiedi(s, r.percorso, { dati: r.dati ? { ...r.dati, ...(gettone ? { [gettone]: "1" } : {}) } : null, intestazioni: { "X-Requested-With": "XMLHttpRequest" } });
      let corpo;
      // «dentro»: solo un ramo della risposta («dati.sedi.0.risorse.0.tslots»); «quanti»: elementi mostrati per elenco.
      try {
        let ramo = JSON.parse(risposta.testo);
        for (const passo of String(r.dentro || "").split(".").filter(Boolean)) ramo = ramo?.[passo];
        QUANTI = r.quanti || 3;
        // «riassunto»: percorsi con «*»; di tutti gli oggetti trovati, le chiavi e i valori che prendono.
        // «liberi»: le ore libere come le calcola l'app (campiLiberi), coi nomi dei campi mascherati.
        corpo = r.liberi
          ? campiLiberi(ramo.dati, { durata: r.durata || 60 }).map((c) => `${c.id} ${maschera(c.nome)}${c.prenotabile ? "" : " (non prenotabile)"}: ${c.liberi.join(" ") || "niente"}`).join("\n")
          : r.riassunto
          ? [].concat(r.riassunto).map((q) => `${q}: ${riassunto(nodi(ramo, q.split(".")))}`).join("\n")
          : `JSON${r.dentro ? ` (${r.dentro})` : ""}: ${JSON.stringify(forma(ramo), null, 1)}`;
        QUANTI = 3;
      }
      catch (e) { corpo = /<[a-z]/i.test(risposta.testo) ? strutturaHtml(risposta.testo, { base }) : `testo: ${maschera(risposta.testo.slice(0, 300))}`; }
      scrivi("", `== ${r.nota || ""} ${indirizzo(r.percorso, base)}${r.dati ? ` POST ${Object.keys(r.dati).join(",")}` : ""} == ${risposta.status} ${risposta.tipo} ${risposta.testo.length} caratteri`, corpo.slice(0, r.lungo ? 30000 : 9000));
    } catch (e) { scrivi("", `== ${r.nota || r.percorso} == errore: ${String(e.message || e).slice(0, 160)}`); }
  }
}
fine(0);
