// Tennis (14/12, richiesta di Mattia): le persone con cui gioca e gli inviti a giocare, con i messaggi per WhatsApp
// già scritti. Nel menu si chiama «Partite». Due schede in alto, a parole: «Agenda» e «Giocatori».
//
// «Voglio giocare» (il +): gli orari dei prossimi giorni tra cui scegliere — le abitudini della persona, giorno per
// giorno, con quelli già presi da un impegno del calendario segnati —, chi invitare (in cima chi non senti da più
// tempo) e il messaggio, uno a caso tra gli inviti della persona, che si scrive dagli orari scelti e si può correggere.
// Giorno e ora, «un giorno alla volta» (scelta di Mattia del 15/12 tra due modi; la prima versione, tutte le ore di
// tutti i giorni come numeri, «non si capiva»): la striscia dei sette giorni, poi le ore di quello aperto, scritte
// come ore. Per alleggerire (15/12, «il flusso è un po' pesante»): le persone dell'ultima volta sono già scelte, la
// durata sta in una riga, e il pulsante in basso scrive subito alla prima persona, senza un «Prepara» in mezzo.
// Poi, nel foglio della partita, un tocco per persona: «Scrivi a Luca» apre WhatsApp sulla sua chat col messaggio
// pronto (wa.me: l'invio lo fa sempre la persona, WhatsApp non lascia mandare da soli dal proprio numero). Le risposte
// si segnano con «Disponibile» o «No» (parole con l'icona), e si cambiano con «Cambia risposta»; al sì la partita è fissata,
// finisce in calendario e restano da mandare la conferma a chi gioca e un «ho già trovato» agli altri.
// Telegram (16/12, richiesta di Mattia): a un giocatore si può scrivere su Telegram invece che su WhatsApp (lo dice la
// sua scheda); con Telegram collegato (riga «Telegram» in Agenda: chiavi, numero, codice) il server legge cosa ha
// risposto all'invito e qui compare la sua frase, con «Disponibile» o «No» già indicato: la risposta la segni tu.
// Tutto privato di chi lo scrive. Regole, frasi e testi in core/tennis.js.
import { el, icon, toast, fascia, vuoto, fab, colonnaGiorno, attesa, contesto, isoGiorno, nomeProprio, quanti } from "../../core/ui.js";
import { doc, getDoc, updateDoc } from "https://www.gstatic.com/firebasejs/11.3.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.3.0/firebase-functions.js";
import { db, functions } from "../../core/firebase.js";
import { session } from "../../core/auth.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { openSheet as apriFoglio, campo } from "../../components/sheet.js";
import { persone as personeRubrica } from "../../core/rubrica.js";
import { cercaContatti, caricaContatti, suContatti } from "../../core/contatti-google.js";
import { statoGoogle } from "../../core/google.js";
import { eventiNoti, leggiEventi, scriviEventi, creaEvento, eliminaEvento, calendariNoti } from "../../core/calendario.js";
import {
  DURATE, ORE_POSSIBILI, SETTIMANA, nomeGiorno, abitudini, abitudiniInFrase, chiave, inizioDi, proponibile, giorniProposti, giornoEsteso,
  orariInFrase, orarioInFrase, orarioBreve, oraInFrase, durataInFrase, unInvito, testoInvito, testoConferma, testoTrovato, perNome, campiPer, prossimiCampi,
  linkWhatsApp, quandoPartita, passata, STATI, invitiInFrase, sottoGiocatore, perInvito,
  linkPer, canaleDi, suTelegram, nomeUtenteTelegram, rispostaLetta,
} from "../../core/tennis.js";

// Veste «Tessere» (16/12, scelta di Mattia per Partite tra tre: «troppo nero, non capisco cosa posso toccare»): ciò che
// si tocca è un blocco, le intestazioni sono etichette colorate. La pagina porta la classe `veste-tessere`, i fogli un segno
// nascosto (`.tessere-segno`) che lo stile riconosce.
const openSheet = (o) => apriFoglio({ ...o, body: [el("i.tessere-segno", { hidden: true }), ...[].concat(o.body)] });

export const id = "tennis";
export const title = "Partite"; // non «Tennis»: nel menu c'è già il progetto delle lezioni, che di solito si chiama così
export const nav = false; // dal menu a sinistra; chi vuole la mette nella barra in basso
const navIcon = "racchetta";
export { navIcon as icon };

const GIOCATORI = "tennis_players";
const PARTITE = "tennis_matches";
const CHIAVE_SCHEDA = "macroapp.tennis.scheda";
const leggi = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const scrivi = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

// La pagina aperta dice ai fogli chi c'è: giocatori, partite e abitudini come sono adesso.
let stato = { giocatori: [], partite: [], prefs: abitudini(null) };

async function leggiAbitudini() {
  const snap = await getDoc(doc(db, "users", session.user.uid));
  return abitudini(snap.exists() ? snap.data().tennis : null);
}

/** Salva abitudini e testi (tutto `users.tennis`): → true se è andata. */
async function salvaAbitudini(nuove) {
  try { await updateDoc(doc(db, "users", session.user.uid), { tennis: nuove }); }
  catch (e) { console.warn("tennis: abitudini", e); toast("Non sono riuscito a salvare: riprova"); return false; }
  stato.prefs = nuove;
  return true;
}

// ───────────── Campi del circolo ─────────────

// I campi liberi li legge il server dal sito del circolo, con l'account dato una volta (function `campi`: solo letture).
const campiFn = httpsCallable(functions, "campi", { timeout: 70000 }); // la function ha 60 s
// Ciò che è stato letto, per giorno e durata: vale cinque minuti (un campo si libera o si prende in fretta).
const campiLetti = new Map();
const CAMPI_VALGONO = 5 * 60e3;
const campiDi = (giorno, durata) => { const x = campiLetti.get(`${giorno}|${durata}`); return x && Date.now() - x.quando < CAMPI_VALGONO ? x.campi : undefined; };
/** Legge i campi liberi dei giorni che mancano. → true se ha letto qualcosa di nuovo. Lancia l'errore della function. */
async function leggiCampi(giorni, durata) {
  const mancano = giorni.filter((g) => campiDi(g, durata) === undefined);
  if (!mancano.length) return false;
  const { data } = await campiFn({ azione: "liberi", giorni: mancano, durata });
  for (const g of mancano) campiLetti.set(`${g}|${durata}`, { campi: data.giorni?.[g] ?? null, quando: Date.now() });
  return true;
}
const erroreCampi = (e) => (e?.details?.motivo === "credenziali" ? "il sito del circolo non riconosce più utente e password"
  : e?.details?.motivo === "collegamento" ? "il circolo non è collegato" : "il sito del circolo non risponde");

/**
 * Il sito del circolo (15/12): si collega una volta con indirizzo, utente e password — li tiene il server, l'app non
 * li rilegge — e da lì «Voglio giocare» sa a che ora c'è un campo. Da collegato: quali campi contano, e «Scollega».
 */
function apriCircolo(onFatto) {
  const c = stato.prefs.circolo;
  if (!c) {
    const sito = el("input", { type: "url", inputmode: "url", value: /wansport\.com/.test(stato.prefs.sito) ? stato.prefs.sito : "", placeholder: "https://ilcircolo.wansport.com", autocomplete: "off", autocapitalize: "none" });
    const utente = el("input", { type: "text", inputmode: "email", placeholder: "Come entri nel sito", autocomplete: "username", autocapitalize: "none" });
    const password = el("input", { type: "password", autocomplete: "current-password" });
    return openSheet({
      title: "Il circolo",
      body: [
        el("p.meta", { style: "margin:14px 0 4px" }, "Con il tuo accesso al sito dove prenoti, l'app legge i campi liberi e te li mostra quando scegli l'ora. Legge soltanto: non prenota e non cambia niente."),
        campo("Sito del circolo", sito), campo("Utente", utente), campo("Password", password),
      ],
      confirmLabel: "Collega",
      onConfirm: async () => {
        for (const x of [sito, utente, password]) if (!x.value.trim()) { x.focus(); return false; }
        try { await campiFn({ azione: "collega", sito: sito.value.trim(), utente: utente.value.trim(), password: password.value }); }
        catch (e) {
          console.warn("tennis: circolo", e);
          const m = e?.details?.motivo;
          toast(m === "credenziali" ? "Il sito non riconosce utente o password" : m === "sito" ? "L'indirizzo è quello del circolo: https://….wansport.com" : "Il sito del circolo non risponde: riprova");
          (m === "sito" ? sito : m === "credenziali" ? password : sito).focus();
          return false;
        }
        if (!(await salvaAbitudini(abitudini({ ...stato.prefs, sito: stato.prefs.sito || sito.value.trim(), circolo: { utente: utente.value.trim(), esclusi: [] } })))) return false;
        onFatto?.();
        toast("Circolo collegato");
        // Subito i campi, per dire quali contano.
        setTimeout(() => apriCircolo(onFatto), 0);
      },
    });
  }
  const esclusi = new Set(c.esclusi);
  const domani = isoGiorno(new Date(Date.now() + 864e5));
  const elenco = el("div", {}, el("p.meta", { style: "padding:10px 0" }, "Leggo i campi…"));
  function disegna() {
    const campi = campiDi(domani, 60);
    if (!campi) return;
    elenco.replaceChildren(...campi.map((x) => el("div.riga", { "data-campo": x.id, class: esclusi.has(x.id) ? "" : "tennis__scelto", onclick: () => { if (esclusi.has(x.id)) esclusi.delete(x.id); else esclusi.add(x.id); disegna(); } },
      el("div.testo", {}, el("b", {}, x.nome)),
      el("button.spunta", { type: "button", class: esclusi.has(x.id) ? "" : "on", "aria-label": esclusi.has(x.id) ? `Considera ${x.nome}` : `Non considerare ${x.nome}`, "aria-pressed": esclusi.has(x.id) ? "false" : "true" },
        esclusi.has(x.id) ? null : icon("spunta")))));
  }
  const sheet = openSheet({
    title: "Il circolo",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, `Collegato come ${c.utente}. L'app legge i campi liberi quando scegli l'ora; non prenota.`),
      fascia("Campi da considerare"),
      elenco,
      el("div.foglio__piede", {},
        el("button.btn", { type: "button", "data-scollega": "", onclick: async () => {
          try { await campiFn({ azione: "scollega" }); } catch (e) { console.warn("tennis: circolo", e); toast("Non sono riuscito a scollegare: riprova"); return; }
          campiLetti.clear();
          if (!(await salvaAbitudini(abitudini({ ...stato.prefs, circolo: null })))) return;
          sheet.close(); onFatto?.(); toast("Circolo scollegato");
        } }, "Scollega")),
    ],
    onConfirm: async () => {
      if (!(await salvaAbitudini(abitudini({ ...stato.prefs, circolo: { utente: c.utente, esclusi: [...esclusi] } })))) return false;
      onFatto?.();
    },
  });
  leggiCampi([domani], 60).then(() => { if (sheet.aperto()) disegna(); })
    .catch((e) => { console.warn("tennis: campi", e); if (sheet.aperto()) elenco.replaceChildren(el("p.meta", { style: "padding:10px 0" }, `Campi non letti: ${erroreCampi(e)}.`)); });
  disegna();
  return sheet;
}

