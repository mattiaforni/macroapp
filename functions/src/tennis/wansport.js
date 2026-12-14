// Wansport (14/12): il sito su cui il circolo tiene le prenotazioni dei campi (un sito per circolo,
// https://<circolo>.wansport.com). Non ha API pubbliche: le disponibilità si vedono solo dopo l'accesso, quindi qui si
// entra come fa il browser, con l'account della persona (modulo di accesso di Joomla: cookie di sessione, campo
// nascosto anti-falsificazione, POST di `user.login`), e poi si leggono le stesse pagine che legge il sito.
// Niente dipendenze: `fetch` di Node, i reindirizzamenti seguiti a mano per tenere i cookie.
//
// Fatto: accesso (`accedi`) e richieste con la sessione (`chiedi`). La lettura dei campi liberi arriva quando si sa
// come il sito la chiede (functions/strumenti/wansport-esplora.mjs, flusso «Wansport»).

const AGENTE = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const SITO = /^https:\/\/[a-z0-9-]+\.wansport\.com$/;
const MAX_SALTI = 6;

export class WansportError extends Error {
  /** codice: "sito" | "rete" | "modulo" | "credenziali" */
  constructor(msg, codice) { super(msg); this.codice = codice; }
}

/** L'indirizzo del circolo, ripulito: solo https://<circolo>.wansport.com (niente altri host: lo scrive la persona). */
export function sitoValido(s) {
  const m = /^(https:\/\/[a-z0-9-]+\.wansport\.com)(\/.*)?$/i.exec(String(s || "").trim());
  return m ? m[1].toLowerCase() : "";
}

/** I cookie della sessione: `prendi(risposta)` li aggiorna, `testo()` è l'intestazione Cookie. */
export function barattolo() {
  const cookie = new Map();
  return {
    prendi(res) {
      for (const riga of res.headers.getSetCookie?.() || []) {
        const m = /^([^=;\s]+)=([^;]*)/.exec(riga);
        if (m) cookie.set(m[1], m[2]);
      }
    },
    testo: () => [...cookie].map(([k, v]) => `${k}=${v}`).join("; "),
    quanti: () => cookie.size,
  };
}

/**
 * Una richiesta al sito con la sessione, seguendo i reindirizzamenti (che dopo un POST diventano GET, come nel
 * browser). `dati`: campi di un modulo (→ POST urlencoded). Ritorna { status, url, testo, tipo }.
 */
export async function chiedi(sessione, percorso, { dati = null, intestazioni = {}, fetch = globalThis.fetch } = {}) {
  let url = new URL(percorso, `${sessione.sito}/`).href;
  let corpo = dati ? new URLSearchParams(dati).toString() : null;
  for (let salto = 0; salto <= MAX_SALTI; salto++) {
    if (!url.startsWith(`${sessione.sito}/`)) throw new WansportError("Il sito rimanda altrove", "sito");
    let res;
    try {
      res = await fetch(url, {
        method: corpo ? "POST" : "GET", redirect: "manual", body: corpo || undefined, signal: AbortSignal.timeout(20000),
        headers: { "User-Agent": AGENTE, "Accept-Language": "it-IT,it;q=0.9", ...(sessione.jar.quanti() ? { Cookie: sessione.jar.testo() } : {}),
          ...(corpo ? { "Content-Type": "application/x-www-form-urlencoded" } : {}), ...intestazioni },
      });
    } catch (e) { throw new WansportError(`Il sito non risponde (${String(e.message || e).slice(0, 80)})`, "rete"); }
    sessione.jar.prendi(res);
    const verso = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && verso) { url = new URL(verso, url).href; corpo = null; continue; }
    return { status: res.status, url, testo: await res.text(), tipo: res.headers.get("content-type") || "" };
  }
  throw new WansportError("Troppi reindirizzamenti", "sito");
}

const attributo = (tag, nome) => new RegExp(`\\s${nome}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ?? null;

/** I campi del modulo di accesso nella pagina: { azione, campi nascosti (anche il gettone, nome di 32 cifre esadecimali) } o null. */
export function moduloAccesso(html) {
  const m = /<form\b[^>]*\bid="signin-form_id"[^>]*>([\s\S]*?)<\/form>/i.exec(html) || /<form\b[^>]*>((?:(?!<\/form>)[\s\S])*?name="task"\s+value="user\.login"[\s\S]*?)<\/form>/i.exec(html);
  if (!m) return null;
  const campi = {};
  for (const [tag] of m[1].matchAll(/<input\b[^>]*>/gi)) {
    if ((attributo(tag, "type") || "").toLowerCase() !== "hidden") continue;
    const nome = attributo(tag, "name");
    if (nome) campi[nome] = attributo(tag, "value") ?? "";
  }
  return { azione: attributo(m[0].slice(0, m[0].indexOf(">") + 1), "action") || "/", campi };
}

/** La pagina è quella di chi è entrato: non c'è più il modulo di accesso. */
export const dentro = (html) => !/id="signin-form_id"|name="task"\s+value="user\.login"/i.test(html);

/**
 * Entra nel sito del circolo. → sessione { sito, jar, pagina (la prima pagina dopo l'accesso), gettone (il nome del
 * campo anti-falsificazione, da rimandare nei POST) }. Errore `credenziali` se il sito non lascia entrare.
 */
export async function accedi({ sito, utente, password, fetch = globalThis.fetch }) {
  const base = sitoValido(sito);
  if (!base || !SITO.test(base)) throw new WansportError("Indirizzo del circolo non valido: https://<circolo>.wansport.com", "sito");
  if (!String(utente || "").trim() || !password) throw new WansportError("Mancano utente o password", "credenziali");
  const sessione = { sito: base, jar: barattolo(), pagina: "", gettone: "" };
  const prima = await chiedi(sessione, "/start", { fetch });
  if (prima.status !== 200) throw new WansportError(`Il sito risponde ${prima.status}`, "rete");
  const modulo = moduloAccesso(prima.testo);
  if (!modulo) {
    if (!dentro(prima.testo)) throw new WansportError("Modulo di accesso non riconosciuto", "modulo");
    throw new WansportError("La pagina di accesso non è quella attesa", "modulo");
  }
  const dopo = await chiedi(sessione, modulo.azione, { fetch, dati: { ...modulo.campi, username: String(utente).trim(), password: String(password), remember: "yes" } });
  if (dopo.status !== 200) throw new WansportError(`L'accesso risponde ${dopo.status}`, "rete");
  if (!dentro(dopo.testo)) throw new WansportError("Il sito non riconosce utente o password", "credenziali");
  sessione.pagina = dopo.testo;
  sessione.gettone = gettoneDi(dopo.testo) || Object.keys(modulo.campi).find((k) => /^[0-9a-f]{32}$/.test(k)) || "";
  return sessione;
}

/** Il nome del campo anti-falsificazione della pagina (`input#jFormToken`, o un campo nascosto di 32 cifre con valore 1). */
export function gettoneDi(html) {
  const j = /<input\b[^>]*\bid="jFormToken"[^>]*>/i.exec(html);
  if (j && attributo(j[0], "value")) return attributo(j[0], "value");
  return /<input\b[^>]*\bname="([0-9a-f]{32})"[^>]*\bvalue="1"/i.exec(html)?.[1] || "";
}