// ───────────── Telegram ─────────────

// L'account di Telegram lo tiene il server (function `telegram`: chiavi, sessione); all'app resta `prefs.telegram`.
const telegramFn = httpsCallable(functions, "telegram", { timeout: 130000 }); // la function ha 120 s
const telegramAttivo = () => !!stato.prefs.telegram && !stato.prefs.telegram.scaduta;
// Il foglio della partita aperto, per portargli le risposte che arrivano mentre lo guardi.
let partitaAperta = null;
let lettoTelegram = 0;
/**
 * Chiede al server di leggere adesso le risposte (il giro passa ogni cinque minuti): al più una volta al minuto.
 * Ciò che trova arriva da sé sulla partita (`lette`). Una sessione che non vale più si segna qui.
 */
function leggiTelegram() {
  if (!telegramAttivo() || Date.now() - lettoTelegram < 60e3) return;
  lettoTelegram = Date.now();
  telegramFn({ azione: "leggi" }).catch((e) => {
    console.warn("tennis: telegram", e?.details?.motivo || e);
    if (e?.details?.motivo === "sessione" && stato.prefs.telegram) { stato.prefs = { ...stato.prefs, telegram: { ...stato.prefs.telegram, scaduta: true } }; partitaAperta?.ridisegna(); }
  });
}
const erroreTelegram = (e) => ({
  chiavi: "Telegram non riconosce api_id e api_hash: ricontrollali su my.telegram.org",
  telefono: "Telegram non riconosce il numero: scrivilo col prefisso (+39…)",
  codice: "Codice sbagliato o scaduto",
  password: "Password sbagliata",
  attesa: `Telegram chiede di aspettare${e?.details?.secondi ? ` ${Math.ceil(e.details.secondi / 60)} minuti` : ""} prima di riprovare`,
  sessione: "Telegram non è più collegato: ricollegalo",
}[e?.details?.motivo] || "Telegram non risponde: riprova");

/**
 * Telegram (16/12): si collega una volta — le chiavi dell'app di Telegram (api_id e api_hash, da my.telegram.org), il
 * numero, il codice che arriva su Telegram e, se c'è, la password dei due passaggi — e da lì il server legge le
 * risposte dei giocatori a cui scrivi su Telegram. `passo`: "codice" | "password" dopo il primo foglio.
 */
function apriTelegram(onFatto, passo = null) {
  const t = stato.prefs.telegram;
  const fatto = (nome) => { stato.prefs = { ...stato.prefs, telegram: { nome } }; lettoTelegram = 0; onFatto?.(); toast("Telegram collegato"); };
  const sbaglio = (e, campo) => { console.warn("tennis: telegram", e?.details?.motivo || e); toast(erroreTelegram(e), { ms: 5000 }); campo?.focus(); return false; };

  if (passo === "codice") {
    const codice = el("input", { type: "text", inputmode: "numeric", autocomplete: "one-time-code", placeholder: "12345", enterkeyhint: "done" });
    const sheet = openSheet({
      title: "Telegram",
      body: [el("p.meta", { style: "margin:14px 0 4px" }, "Telegram ti ha mandato un codice: lo trovi nell'app di Telegram, nella chat «Telegram» (o per SMS). Scrivilo qui."), campo("Codice", codice)],
      confirmLabel: "Collega",
      onConfirm: async () => {
        if (!codice.value.trim()) { codice.focus(); return false; }
        let r;
        try { r = (await telegramFn({ azione: "accedi", codice: codice.value.trim() })).data; } catch (e) { return sbaglio(e, codice); }
        // Il foglio dopo prende il posto di questo (dentro la conferma, e si resta aperti: chiudere e riaprire
        // fa arrivare al foglio nuovo l'«indietro» di quello vecchio).
        if (r.serve === "password") { apriTelegram(onFatto, "password"); return false; }
        fatto(r.nome);
      },
    });
    codice.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
    return sheet;
  }
  if (passo === "password") {
    const password = el("input", { type: "password", autocomplete: "off", enterkeyhint: "done" });
    const sheet = openSheet({
      title: "Telegram",
      body: [el("p.meta", { style: "margin:14px 0 4px" }, "Il tuo account ha la verifica in due passaggi: serve anche la password di Telegram. Si usa adesso e non si salva."), campo("Password di Telegram", password)],
      confirmLabel: "Collega",
      onConfirm: async () => {
        if (!password.value) { password.focus(); return false; }
        try { fatto((await telegramFn({ azione: "password", password: password.value })).data.nome); } catch (e) { return sbaglio(e, password); }
      },
    });
    password.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
    return sheet;
  }

  const scollega = (sheet) => el("button.btn", { type: "button", "data-scollega": "", onclick: async () => {
    try { await telegramFn({ azione: "scollega" }); } catch (e) { console.warn("tennis: telegram", e); toast("Non sono riuscito a scollegare: riprova"); return; }
    stato.prefs = { ...stato.prefs, telegram: null };
    sheet().close(); onFatto?.(); toast("Telegram scollegato");
  } }, "Scollega");

  if (t && !t.scaduta) {
    const sheet = openSheet({
      title: "Telegram",
      body: [
        el("p.meta", { style: "margin:14px 0 4px" }, `Collegato${t.nome ? ` come ${t.nome}` : ""}. Quando scrivi a un giocatore su Telegram, l'app legge cosa ti risponde e te lo mostra nella partita: «Disponibile» o «No» lo confermi tu.`),
        el("p.meta", {}, "Legge solo le chat dei giocatori con un invito in attesa, e solo i messaggi dopo l'invito. Non manda messaggi e non li segna come letti. La trovi tra i «Dispositivi» di Telegram, e la puoi chiudere anche da lì."),
        el("div.foglio__piede", {}, scollega(() => sheet)),
      ],
      confirmLabel: "Fatto",
      onConfirm: () => true,
    });
    return sheet;
  }

  // Da collegare. Dopo una sessione scaduta le chiavi sono rimaste sul server: bastano numero e codice.
  const apiId = el("input", { type: "text", inputmode: "numeric", placeholder: "1234567", autocomplete: "off" });
  const apiHash = el("input", { type: "text", placeholder: "32 lettere e cifre", autocomplete: "off", autocapitalize: "none", spellcheck: false });
  const numero = el("input", { type: "tel", inputmode: "tel", placeholder: "+39 333 1234567", autocomplete: "tel", enterkeyhint: "done" });
  const sheet = openSheet({
    title: "Telegram",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, t?.scaduta
        ? "Telegram non è più collegato (la sessione è stata chiusa). Per ricollegarlo bastano il numero e il codice."
        : "Con il tuo account di Telegram l'app legge le risposte dei giocatori a cui scrivi lì: solo le loro chat, solo dopo un invito. Non manda messaggi."),
      t?.scaduta ? null : el("p.meta", {}, "Telegram chiede a ogni app le sue chiavi: le crei una volta, con il tuo numero, e le copi qui."),
      t?.scaduta ? null : el("a.riga__link", { href: "https://my.telegram.org/apps", target: "_blank", rel: "noopener", style: "margin:6px 0 16px" }, "my.telegram.org → API development tools", icon("freccia")),
      t?.scaduta ? null : campo("api_id", apiId),
      t?.scaduta ? null : campo("api_hash", apiHash),
      campo("Il tuo numero su Telegram", numero),
      t?.scaduta ? el("div.foglio__piede", {}, scollega(() => sheet)) : null,
    ].filter(Boolean),
    confirmLabel: "Manda il codice",
    onConfirm: async () => {
      for (const x of t?.scaduta ? [numero] : [apiId, apiHash, numero]) if (!x.value.trim()) { x.focus(); return false; }
      try { await telegramFn({ azione: "codice", telefono: numero.value.trim(), ...(t?.scaduta ? {} : { apiId: apiId.value.trim(), apiHash: apiHash.value.trim() }) }); }
      catch (e) { const m = e?.details?.motivo; return sbaglio(e, m === "chiavi" ? apiId : numero); }
      apriTelegram(onFatto, "codice");
      return false;
    },
  });
  numero.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

/** Come chiamo questa persona nei messaggi e sui pulsanti: il soprannome, se no il nome proprio. */
const soprannomeDi = (pid) => (stato.giocatori.find((g) => g.id === pid)?.soprannome || "").trim();
const chiamo = (i) => soprannomeDi(i.pid) || nomeProprio(i.nome);

const oraFine = (ora, minuti) => {
  const f = new Date(inizioDi({ giorno: "2026-01-01", ora }).getTime() + minuti * 60e3);
  const t = `${String(f.getHours()).padStart(2, "0")}:${String(f.getMinutes()).padStart(2, "0")}`;
  return t < ora ? "23:59" : t; // non oltre mezzanotte
};

/** Una scelta tra parole in riga (durata…): quella presa è sottolineata. */
function parole(voci, valore, onScelta) {
  const riga = el("div.segmenti", { style: "padding-top:0;flex-wrap:wrap" });
  const disegna = () => riga.replaceChildren(...voci.map(([v, testo]) => el("button.pillola", {
    type: "button", class: v === valore ? "on" : "", onclick: () => { valore = v; disegna(); onScelta(v); },
  }, testo)));
  disegna();
  return riga;
}

// ───────────── Giocatori ─────────────

/** Foglio di un giocatore. Invio sul nome salva; scrivendo il nome arrivano i contatti, col loro numero. */
export function apriGiocatore(esistente = null) {
  const g = esistente || {};
  let legame = { voceId: g.voceId || null, googleId: g.googleId || null };
  const nome = el("input.nota__titolo-campo", { value: g.nome || "", placeholder: "Nome", autofocus: true, enterkeyhint: "done", autocomplete: "off" });
  const soprannome = el("input", { value: g.soprannome || "", placeholder: "Nei messaggi, al posto del nome", autocomplete: "off", enterkeyhint: "done" });
  const telefono = el("input", { value: g.telefono || "", type: "tel", inputmode: "tel", placeholder: "Per aprire la sua chat", autocomplete: "off", enterkeyhint: "done" });
  // Dove gli scrivi (16/12): WhatsApp, o Telegram — lì, con Telegram collegato, l'app legge cosa risponde.
  let canale = suTelegram(g) ? "telegram" : "whatsapp";
  const utenteTg = el("input", { value: g.telegram || "", placeholder: "@nome, se non lo trovi dal numero", autocomplete: "off", autocapitalize: "none", spellcheck: false, enterkeyhint: "done" });
  const campoTg = campo("Nome utente su Telegram", utenteTg);
  campoTg.hidden = canale !== "telegram";
  const dove = el("div.campo", { "data-canale": "" }, el("label", {}, "Gli scrivo su"), parole([["whatsapp", "WhatsApp"], ["telegram", "Telegram"]], canale, (v) => { canale = v; campoTg.hidden = v !== "telegram"; }));
  const livello = el("input", { value: g.livello || "", placeholder: "4.1, come me, più forte…", autocomplete: "off", enterkeyhint: "done" });
  const note = el("textarea", { rows: 1, placeholder: "Quando può di solito, dove preferisce (facoltative)" }, g.note || "");
  note.style.minHeight = "0";
  const suggeriti = el("div.segmenti", { style: "padding-top:6px;flex-wrap:wrap", hidden: true });

  // Chi ha già quel nome in rubrica o tra i contatti di Google, solo se ha un numero: un tocco e nome e numero ci sono.
  const norm = (s) => String(s || "").trim().toLowerCase();
  function candidati(q) {
    const n = norm(q);
    if (!n) return [];
    const daRubrica = personeRubrica().filter((p) => p.phone && norm(p.name).split(/\s+/).some((w) => w.startsWith(n)))
      .slice(0, 4).map((p) => ({ nome: p.name, telefono: p.phone, voceId: p.id, googleId: p.googleId || null }));
    const visti = new Set(daRubrica.map((p) => p.googleId).filter(Boolean));
    const daGoogle = cercaContatti(q, 8).filter((c) => c.phone && !visti.has(c.googleId) && !daRubrica.some((p) => norm(p.nome) === norm(c.name)))
      .slice(0, 6 - daRubrica.length).map((c) => ({ nome: c.name, telefono: c.phone, voceId: null, googleId: c.googleId }));
    return [...daRubrica, ...daGoogle];
  }
  function suggerisci() {
    const c = esistente ? [] : candidati(nome.value);
    suggeriti.replaceChildren(...c.map((p) => el("button.pillola", {
      type: "button", onpointerdown: (e) => e.preventDefault(), // la tastiera resta aperta
      onclick: () => { nome.value = p.nome; telefono.value = p.telefono; legame = { voceId: p.voceId, googleId: p.googleId }; suggeriti.hidden = true; livello.focus(); },
    }, icon(p.voceId ? "persona" : "contatto"), p.nome)));
    suggeriti.hidden = !c.length;
  }
  nome.addEventListener("input", () => { legame = { voceId: null, googleId: null }; suggerisci(); });
  nome.addEventListener("focus", () => { caricaContatti().catch(() => {}); }, { once: true });
  const smetti = suContatti(() => { if (!nome.isConnected) smetti(); else if (nome.value.trim()) suggerisci(); });

  const sheet = openSheet({
    title: esistente ? "Giocatore" : "Nuovo giocatore",
    body: [
      el("div.campo", { style: "margin-top:14px" }, nome, suggeriti),
      campo("Come lo chiami", soprannome),
      campo("Telefono", telefono),
      dove,
      campoTg,
      campo("Livello", livello),
      campo("Note", note),
      esistente ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); eliminaGiocatore(esistente); } }, icon("cestino"), "Elimina"),
        esistente.telefono || nomeUtenteTelegram(esistente.telegram) ? el("a.btn", { href: linkPer(esistente, ""), target: "_blank", rel: "noopener" }, icon(suTelegram(esistente) ? "telegram" : "messaggio"), canaleDi(esistente)) : null,
        el("button.btn", { type: "button", "data-invita": "", onclick: () => { sheet.close(); setTimeout(() => apriVoglio({ invita: [esistente.id] }), 0); } }, icon("racchetta"), "Invita"),
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      smetti();
      const dati = { nome: nome.value.trim().replace(/\s+/g, " "), soprannome: soprannome.value.trim().replace(/\s+/g, " "), telefono: telefono.value.trim(), livello: livello.value.trim(), note: note.value.trim(), ...legame,
        canale: canale === "telegram" ? "telegram" : null, telegram: canale === "telegram" ? utenteTg.value.trim() : "" };
      if (!dati.nome) { nome.focus(); return false; }
      if (dati.telegram && !nomeUtenteTelegram(dati.telegram)) { toast("Il nome utente di Telegram è come @nome: lettere, cifre e _"); utenteTg.focus(); return false; }
      if (esistente) { update(GIOCATORI, esistente.id, dati); toast("Giocatore aggiornato"); }
      else { create(GIOCATORI, dati, VIS.PRIVATE); toast(dati.telefono ? "Giocatore aggiunto" : "Giocatore aggiunto, senza numero"); }
    },
  });
  for (const c of [nome, soprannome, telefono, utenteTg, livello]) c.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

function eliminaGiocatore(g) {
  remove(GIOCATORI, g.id);
  const { id: _id, ownerUid, householdId, visibility, createdAt, updatedAt, ...dati } = g;
  toast("Giocatore eliminato", { ms: 5000, azione: { label: "Annulla", fn: () => create(GIOCATORI, dati, VIS.PRIVATE) } });
}

// ───────────── Abitudini ─────────────

/**
 * Quando e dove giochi di solito: da qui gli orari proposti in «Voglio giocare». Ogni giorno della settimana ha le sue
 * ore (15/12: «il venerdì non posso»): una riga per giorno, che dice le sue ore; toccata si apre per cambiarle.
 */
function apriAbitudini(onSalvate) {
  const p = { ...stato.prefs, giorni: Object.fromEntries(SETTIMANA.map((g) => [g, [...stato.prefs.giorni[g]]])) };
  let aperto = null;
  const luogo = el("input", { value: p.luogo, placeholder: "Il circolo, come lo scrivi nei messaggi", autocomplete: "off" });
  const sito = el("input", { value: p.sito, type: "url", inputmode: "url", placeholder: "https://… la pagina dove prenoti i campi", autocomplete: "off" });
  const settimana = el("div.tennis__settimana");
  function disegna() {
    settimana.replaceChildren(...SETTIMANA.map((g) => {
      const sue = p.giorni[g];
      const feriale = g >= 1 && g <= 5;
      return el("div.tennis__giornata", { "data-giornata": String(g), class: [aperto === g ? "aperta" : "", sue.length ? "" : "libera"].join(" ").trim() },
        el("button.tennis__giornata-testa", { type: "button", "aria-expanded": aperto === g ? "true" : "false", onclick: () => { aperto = aperto === g ? null : g; disegna(); } },
          el("b", {}, cap(nomeGiorno(g))), el("span", {}, sue.length ? sue.join(" · ") : "non gioco")),
        aperto === g ? el("div.tennis__ore.tennis__ore--tutte", {}, ...ORE_POSSIBILI.map((o) => el("button.pillola", {
          type: "button", class: sue.includes(o) ? "on" : "", "data-ora": o, "aria-pressed": sue.includes(o) ? "true" : "false",
          onclick: () => { p.giorni[g] = sue.includes(o) ? sue.filter((x) => x !== o) : [...sue, o].sort(); disegna(); },
        }, o))) : null,
        aperto === g ? el("div.tennis__parole.tennis__parole--sotto", {},
          sue.length ? el("button.tennis__parola", { type: "button", onclick: () => { p.giorni[g] = []; disegna(); } }, "Non gioco") : null,
          feriale ? el("button.tennis__parola", { type: "button", "data-uguali": "", onclick: () => { for (const x of [1, 2, 3, 4, 5]) p.giorni[x] = [...sue]; disegna(); toast("Da lunedì a venerdì come " + nomeGiorno(g)); } }, "Uguale da lunedì a venerdì") : null,
        ) : null);
    }));
  }
  disegna();
  return openSheet({
    title: "Quando gioco di solito",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, "Le ore che «Voglio giocare» ti propone, giorno per giorno. Tocca un giorno per cambiarle; lì ne puoi sempre aggiungere altre."),
      settimana,
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Di solito per"), parole(DURATE, p.durata, (v) => { p.durata = v; })),
      campo("Dove", luogo),
      campo("Sito dei campi", sito),
    ],
    onConfirm: async () => {
      const indirizzo = sito.value.trim();
      if (indirizzo && !/^https:\/\/\S+$/.test(indirizzo)) { toast("L'indirizzo del sito comincia con https://"); sito.focus(); return false; }
      if (!(await salvaAbitudini(abitudini({ ...stato.prefs, ...p, luogo: luogo.value, sito: indirizzo })))) return false;
      onSalvate?.();
      toast("Abitudini salvate");
    },
  });
}

// ───────────── Messaggi ─────────────

/**
 * I testi che l'app scrive per te (15/12): gli inviti — più d'uno, ne prende uno a caso ogni volta —, la conferma a
 * chi gioca e l'avviso agli altri. Tra graffe i pezzi che cambiano.
 */
function apriMessaggi(onSalvati) {
  const m = stato.prefs.messaggi;
  const inviti = [...m.inviti];
  let campi = [];
  const lista = el("div");
  const raccogli = () => { campi.forEach((c, n) => { inviti[n] = c.value; }); };
  function disegna() {
    campi = inviti.map((testo) => el("textarea", { rows: 3, "data-invito": "", placeholder: "Ciao {nome}! Ti va di giocare {quando}?" }, testo));
    lista.replaceChildren(...campi.map((c, n) => el("div.campo.tennis__modello", {},
      el("label", {}, inviti.length > 1 ? `Invito ${n + 1}` : "Invito"), c,
      inviti.length > 1 ? el("button.tennis__parola", { type: "button", "data-togli": "", onclick: () => { raccogli(); inviti.splice(n, 1); disegna(); } }, "Togli") : null)));
  }
  disegna();
  const conferma = el("textarea", { rows: 3, "data-testo": "conferma" }, m.conferma);
  const trovato = el("textarea", { rows: 3, "data-testo": "trovato" }, m.trovato);
  return openSheet({
    title: "I miei messaggi",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, "Tra graffe ciò che cambia: {nome} chi lo riceve, {quando} gli orari, {dove} il posto, {durata} quanto si gioca. Con più inviti, ogni volta ne trovi uno a caso."),
      lista,
      el("button.tennis__parola.tennis__parola--accento", { type: "button", "data-aggiungi-invito": "", onclick: () => { raccogli(); if (inviti.length >= 8) { toast("Otto inviti bastano"); return; } inviti.push(""); disegna(); campi.at(-1).focus(); } }, "Aggiungi un invito"),
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Conferma, a chi gioca con te"), conferma),
      el("p.meta.ricetta__aiuto", {}, "{campo} diventa «Il campo è prenotato.» o «Al campo penso io.»"),
      campo("Agli altri, quando hai già trovato", trovato),
    ],
    onConfirm: async () => {
      raccogli();
      if (!inviti.some((x) => x.trim())) { toast("Scrivi almeno un invito"); campi[0]?.focus(); return false; }
      if (!(await salvaAbitudini(abitudini({ ...stato.prefs, messaggi: { inviti, conferma: conferma.value, trovato: trovato.value } })))) return false;
      onSalvati?.();
      toast("Messaggi salvati");
    },
  });
}

// ───────────── Voglio giocare ─────────────

/**
 * Foglio per cercare una partita: orari, persone, messaggio. Il pulsante in basso scrive subito alla prima persona
 * (WhatsApp si apre) e lascia aperto il foglio della partita per le altre. `invita`: chi è già scelto (dal foglio di
 * un giocatore); se no, le persone dell'ultima partita cercata.
 */
export function apriVoglio({ invita = null, orario = null } = {}) {
  const { giocatori, partite, prefs } = stato;
  let salta = 0;                 // 0 = i prossimi sette giorni, 7 = i sette dopo
  let durata = prefs.durata;
  let aperto = null;             // «un giorno alla volta»: il giorno di cui si vedono le ore
  const tutteLeOre = new Set();  // i giorni in cui si vedono anche le ore fuori dalle abitudini
  const scelti = new Map();      // «giorno ora» → { giorno, ora }
  const altri = [];              // orari aggiunti a mano
  const creata = (p) => p.createdAt?.toMillis?.() ?? (p.createdAt?.seconds || 0) * 1000;
  const ultima = [...partite].sort((a, b) => creata(b) - creata(a))[0];
  const invitati = new Set((invita || (ultima?.inviti || []).map((i) => i.pid)).filter((pid) => giocatori.some((g) => g.id === pid)));
  let modello = unInvito(prefs.messaggi.inviti); // uno a caso tra gli inviti della persona
  let aMano = false;             // il messaggio è stato riscritto: non lo si rifà dagli orari
  let eventi = statoGoogle().permessi?.calendario ? eventiNoti() || [] : [];

  const quando = el("div.tennis__giorni");
  const riepilogo = el("div.tennis__scelti");
  const chi = el("div");
  const testo = el("textarea", { rows: 3, placeholder: "Scegli gli orari: il messaggio si scrive da solo" });
  testo.addEventListener("input", () => { aMano = !!testo.value.trim(); });
  const giornoAltro = el("input", { type: "date", "aria-label": "Giorno", min: isoGiorno(new Date()) });
  const oraAltro = el("input", { type: "time", "aria-label": "Ora", step: 900 });

  // L'ora vera: se a quell'ora il campo comincia più tardi («dalle 20:30»), in ciò che hai scelto, nel messaggio e
  // nella partita va quella (15/12: «mi dice alle 20, ma il campo c'è dalle 20:30»). Un'ora scritta a mano resta com'è.
  const precisi = new Set();
  const vera = (o) => {
    if (!prefs.circolo || precisi.has(chiave(o))) return o;
    const letti = campiDi(o.giorno, durata);
    const c = letti ? campiPer(letti, o.ora, { esclusi: prefs.circolo.esclusi }) : null;
    return c?.inizio && c.inizio !== o.ora ? { giorno: o.giorno, ora: c.inizio } : o;
  };
  const sceltiVeri = () => [...scelti.values()].map((o) => ({ fascia: o, o: vera(o) })).sort((a, b) => chiave(a.o).localeCompare(chiave(b.o)));
  const orari = () => sceltiVeri().map((x) => x.o);
  const scritto = () => testoInvito({ orari: orari(), durata, luogo: prefs.luogo, modello });
  function riscrivi() { if (!aMano) testo.value = scelti.size ? scritto() : ""; }
  function tocca(o) {
    if (scelti.has(chiave(o))) scelti.delete(chiave(o));
    else { scelti.set(chiave(o), o); if (!prefs.giorni[inizioDi(o).getDay()].includes(o.ora) && !altri.some((x) => chiave(x) === chiave(o))) altri.push(o); }
    riscrivi();
    disegnaQuando();
  }
  const presa = (g, x) => scelti.has(chiave({ giorno: g.giorno, ora: x.ora }));

  /** Le ore di un giorno, scritte come ore («19:00»), più «altre ore» per quelle fuori dalle abitudini. */
  function oreDi(g) {
    const sue = new Set(g.ore.map((x) => x.ora));
    const fuori = tutteLeOre.has(g.giorno) ? ORE_POSSIBILI.filter((ora) => !sue.has(ora) && proponibile({ giorno: g.giorno, ora })) : [];
    const presi = g.ore.filter((x) => x.occupato);
    // Col circolo collegato, sotto ogni ora: «libero», «dalle 19:15» (il campo comincia lì) o «pieno».
    const letti = prefs.circolo ? campiDi(g.giorno, durata) : undefined;
    const campoDi = (x) => (letti ? campiPer(letti, x.ora, { esclusi: prefs.circolo.esclusi }) : null);
    const sotto = (c, ora) => (!c ? "\u00a0" : !c.inizio ? "pieno" : c.inizio === ora ? "libero" : `dalle ${c.inizio}`);
    const bottone = (x, altra = false) => {
      const c = campoDi(x);
      return el("button.pillola", {
        type: "button", "data-ora": x.ora, "data-campo": c ? (c.inizio ? "libero" : "pieno") : null,
        class: [presa(g, x) ? "on" : "", x.occupato ? "occupata" : "", altra ? "altra" : "", c && !c.inizio ? "piena" : ""].join(" ").trim(),
        "aria-pressed": presa(g, x) ? "true" : "false", title: x.occupato ? `Hai già: ${x.occupato}` : null,
        onclick: () => tocca({ giorno: g.giorno, ora: x.ora }),
      }, el("span", {}, x.ora), prefs.circolo ? el("small", {}, sotto(c, x.ora)) : null);
    };
    // Dei campi, in parole: quali sono liberi alle ore scelte in questo giorno; se no, come va la lettura.
    const scelte = g.ore.filter((x) => presa(g, x)).map((x) => [x, campoDi(x)]).filter(([, c]) => c);
    const riga = !prefs.circolo ? null
      : scelte.length ? scelte.map(([x, c]) => `${c.inizio || x.ora}: ${c.inizio ? c.nomi.join(", ") : "nessun campo libero"}`).join(" · ")
      : letti === null ? "Per questo giorno il sito non dà ancora i campi."
      : letti ? null
      : campiStato === "leggo" ? "Leggo i campi del circolo…" : campiStato ? `Campi non letti: ${campiStato}.` : null;
    return el("div.tennis__ore", {},
      ...[...g.ore.map((x) => [x, false]), ...fuori.map((ora) => [{ ora }, true])].sort((a, b) => a[0].ora.localeCompare(b[0].ora)).map(([x, altra]) => bottone(x, altra)),
      !g.ore.length && !fuori.length ? el("span.tennis__niente", {}, "di solito non giochi") : null,
      el("button.tennis__parola", { type: "button", "data-altre": "", onclick: () => { if (tutteLeOre.has(g.giorno)) tutteLeOre.delete(g.giorno); else tutteLeOre.add(g.giorno); disegnaQuando(); } },
        tutteLeOre.has(g.giorno) ? "meno ore" : "altre ore"),
      presi.length ? el("small.tennis__occupato", {}, `hai già: ${[...new Set(presi.map((x) => x.occupato))].join(", ")}`) : null,
      riga ? el("small.tennis__occupato.tennis__campi", { "data-campi": "" }, riga) : null);
  }

  /** La striscia dei giorni (il nome sopra, il numero sotto), poi le ore di quello aperto. */
  function aGiorni(giorni) {
    if (!giorni.some((g) => g.giorno === aperto)) aperto = (giorni.find((g) => g.ore.length) || giorni[0])?.giorno || null;
    const g = giorni.find((x) => x.giorno === aperto);
    return [
      el("div.tennis__striscia", { role: "tablist" }, ...giorni.map((x) => {
        const quante = x.ore.filter((o) => presa(x, o)).length + altri.filter((o) => o.giorno === x.giorno && scelti.has(chiave(o)) && !x.ore.some((y) => y.ora === o.ora)).length;
        return el("button.tennis__di", { type: "button", role: "tab", "data-di": x.giorno, "aria-selected": x.giorno === aperto ? "true" : "false",
          class: [x.giorno === aperto ? "on" : "", x.ore.length ? "" : "libero", quante ? "scelto" : ""].join(" ").trim(),
          onclick: () => { aperto = x.giorno; disegnaQuando(); } },
          el("small", {}, colonnaBreve(x.data)), el("b", {}, String(x.data.getDate())), el("i", {}, quante ? quanti(quante, "1 ora", "ore") : ""));
      })),
      g ? el("div.tennis__giorno.tennis__giorno--aperto", { "data-giorno": g.giorno },
        el("p.tennis__domanda", {}, `${cap(giornoEsteso(g.giorno))}: a che ora?`), oreDi(g)) : null,
    ];
  }

  // I campi liberi dei giorni in vista, letti una volta per giorno e durata; quando arrivano si ridisegna.
  let campiStato = "";
  let inLettura = "";
  function caricaCampi(giorni) {
    if (!prefs.circolo) return;
    const chiesti = giorni.map((g) => g.giorno).filter((g) => campiDi(g, durata) === undefined);
    const cosa = `${durata}|${chiesti.join()}`;
    if (!chiesti.length || inLettura === cosa) return;
    inLettura = cosa;
    campiStato = "leggo";
    leggiCampi(chiesti, durata).then(() => { campiStato = ""; })
      .catch((e) => { console.warn("tennis: campi", e); campiStato = erroreCampi(e); })
      .finally(() => { if (sheet?.aperto()) disegnaQuando(); });
  }

  function disegnaQuando() {
    const giorni = giorniProposti({ prefs, durata, eventi, salta, altri, tutti: true });
    caricaCampi(giorni);
    quando.replaceChildren(...[
      ...aGiorni(giorni),
      !giorni.length ? el("p.meta", { style: "padding:12px 0" }, "Nessun orario in questi giorni: aggiungine uno qui sotto, o cambia le abitudini.") : null,
    ].filter(Boolean));
    // Ciò che hai scelto, in parole: si vede anche quando il giorno non è aperto o è nell'altra settimana. Un tocco lo toglie.
    riepilogo.replaceChildren(...(scelti.size ? [el("span.etichetta-campo", {}, "Hai scelto"),
      el("div.tennis__parole.tennis__parole--sotto", {}, ...sceltiVeri().map(({ fascia: f, o }) => el("button.tennis__parola", { type: "button", "data-scelto": chiave(o), title: "Togli", onclick: () => tocca(f) }, orarioBreve(o), icon("chiudi"))))] : []));
    // Arrivati i campi (o cambiata la durata) l'ora vera può essere un'altra: il messaggio la segue.
    riscrivi();
    bottone();
  }

  // Chi invitare, nell'ordine in cui gli si scrive; il pulsante in basso dice il primo: «Scrivi a Lu».
  const daInvitare = () => perInvito(giocatori, partite).filter((g) => invitati.has(g.id));
  const nomeDi = (g) => (g.soprannome || "").trim() || nomeProprio(g.nome);
  function bottone() {
    const b = document.querySelector("#foglio .btn--conferma");
    if (b && sheet?.aperto()) b.lastChild.textContent = scelti.size && invitati.size ? `Scrivi ${aChi(nomeDi(daInvitare()[0]))}` : "Scrivi";
  }

  function disegnaChi() {
    const ordinati = perInvito(giocatori, partite);
    chi.replaceChildren(...ordinati.map((g) => el("div.riga", { "data-id": g.id, class: invitati.has(g.id) ? "tennis__scelto" : "", onclick: () => { if (invitati.has(g.id)) invitati.delete(g.id); else invitati.add(g.id); disegnaChi(); } },
      el("div.testo", {}, el("b", {}, g.nome), el("span", {}, sottoGiocatore(g, partite))),
      el("button.spunta", { type: "button", class: invitati.has(g.id) ? "on" : "", "aria-label": invitati.has(g.id) ? `Togli ${g.nome}` : `Invita ${g.nome}`, "aria-pressed": invitati.has(g.id) ? "true" : "false" },
        invitati.has(g.id) ? icon("spunta") : null))));
    bottone();
  }

  function aggiungiAltro() {
    if (!giornoAltro.value || !oraAltro.value) { toast("Scrivi il giorno e l'ora"); return; }
    const o = { giorno: giornoAltro.value, ora: oraAltro.value };
    if (inizioDi(o) < new Date()) { toast("Quell'orario è già passato"); return; }
    if (!altri.some((x) => chiave(x) === chiave(o))) altri.push(o);
    scelti.set(chiave(o), o);
    precisi.add(chiave(o));
    aperto = o.giorno;
    oraAltro.value = "";
    riscrivi();
    disegnaQuando();
  }

  let sheet = null;
  // Dal quadro dei campi liberi: quell'ora è già scelta, e il suo giorno aperto.
  if (orario && proponibile(orario)) { scelti.set(chiave(orario), orario); aperto = orario.giorno; if (!prefs.giorni[inizioDi(orario).getDay()].includes(orario.ora)) altri.push(orario); }
  disegnaQuando();
  riscrivi();
  disegnaChi();
  // La durata in una riga: «Per un'ora · cambia» apre le tre scelte.
  const perQuanto = el("span", {}, `Per ${durataInFrase(durata)}`);
  const durate = parole(DURATE, durata, (v) => { durata = v; perQuanto.textContent = `Per ${durataInFrase(v)}`; riscrivi(); disegnaQuando(); });
  durate.hidden = true;
  const altro = el("div.tennis__altro", { hidden: true }, giornoAltro, oraAltro, el("button.tennis__parola.tennis__parola--accento", { type: "button", onclick: aggiungiAltro }, "Aggiungi"));
  sheet = openSheet({
    title: "Voglio giocare",
    body: [
      el("div.fascia", {}, el("span", {}, "Quando"),
        el("button", { type: "button", "data-settimana": "", onclick: (e) => { salta = salta ? 0 : 7; e.currentTarget.textContent = salta ? "i prossimi giorni" : "la settimana dopo"; disegnaQuando(); } }, "la settimana dopo")),
      quando,
      riepilogo,
      el("button.tennis__parola", { type: "button", "data-altro": "", onclick: (e) => { altro.hidden = !altro.hidden; e.currentTarget.hidden = true; } }, "Un altro giorno, o un'ora precisa"),
      altro,
      el("div.tennis__durata", {}, perQuanto, el("button.tennis__parola", { type: "button", "data-durata": "", onclick: (e) => { durate.hidden = false; e.currentTarget.hidden = true; } }, "cambia")),
      durate,
      fascia("Con chi"),
      chi,
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio"), testo),
      el("div.tennis__sotto-messaggio", {},
        el("p.meta", {}, "{nome} diventa il nome di ciascuno. Un tocco per persona: la sua chat si apre col testo, tu premi invia."),
        prefs.messaggi.inviti.length > 1 ? el("button.tennis__parola", { type: "button", "data-altro-testo": "", onclick: () => { modello = unInvito(prefs.messaggi.inviti, modello); aMano = false; riscrivi(); if (!scelti.size) toast("Scegli un orario: il testo cambia"); } }, "Un altro testo") : null),
    ],
    confirmLabel: "Scrivi",
    onConfirm: () => {
      if (!scelti.size) { toast("Scegli almeno un orario"); return false; }
      if (!invitati.size) { toast("Scegli almeno una persona"); return false; }
      const chi = daInvitare();
      const corpo = testo.value.trim() || scritto();
      // Dentro il tocco: WhatsApp si apre subito sulla chat della prima persona; le altre dal foglio della partita.
      window.open(linkPer(chi[0], perNome(corpo, chi[0].nome, chi[0].soprannome)), "_blank", "noopener");
      const dati = {
        orari: orari(), durata, luogo: prefs.luogo, testo: corpo,
        inviti: chi.map((g, n) => ({ pid: g.id, nome: g.nome, stato: n ? "da_mandare" : "mandato", quando: n ? null : Date.now() })),
        stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false,
      };
      const { id: nuovo } = create(PARTITE, dati, VIS.PRIVATE);
      // Il foglio della partita prende il posto di questo: lì ci sono gli altri messaggi e le risposte.
      setTimeout(() => apriPartita({ id: nuovo, ...dati }), 0);
    },
  });
  bottone();
  // Il calendario riletto: un impegno messo da poco segna la sua ora.
  if (statoGoogle().permessi?.calendario) leggiEventi().then((e) => { eventi = e; if (sheet.aperto()) disegnaQuando(); }).catch(() => {});
  return sheet;
}

const GIORNI_CORTI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
/** «oggi», «domani» o il giorno della settimana corto: sopra il numero, nella striscia dei giorni. */
function colonnaBreve(d) {
  const oggi = new Date();
  const tra = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate())) / 864e5);
  return tra === 0 ? "oggi" : GIORNI_CORTI[d.getDay()];
}

// ───────────── Foglio della partita ─────────────

/** Il calendario in cui mettere la partita: il personale (il principale dell'account), se no quello della casa. */
const calendarioPartita = () => calendariNoti().find((c) => c.modificabile && !c.casa) || calendariNoti().find((c) => c.modificabile) || null;

/**
 * La partita da leggere e portare avanti: i messaggi da mandare (il pulsante in basso a destra apre WhatsApp per la
 * prossima persona e resta lì per quella dopo), le risposte, e una volta fissata la conferma, gli avvisi agli altri e
 * il campo.
 */
export function apriPartita(p0) {
  const p = { ...p0, inviti: (p0.inviti || []).map((i) => ({ ...i })) };
  let chiede = null; // pid di chi ha detto sì, mentre si sceglie quale orario
  const corpo = el("div.tennis-partita");
  const giocatoreDi = (pid) => stato.giocatori.find((g) => g.id === pid) || null;
  const fissata = () => p.stato === "fissata";

  function salva(dati) { Object.assign(p, dati); update(PARTITE, p.id, dati); disegna(); }
  function segna(pid, cambi) { salva({ inviti: p.inviti.map((i) => (i.pid === pid ? { ...i, ...cambi } : i)) }); }

  // La conferma e l'avviso agli altri: dai testi della persona, o come li ha riscritti per questa partita.
  const confermaTesto = () => (fissata() ? p.confermaTesto || testoConferma(p, new Date(), stato.prefs.messaggi.conferma) : "");
  const trovatoTesto = () => p.trovatoTesto || testoTrovato(stato.prefs.messaggi.trovato);
  const per = (testo, i) => linkPer(giocatoreDi(i.pid), perNome(testo, i.nome, soprannomeDi(i.pid)));
  const iconaDi = (i) => (suTelegram(giocatoreDi(i.pid)) ? "telegram" : "messaggio");
  const linkInvito = (i) => per(p.testo, i);
  const linkConferma = (i) => per(confermaTesto(), i);
  const linkTrovato = (i) => per(trovatoTesto(), i);

  /** La prossima cosa da mandare: { etichetta, href, fatto() } o null. È il pulsante in basso a destra. */
  function prossima() {
    if (!fissata()) {
      const i = p.inviti.find((x) => x.stato === "da_mandare");
      return i ? { etichetta: `Scrivi ${aChi(chiamo(i))}`, href: linkInvito(i), fatto: () => segna(i.pid, { stato: "mandato", quando: Date.now() }) } : null;
    }
    const chi = p.inviti.find((x) => x.pid === p.con);
    if (chi && !chi.confermato) return { etichetta: `Conferma ${aChi(chiamo(chi))}`, href: linkConferma(chi), fatto: () => segna(chi.pid, { confermato: true }) };
    const altro = p.inviti.find((x) => x.pid !== p.con && x.stato === "mandato");
    return altro ? { etichetta: `Avvisa ${chiamo(altro)}`, href: linkTrovato(altro), fatto: () => segna(altro.pid, { stato: "avvisato" }) } : null;
  }

  async function fissa(pid, o) {
    const inv = p.inviti.find((i) => i.pid === pid);
    chiede = null;
    salva({ stato: "fissata", giorno: o.giorno, ora: o.ora, con: pid, conNome: inv.nome,
      inviti: p.inviti.map((i) => (i.pid === pid ? { ...i, stato: "si", quando: Date.now() } : i)) });
    const cal = scriviEventi() ? calendarioPartita() : null;
    if (!cal) { toast("Partita fissata"); return; }
    try {
      const ev = await creaEvento({ titolo: `Tennis con ${nomeProprio(inv.nome)}`, giorno: o.giorno, ora: o.ora, oraFine: oraFine(o.ora, p.durata || 60), luogo: p.luogo || "" }, cal.id);
      // Solo se nel frattempo non è stata riaperta o spostata.
      if (fissata() && p.giorno === o.giorno && p.ora === o.ora) salva({ evento: { id: ev.id, calId: ev.calId } });
      toast("Partita fissata: è in calendario");
    } catch (e) { console.warn("tennis: evento", e); toast(`Partita fissata. In calendario no: ${e.message}`, { ms: 5000 }); }
  }

  function togliEvento() {
    if (p.evento?.id) eliminaEvento(p.evento).catch((e) => { console.warn("tennis: evento", e); toast("L'evento in calendario è rimasto: toglilo da lì"); });
  }

  function riapri() {
    togliEvento();
    salva({ stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false, confermaTesto: null, trovatoTesto: null,
      inviti: p.inviti.map((i) => (i.pid === p.con ? { ...i, stato: "mandato", confermato: false } : i.stato === "avvisato" ? { ...i, stato: "mandato" } : i)) });
    toast("Partita riaperta");
  }

  // Le azioni di una riga: una parola con la sua icona (15/12: spunta e × per le risposte, il messaggio per ciò che apre WhatsApp).
  const parola = (testo, onclick, accento = false, icona = null) => el("button.tennis__parola", { type: "button", class: accento ? "tennis__parola--accento" : "", onclick }, icona ? icon(icona) : null, testo);
  // Il collegamento si rifà al tocco: il testo può essere stato riscritto un attimo prima, senza ridisegnare.
  const apre = (testo, href, dopo, accento = false, icona = "messaggio") => el("a.tennis__parola", { class: accento ? "tennis__parola--accento" : "", href: href(), target: "_blank", rel: "noopener",
    onclick: (e) => { e.currentTarget.href = href(); setTimeout(dopo, 0); } }, icon(icona), testo);
  // Se su Telegram ha detto quale orario, il sì lo prende senza chiedere.
  const si = (i) => () => { const o = rispostaLetta(p, i)?.orario; if (o) fissa(i.pid, o); else if (p.orari.length > 1) { chiede = i.pid; disegna(); } else fissa(i.pid, p.orari[0]); };

  // Ogni riga dice a che punto è quella persona e, a parole, cosa puoi fare; una risposta segnata si può sempre
  // cambiare (15/12: un «sì» toccato per sbaglio restava): «Cambia risposta» la riporta in attesa.
  const inAttesa = (i) => () => segna(i.pid, { stato: "mandato" });
  function rigaInvito(i) {
    let sotto = STATI[i.stato] || "";
    let azioni = [];
    let letta = null;
    if (fissata()) {
      if (i.pid === p.con) {
        sotto = i.confermato ? "disponibile: gioca con te · conferma mandata" : "disponibile: gioca con te";
        azioni = [apre(i.confermato ? "Conferma ancora" : "Manda la conferma", () => linkConferma(i), () => segna(i.pid, { confermato: true }), !i.confermato, iconaDi(i)), parola("Cambia risposta", riapri, false, "ripeti")];
      } else if (i.stato === "mandato") { sotto = "non ha ancora risposto"; azioni = [apre("Avvisa che hai trovato", () => linkTrovato(i), () => segna(i.pid, { stato: "avvisato" }), true, iconaDi(i))]; }
      else if (i.stato === "avvisato") { sotto = "avvisato che hai già trovato"; azioni = [parola("Non l'ho avvisato", inAttesa(i), false, "ripeti")]; }
      else if (i.stato === "da_mandare") sotto = "non invitato";
      else if (i.stato === "no") { sotto = "non può"; azioni = [parola("Cambia risposta", inAttesa(i), false, "ripeti")]; }
    } else if (i.stato === "da_mandare") {
      sotto = "messaggio da mandare";
      azioni = [apre(`Scrivi su ${canaleDi(giocatoreDi(i.pid))}`, () => linkInvito(i), () => segna(i.pid, { stato: "mandato", quando: Date.now() }), true, iconaDi(i))];
    } else if (i.stato === "mandato") {
      // Su Telegram, con Telegram collegato, la risposta la legge il server (16/12): qui la sua frase, e la parola
      // che sembra giusta è quella in evidenza. Segnarla resta un tocco tuo.
      const tg = suTelegram(giocatoreDi(i.pid));
      letta = rispostaLetta(p, i);
      sotto = letta?.testo ? (letta.stato === "si" ? `sembra un sì${letta.orario ? ` per ${orarioBreve(letta.orario)}` : ""}: confermi?` : letta.stato === "no" ? "sembra un no: confermi?" : "ha risposto: cosa segno?")
        : tg && letta?.ignoto ? "messaggio mandato · su Telegram non lo trovo: scrivi il suo nome utente nella scheda"
        : tg && telegramAttivo() ? "messaggio mandato: la risposta la leggo su Telegram"
        : tg && stato.prefs.telegram?.scaduta ? "messaggio mandato · Telegram è da ricollegare: cosa ha risposto?"
        : "messaggio mandato: cosa ha risposto?";
      azioni = [parola("Disponibile", si(i), letta?.stato !== "no", "spunta"), parola("No", () => segna(i.pid, { stato: "no", quando: Date.now() }), letta?.stato === "no", "chiudi"), apre("Scrivi ancora", () => linkInvito(i), () => {}, false, iconaDi(i))];
    } else if (i.stato === "no") {
      sotto = "non può";
      azioni = [parola("Cambia risposta", inAttesa(i), false, "ripeti")];
    }
    const sopra = soprannomeDi(i.pid);
    return el("div.riga.tennis__invito", { "data-pid": i.pid, "data-stato": i.stato, "data-canale": suTelegram(giocatoreDi(i.pid)) ? "telegram" : "whatsapp" },
      el("div.testo", {}, el("b", {}, i.nome, sopra && sopra !== nomeProprio(i.nome) ? el("small", {}, ` «${sopra}»`) : null),
        letta?.testo ? el("q.tennis__risposta", { "data-letta": letta.stato }, letta.testo) : null, el("span", {}, sotto)),
      azioni.length ? el("div.tennis__parole.tennis__parole--sotto", {}, ...azioni) : null,
      chiede === i.pid ? el("div.tennis__quale", {}, el("span.etichetta-campo", {}, "Quando giocate?"),
        el("div.segmenti", { style: "padding-top:0;flex-wrap:wrap" }, ...p.orari.map((o) => el("button.pillola", { type: "button", onclick: () => fissa(i.pid, o) }, orarioBreve(o))),
          el("button.pillola", { type: "button", onclick: () => { chiede = null; disegna(); } }, "annulla"))) : null);
  }

  function disegna() {
    const fuori = stato.giocatori.filter((g) => !p.inviti.some((i) => i.pid === g.id));
    const campi = stato.prefs.sito ? el("a.riga__link", { href: stato.prefs.sito, target: "_blank", rel: "noopener" }, "Apri il sito dei campi", icon("freccia")) : null;
    corpo.replaceChildren(...[
      el("p.tennis__quando", {}, fissata() ? `${cap(orarioInFrase(p))} con ${p.conNome || "…"}` : cap(orariInFrase(p.orari))),
      el("p.meta", {}, [durataInFrase(p.durata || 60), p.luogo || null].filter(Boolean).join(" · ")),
      !fissata() ? campi : null,
      fissata() ? el("div.riga.riga--task.tennis__campo", { "data-campo": p.campo ? "prenotato" : "da-prenotare", onclick: (e) => { if (!e.target.closest("a")) salva({ campo: !p.campo }); } },
        el("div.testo", {}, el("b", {}, p.campo ? "Campo prenotato" : "Campo da prenotare"), campi),
        el("button.spunta", { type: "button", class: p.campo ? "on" : "", "aria-label": p.campo ? "Campo non ancora prenotato" : "Segna il campo come prenotato", "aria-pressed": p.campo ? "true" : "false" },
          p.campo ? icon("spunta") : null)) : null,
      fascia("Inviti"),
      ...p.inviti.map(rigaInvito),
      !fissata() && fuori.length ? el("div.campo", { style: "margin-top:14px" }, el("label", {}, "Invita anche"),
        el("div.segmenti", { style: "padding-top:0;flex-wrap:wrap" }, ...perInvito(fuori, stato.partite).map((g) => el("button.pillola", { type: "button", "data-aggiungi": g.id,
          onclick: () => salva({ inviti: [...p.inviti, { pid: g.id, nome: g.nome, stato: "da_mandare", quando: null }] }) }, g.nome)))) : null,
      !fissata() ? el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio di invito"), messaggio) : null,
      fissata() ? el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio di conferma"), conferma) : null,
      fissata() && p.inviti.some((i) => i.pid !== p.con && (i.stato === "mandato" || i.stato === "avvisato")) ? campo("Agli altri: hai già trovato", trovato) : null,
    ].filter(Boolean));
    // I testi seguono la partita (il campo prenotato cambia la conferma), ma non mentre li stai scrivendo.
    if (document.activeElement !== conferma) conferma.value = confermaTesto();
    if (document.activeElement !== trovato) trovato.value = trovatoTesto();
    // Il pulsante in basso a destra dice sempre la prossima cosa da fare.
    const b = document.querySelector("#foglio .btn--conferma");
    if (b && sheet?.aperto()) b.lastChild.textContent = prossima()?.etichetta || "Fatto";
    const titolo = document.querySelector("#foglio .foglio__testa h2");
    if (titolo && sheet?.aperto()) titolo.textContent = fissata() ? "Partita fissata" : "Partita da fissare";
    riapriBtn.hidden = !fissata();
    insiemeBtn.hidden = fissata() || !p.inviti.some((i) => i.stato === "da_mandare" && !suTelegram(giocatoreDi(i.pid)));
  }

  // I testi si salvano mentre li scrivi, senza ridisegnare il foglio: un'azione toccata subito dopo non si perde.
  const tieni = (dati) => { Object.assign(p, dati); update(PARTITE, p.id, dati); };
  const messaggio = el("textarea", { rows: 3 }, p.testo || "");
  messaggio.addEventListener("input", () => { if (messaggio.value.trim()) p.testo = messaggio.value.trim(); });
  messaggio.addEventListener("change", () => { if (messaggio.value.trim()) tieni({ testo: messaggio.value.trim() }); else messaggio.value = p.testo; });
  // Riscritti qui valgono per questa partita; svuotati tornano quelli di «I miei messaggi».
  const conferma = el("textarea", { rows: 3, "data-testo": "conferma" }, confermaTesto());
  conferma.addEventListener("input", () => { p.confermaTesto = conferma.value.trim() || null; });
  conferma.addEventListener("change", () => { tieni({ confermaTesto: conferma.value.trim() || null }); if (!p.confermaTesto) conferma.value = confermaTesto(); });
  const trovato = el("textarea", { rows: 2, "data-testo": "trovato" }, trovatoTesto());
  trovato.addEventListener("input", () => { p.trovatoTesto = trovato.value.trim() || null; });
  trovato.addEventListener("change", () => { tieni({ trovatoTesto: trovato.value.trim() || null }); if (!p.trovatoTesto) trovato.value = trovatoTesto(); });
  const riapriBtn = el("button.btn", { type: "button", onclick: riapri }, icon("ripeti"), "Riapri");
  // Lo stesso messaggio, senza nome, a più chat insieme: WhatsApp chiede a chi mandarlo.
  const insiemeBtn = el("button.btn", { type: "button", title: "Lo stesso messaggio, senza il nome, a più chat: le scegli in WhatsApp", onclick: () => {
    window.open(linkWhatsApp("", perNome(p.testo, "", "")), "_blank", "noopener");
    // Chi è su Telegram resta da scrivere: lì ognuno ha la sua chat.
    salva({ inviti: p.inviti.map((i) => (i.stato === "da_mandare" && !suTelegram(giocatoreDi(i.pid)) ? { ...i, stato: "mandato", quando: Date.now() } : i)) });
  } }, icon("persone"), "A tutti insieme");

  let sheet = null;
  sheet = openSheet({
    title: fissata() ? "Partita fissata" : "Partita da fissare",
    body: [
      corpo,
      el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", "aria-label": "Elimina partita", onclick: () => { sheet.close(); eliminaPartita(p, togliEvento); } }, icon("cestino")),
        riapriBtn, insiemeBtn),
    ],
    confirmLabel: prossima()?.etichetta || "Fatto",
    onConfirm: () => {
      const da = prossima();
      if (!da) return true;
      window.open(da.href, "_blank", "noopener"); // dentro il tocco: WhatsApp (o Telegram) si apre sulla chat
      da.fatto();
      return false; // il foglio resta: tornando c'è la persona dopo
    },
  });
  disegna();
  // Le risposte lette su Telegram arrivano sulla partita mentre il foglio è aperto: la pagina le porta qui.
  const attendeTelegram = () => !fissata() && p.inviti.some((i) => i.stato === "mandato" && suTelegram(giocatoreDi(i.pid)));
  partitaAperta = {
    id: p.id,
    ridisegna: () => { if (sheet.aperto()) disegna(); },
    arriva: (nuova) => { if (!sheet.aperto()) { partitaAperta = null; return; } if (JSON.stringify(nuova.lette || null) !== JSON.stringify(p.lette || null)) { p.lette = nuova.lette || null; disegna(); } },
  };
  // All'apertura, e ogni volta che torni nell'app con il foglio aperto (dopo aver scritto su Telegram): leggi subito.
  if (attendeTelegram()) leggiTelegram();
  const alRitorno = () => { if (!sheet.aperto()) { document.removeEventListener("visibilitychange", alRitorno); return; } if (!document.hidden && attendeTelegram()) leggiTelegram(); };
  document.addEventListener("visibilitychange", alRitorno);
  return sheet;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** «a Luca», «ad Anna» */
const aChi = (nome) => { const n = nomeProprio(nome); return `${/^a/i.test(n) ? "ad" : "a"} ${n}`; };

function eliminaPartita(p, togliEvento) {
  remove(PARTITE, p.id);
  if (p.evento?.id) { togliEvento(); toast("Partita eliminata, anche dal calendario"); return; }
  const { id: _id, ownerUid, householdId, visibility, createdAt, updatedAt, ...dati } = p;
  toast("Partita eliminata", { ms: 5000, azione: { label: "Annulla", fn: () => create(PARTITE, dati, VIS.PRIVATE) } });
}

// ───────────── Pagina ─────────────

export function mount(container) {
  let scheda = leggi(CHIAVE_SCHEDA, "partite") === "giocatori" ? "giocatori" : "partite";
  const dati = attesa(["giocatori", "partite", "prefs"], () => render());
  const schede = el("div.segmenti.segmenti--schede");
  const corpo = el("div");
  const piu = fab("Voglio giocare", () => {
    if (scheda === "giocatori") { apriGiocatore(); return; }
    if (!stato.giocatori.length) { scegli("giocatori"); toast("Prima aggiungi chi gioca con te"); apriGiocatore(); return; }
    apriVoglio();
  });
  contesto(container, "");

  function scegli(s) { scheda = s; scrivi(CHIAVE_SCHEDA, s); render(); }

  function rigaPartita(p) {
    const q = quandoPartita(p);
    const fatta = passata(p);
    const fissata = p.stato === "fissata";
    const titolo = fissata ? `${cap(oraInFrase(p.ora))} con ${nomeProprio(p.conNome)}` : (p.orari || []).map(orarioBreve).join(" · ");
    const sotto = fissata
      ? [p.luogo || null, fatta ? null : p.campo ? "campo prenotato" : "campo da prenotare"].filter(Boolean).join(" · ")
      : fatta ? "non fissata" : invitiInFrase(p);
    return el("div.riga.riga--task.riga--a-capo", { "data-id": p.id, "data-stato": p.stato, onclick: () => apriPartita(p) },
      colonnaGiorno(q),
      el("div.testo", {}, el("b", {}, titolo), sotto ? el("span", { class: fissata && !fatta && !p.campo ? "tardi" : "" }, sotto) : null),
      icon("freccia", "riga__freccia"));
  }

  // Il quadro in cima (15/12, richiesta di Mattia): il prossimo campo libero nelle ore in cui gioca di solito, e i
  // successivi. Si leggono i prossimi sette giorni all'apertura; un tocco apre «Voglio giocare» con quell'ora scelta.
  let campiPagina = "";  // "" | "leggo" | l'errore in parole
  let chiesti = "";
  function leggiQuadro() {
    const p = stato.prefs;
    if (!p.circolo) return;
    const giorni = Array.from({ length: 7 }, (_, n) => isoGiorno(new Date(Date.now() + n * 864e5)));
    const cosa = `${p.durata}|${giorni.join()}`;
    if (chiesti === cosa || giorni.every((g) => campiDi(g, p.durata) !== undefined)) return;
    chiesti = cosa;
    campiPagina = "leggo";
    leggiCampi(giorni, p.durata).then(() => { campiPagina = ""; })
      .catch((e) => { console.warn("tennis: campi", e); campiPagina = erroreCampi(e); })
      .finally(() => { if (container.isConnected) render(); });
  }
  function quadro() {
    const p = stato.prefs;
    if (!p.circolo || !dati.ha("prefs")) return [];
    leggiQuadro();
    const eventi = statoGoogle().permessi?.calendario ? eventiNoti() || [] : [];
    const letti = Array.from({ length: 7 }, (_, n) => isoGiorno(new Date(Date.now() + n * 864e5))).some((g) => campiDi(g, p.durata) !== undefined);
    if (!letti) return [el("div.tennis__quadro.tennis__quadro--attesa", { "data-quadro": "" }, el("small", {}, "Campi liberi"),
      el("p", {}, campiPagina && campiPagina !== "leggo" ? `Campi non letti: ${campiPagina}.` : "Leggo i campi del circolo…"))];
    const liberi = prossimiCampi({ prefs: p, eventi, campiDel: (g) => campiDi(g, p.durata) });
    const apri = (x) => () => {
      if (!stato.giocatori.length) { scegli("giocatori"); toast("Prima aggiungi chi gioca con te"); apriGiocatore(); return; }
      apriVoglio({ orario: { giorno: x.giorno, ora: x.fascia } });
    };
    if (!liberi.length) return [el("div.tennis__quadro", { "data-quadro": "" }, el("small", {}, "Campi liberi"),
      el("p", {}, "Nei prossimi sette giorni nessun campo libero nelle ore in cui giochi di solito."))];
    const [primo, ...poi] = liberi;
    return [el("div.tennis__quadro", { "data-quadro": "" },
      el("small", {}, "Prossimo campo libero"),
      el("button.tennis__quadro-primo", { type: "button", "data-libero": chiave(primo), onclick: apri(primo) },
        el("b", {}, cap(orarioInFrase(primo))), el("span", {}, `${primo.nomi.join(", ")} · per ${durataInFrase(p.durata)}`), icon("freccia")),
      poi.length ? el("div.tennis__quadro-poi", {}, el("small", {}, "Poi"),
        ...poi.slice(0, 5).map((x) => el("button", { type: "button", "data-libero": chiave(x), title: x.nomi.join(", "), onclick: apri(x) }, orarioBreve(x))),
        poi.length > 5 ? el("span", {}, `e altri ${poi.length - 5}`) : null) : null)];
  }

  function partite() {
    const perData = (a, b) => (quandoPartita(a)?.getTime() || 0) - (quandoPartita(b)?.getTime() || 0);
    const vive = stato.partite.filter((p) => !passata(p)).sort(perData);
    const fissate = vive.filter((p) => p.stato === "fissata");
    const aperte = vive.filter((p) => p.stato !== "fissata");
    const vecchie = stato.partite.filter((p) => passata(p)).sort((a, b) => perData(b, a)).slice(0, 12);
    return [
      ...quadro(),
      !vive.length && dati.ha("partite") ? vuoto("Nessuna partita in vista", stato.giocatori.length
        ? "Tocca + e scegli quando: i messaggi sono già scritti."
        : "Comincia dalla scheda Giocatori: aggiungi chi gioca con te.") : null,
      fissate.length ? fascia("In programma") : null,
      ...fissate.map(rigaPartita),
      aperte.length ? fascia("Da fissare") : null,
      ...aperte.map(rigaPartita),
      vecchie.length ? fascia("Passate") : null,
      ...vecchie.map(rigaPartita),
      fascia("Abitudini"),
      el("div.riga.riga--a-capo", { "data-id": "abitudini", onclick: () => apriAbitudini(render) },
        el("div.pallino", {}, icon("orologio")),
        el("div.testo", {}, el("b", {}, "Quando gioco di solito"), el("span", {}, [abitudiniInFrase(stato.prefs), stato.prefs.luogo || null].filter(Boolean).join(" · "))),
        icon("freccia", "riga__freccia")),
      el("div.riga.riga--a-capo", { "data-id": "circolo", onclick: () => apriCircolo(render) },
        el("div.pallino", {}, icon("racchetta")),
        el("div.testo", {}, el("b", {}, "Il circolo"), el("span", {}, stato.prefs.circolo ? "collegato: vedi i campi liberi quando scegli l'ora" : "collega il sito dove prenoti per vedere i campi liberi")),
        icon("freccia", "riga__freccia")),
      el("div.riga.riga--a-capo", { "data-id": "telegram", onclick: () => apriTelegram(render) },
        el("div.pallino", {}, icon("telegram")),
        el("div.testo", {}, el("b", {}, "Telegram"), el("span", { class: stato.prefs.telegram?.scaduta ? "tardi" : "" }, stato.prefs.telegram?.scaduta ? "da ricollegare: le risposte non si leggono più"
          : stato.prefs.telegram ? "collegato: leggo le risposte dei giocatori a cui scrivi lì" : "collegalo per leggere le risposte dei giocatori a cui scrivi lì")),
        icon("freccia", "riga__freccia")),
      el("div.riga.riga--a-capo", { "data-id": "messaggi", onclick: () => apriMessaggi(render) },
        el("div.pallino", {}, icon("messaggio")),
        el("div.testo", {}, el("b", {}, "I miei messaggi"), el("span", {}, `${quanti(stato.prefs.messaggi.inviti.length, "un invito", "inviti, uno a caso")} · conferma · già trovato`)),
        icon("freccia", "riga__freccia")),
    ];
  }

  function giocatori() {
    if (!stato.giocatori.length) {
      return dati.ha("giocatori") ? [vuoto("Ancora nessun giocatore", "Tocca + e scrivi il nome: se è tra i tuoi contatti, il numero arriva da lì.")] : [];
    }
    return [...stato.giocatori].sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map((g) => el("div.riga.riga--a-capo", { "data-id": g.id, onclick: () => apriGiocatore(g) },
      el("div.pallino", {}, icon("persona")),
      el("div.testo", {}, el("b", {}, g.nome, g.soprannome ? el("small", {}, ` «${g.soprannome}»`) : null), el("span", {}, sottoGiocatore(g, stato.partite))),
      icon("freccia", "riga__freccia")));
  }

  function render() {
    if (!dati.pronta()) return;
    schede.replaceChildren(...[["partite", "Agenda"], ["giocatori", "Giocatori"]].map(([v, t]) => el("button.pillola", {
      type: "button", class: scheda === v ? "on" : "", "data-scheda": v, onclick: () => scegli(v),
    }, t)));
    piu.setAttribute("aria-label", scheda === "giocatori" ? "Nuovo giocatore" : "Voglio giocare");
    piu.title = piu.getAttribute("aria-label");
    corpo.replaceChildren(...(scheda === "giocatori" ? giocatori() : partite()).filter(Boolean));
    if (dati.ha("partite") && dati.ha("giocatori")) {
      const vive = stato.partite.filter((p) => !passata(p));
      const aperte = vive.filter((p) => p.stato !== "fissata").length;
      const prossima = vive.filter((p) => p.stato === "fissata").sort((a, b) => quandoPartita(a) - quandoPartita(b))[0];
      contesto(container, [
        prossima ? `giochi ${orarioInFrase(prossima)} con ${nomeProprio(prossima.conNome)}` : null,
        aperte ? quanti(aperte, "una partita da fissare", "partite da fissare") : null,
        !prossima && !aperte ? (stato.giocatori.length ? "niente in programma" : "") : null,
      ].filter((x) => x != null).join(" · "));
    }
  }

  container.classList.add("veste-tessere");
  container.append(schede, corpo, piu);
  leggiAbitudini().then((p) => { stato.prefs = p; }).catch((e) => console.warn("tennis: abitudini", e)).finally(() => { dati.arriva("prefs"); render(); });
  const stop1 = watchVisible(GIOCATORI, {}, (docs) => { stato.giocatori = docs; dati.arriva("giocatori"); render(); });
  const stop2 = watchVisible(PARTITE, {}, (docs) => {
    stato.partite = docs; dati.arriva("partite"); render();
    const sua = partitaAperta && docs.find((p) => p.id === partitaAperta.id);
    if (sua) partitaAperta.arriva(sua);
  });
  return () => { stop1(); stop2(); dati.ferma(); piu.remove(); container.classList.remove("veste-tessere"); };
}
