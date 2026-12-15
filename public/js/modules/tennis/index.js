// Tennis (14/12, richiesta di Mattia): le persone con cui gioca e gli inviti a giocare, con i messaggi per WhatsApp o Telegram (16/12: si sceglie per persona)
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
// Tutto privato di chi lo scrive. Regole, frasi e testi in core/tennis.js.
import { el, icon, toast, fascia, vuoto, fab, colonnaGiorno, attesa, contesto, isoGiorno, nomeProprio, quanti } from "../../core/ui.js";
import { doc, getDoc, updateDoc } from "https://www.gstatic.com/firebasejs/11.3.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/11.3.0/firebase-functions.js";
import { db, functions } from "../../core/firebase.js";
import { session } from "../../core/auth.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { openSheet, campo } from "../../components/sheet.js";
import { persone as personeRubrica } from "../../core/rubrica.js";
import { cercaContatti, caricaContatti, suContatti } from "../../core/contatti-google.js";
import { statoGoogle } from "../../core/google.js";
import { eventiNoti, leggiEventi, scriviEventi, creaEvento, eliminaEvento, calendariNoti } from "../../core/calendario.js";
import {
  ORE_POSSIBILI, SETTIMANA, nomeGiorno, abitudini, abitudiniInFrase, chiave, inizioDi, proponibile, giorniProposti, giornoEsteso,
  orariInFrase, orarioInFrase, orarioBreve, oraInFrase, durataInFrase, unInvito, testoInvito, testoConferma, testoTrovato, perNome, campiPer, prossimiCampi,
  CANALI, canaleDi, nomeCanale, utenteTelegram, linkMessaggio, quandoPartita, passata, STATI, invitiInFrase, sottoGiocatore, perInvito,
  inizioTc, tcInFrase, elencoNomi,
} from "../../core/tennis.js";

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

// ───────────── TC Matchmaking (16/12) ─────────────

// L'app del circolo in cui un gruppo di soci trova un match: collegata con il codice della scheda di TC Matchmaking
// (lo tiene il server, function `matchmaking`). Da qui: i tuoi match di là in Agenda, le conferme, e «Voglio giocare»
// che pubblica anche sulla bacheca. Degli altri giocatori arrivano solo i nomi.
const mmFn = httpsCallable(functions, "matchmaking", { timeout: 70000 });
// Ciò che si sa dei match di là: letto all'apertura della pagina e dopo ogni azione; vale un minuto.
const tc = { match: null, app: "", errore: "", quando: 0, inLettura: null };
let ridisegnaPagina = null; // la pagina montata: dopo un'azione su TC Matchmaking da un foglio, si ridisegna coi match riletti
const erroreTc = (e) => (e?.details?.motivo === "codice" ? "il codice non vale più: ricollega TC Matchmaking"
  : e?.details?.motivo === "accesso" ? "in TC Matchmaking il tuo accesso non è attivo" : e?.details?.motivo === "collegamento" ? "TC Matchmaking non è collegato"
  : e?.message && e?.details?.motivo && !["rete", "risposta"].includes(e.details.motivo) ? e.message : "TC Matchmaking non risponde");
/** Rilegge i tuoi match di TC Matchmaking (se non sono freschi, o `forza`). Ridisegna con `poi` quando arrivano. */
function leggiTc(poi, forza = false) {
  if (!stato.prefs.tc) return;
  if (!forza && (tc.inLettura || Date.now() - tc.quando < 60e3)) return;
  tc.inLettura = mmFn({ azione: "miei" }).then(({ data }) => { tc.match = data.match || []; tc.app = data.app || ""; tc.errore = ""; })
    .catch((e) => { console.warn("tennis: tc", e); tc.errore = erroreTc(e); })
    .finally(() => { tc.quando = Date.now(); tc.inLettura = null; poi?.(); });
}
const appTc = (giorno = "") => {
  const base = tc.app || (stato.prefs.tc ? `https://${stato.prefs.tc.progetto}.web.app/` : "");
  return base && giorno ? `${base}?giorno=${giorno}` : base;
};
/** Un'azione su TC Matchmaking; → true se è andata (se no un avviso in parole). */
async function azioneTc(dati, fatto) {
  try { await mmFn(dati); if (fatto) toast(fatto); return true; }
  catch (e) { console.warn("tennis: tc", dati.azione, e); toast(`Su TC Matchmaking no: ${erroreTc(e)}`, { ms: 5000 }); return false; }
}

/** Il collegamento: il codice dalla scheda di TC Matchmaking; da collegato, se «Voglio giocare» pubblica anche lì, e «Scollega». */
function apriTc(onFatto) {
  const t = stato.prefs.tc;
  if (!t) {
    const codice = el("input", { type: "text", placeholder: "tcm:…", autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
    return openSheet({
      title: "TC Matchmaking",
      body: [
        el("p.meta", { style: "margin:14px 0 4px" }, "In TC Matchmaking apri La mia scheda → App collegata → Collega un'app, copia il codice e incollalo qui. Da Partite vedi i tuoi match di là, confermi chi si unisce, e «Voglio giocare» li pubblica anche sulla bacheca. Degli altri giocatori arrivano solo i nomi."),
        campo("Codice", codice),
      ],
      confirmLabel: "Collega",
      onConfirm: async () => {
        if (!codice.value.trim()) { codice.focus(); return false; }
        let data;
        try { ({ data } = await mmFn({ azione: "collega", codice: codice.value.trim() })); }
        catch (e) {
          console.warn("tennis: tc collega", e);
          toast(e?.details?.motivo === "forma" ? "Il codice comincia con «tcm:»: copialo intero" : e?.details?.motivo === "codice" ? "TC Matchmaking non riconosce il codice: fanne uno nuovo" : `Non collegato: ${erroreTc(e)}`, { ms: 5000 });
          codice.focus();
          return false;
        }
        if (!(await salvaAbitudini(abitudini({ ...stato.prefs, tc: { nome: data.nome, progetto: data.progetto, bacheca: true } })))) return false;
        tc.quando = 0; tc.app = data.app;
        onFatto?.();
        toast(`TC Matchmaking collegato: sei ${nomeProprio(data.nome) || "dentro"}`);
      },
    });
  }
  let bacheca = t.bacheca;
  const riga = el("div.riga", { "data-bacheca": "" });
  const disegna = () => riga.replaceChildren(el("div.testo", {}, el("b", {}, "Pubblica anche sulla bacheca"), el("span", {}, "«Voglio giocare» mette i tuoi orari anche su TC Matchmaking (lo puoi togliere ogni volta)")),
    el("button.spunta", { type: "button", class: bacheca ? "on" : "", "aria-pressed": bacheca ? "true" : "false", "aria-label": "Pubblica anche sulla bacheca" }, bacheca ? icon("spunta") : null));
  riga.onclick = () => { bacheca = !bacheca; disegna(); };
  disegna();
  const sheet = openSheet({
    title: "TC Matchmaking",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, `Collegato come ${t.nome || "te"}.`),
      riga,
      appTc() ? el("a.riga__link", { href: appTc(), target: "_blank", rel: "noopener" }, "Apri TC Matchmaking", icon("freccia")) : null,
      el("div.foglio__piede", {},
        el("button.btn", { type: "button", "data-scollega-tc": "", onclick: async () => {
          try { await mmFn({ azione: "scollega" }); } catch (e) { console.warn("tennis: tc", e); toast("Non sono riuscito a scollegare: riprova"); return; }
          tc.match = null; tc.quando = Date.now(); tc.errore = ""; // niente letture finché le abitudini non dicono scollegato
          if (!(await salvaAbitudini(abitudini({ ...stato.prefs, tc: null })))) return;
          sheet.close(); onFatto?.(); toast("TC Matchmaking scollegato");
        } }, "Scollega")),
    ],
    onConfirm: async () => {
      if (!(await salvaAbitudini(abitudini({ ...stato.prefs, tc: { ...t, bacheca } })))) return false;
      onFatto?.();
    },
  });
  return sheet;
}

/**
 * Un match di TC Matchmaking: quando, chi si è unito e, se è tuo, «Conferma» per ciascuno, «Chiudi» o «Riapri», «Elimina».
 * `onCambio` ridisegna la pagina dopo un'azione (i match si rileggono).
 */
function apriMatchTc(m0, onCambio) {
  let m = m0;
  const corpo = el("div.tennis-partita");
  const rileggi = () => { tc.quando = 0; leggiTc(() => { m = (tc.match || []).find((x) => x.id === m.id) || m; disegna(); onCambio?.(); }, true); };
  const parola = (testo, onclick, accento = false, icona = null) => el("button.tennis__parola", { type: "button", class: accento ? "tennis__parola--accento" : "", onclick }, icona ? icon(icona) : null, testo);
  function disegna() {
    const mio = m.ruolo === "autore";
    const confermati = m.adesioni.filter((a) => a.confermato).length;
    const frase = tcInFrase(m);
    corpo.replaceChildren(...[
      el("p.tennis__quando", {}, `${cap(giornoEsteso(m.giorno))}, ${m.dalle}–${m.alle}`),
      el("p.meta", {}, [m.tipo === "doppio" ? "Doppio" : "Singolare", m.campo || "campo da decidere", m.prenotato ? "campo prenotato" : null, mio ? null : `match di ${m.autore}`].filter(Boolean).join(" · ")),
      m.nota ? el("p.meta", {}, `«${m.nota}»`) : null,
      fascia(mio ? "Chi si unisce" : "A che punto è"),
      !mio ? el("div.riga", {}, el("div.testo", {}, el("b", {}, frase.sotto))) : null,
      mio && !m.adesioni.length ? el("div.riga", {}, el("div.testo", {}, el("span", {}, "Nessuno si è ancora unito: quando succede ti arriva una notifica."))) : null,
      ...(mio ? m.adesioni.map((a) => el("div.riga.tennis__invito", { "data-chi": a.chi, "data-stato": a.confermato ? "si" : "mandato" },
        el("div.testo", {}, el("b", {}, a.nome), el("span", {}, [a.confermato ? "confermato: gioca con te" : "si unisce", a.messaggio ? `«${a.messaggio}»` : null].filter(Boolean).join(" · "))),
        el("div.tennis__parole.tennis__parole--sotto", {},
          a.confermato ? parola("Togli conferma", async () => { if (await azioneTc({ azione: "sconferma", id: m.id, chi: a.chi }, "Conferma tolta: il match è di nuovo aperto")) rileggi(); }, false, "ripeti")
            : confermati < m.posti ? parola("Conferma", async () => { if (await azioneTc({ azione: "conferma", id: m.id, chi: a.chi }, `${nomeProprio(a.nome)} riceve la conferma`)) rileggi(); }, true, "spunta") : null))) : []),
      appTc(m.giorno) ? el("a.riga__link", { href: appTc(m.giorno), target: "_blank", rel: "noopener" }, "Apri in TC Matchmaking", icon("freccia")) : null,
    ].filter(Boolean));
    chiudiBtn.hidden = !mio;
    chiudiBtn.lastChild.textContent = m.stato === "aperto" ? "Chiudi" : "Riapri";
    eliminaBtn.hidden = !mio;
  }
  const chiudiBtn = el("button.btn", { type: "button", "data-chiudi-tc": "", onclick: async () => {
    if (await azioneTc({ azione: "stato", ids: [m.id], stato: m.stato === "aperto" ? "chiuso" : "aperto" }, m.stato === "aperto" ? "Match chiuso: gli altri non lo vedono più" : "Match riaperto")) rileggi();
  } }, icon("ripeti"), "Chiudi");
  const eliminaBtn = el("button.btn.btn--pericolo", { type: "button", "aria-label": "Elimina il match", onclick: async () => {
    if (await azioneTc({ azione: "elimina", ids: [m.id] }, "Match eliminato: chi si era unito riceve un avviso")) { sheet.close(); rileggi(); }
  } }, icon("cestino"));
  const sheet = openSheet({
    title: "Su TC Matchmaking",
    body: [corpo, el("div.foglio__piede", {}, eliminaBtn, chiudiBtn)],
    confirmLabel: "Fatto",
    onConfirm: () => true,
  });
  disegna();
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
  // Dove gli scrivi (16/12): WhatsApp o Telegram, persona per persona. Su Telegram, se dal numero non si trova, il suo utente.
  let canale = canaleDi(g);
  const telegram = el("input", { value: g.telegram || "", placeholder: "@utente, se dal numero non lo trova", autocomplete: "off", autocapitalize: "none", enterkeyhint: "done" });
  const campoTelegram = campo("Utente Telegram", telegram);
  campoTelegram.hidden = canale !== "telegram";
  campoTelegram.dataset.telegram = "";
  const dove = el("div.campo", { "data-canale": "" }, el("label", {}, "Gli scrivo su"), parole(CANALI, canale, (v) => { canale = v; campoTelegram.hidden = v !== "telegram"; }));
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
      campoTelegram,
      campo("Livello", livello),
      campo("Note", note),
      esistente ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); eliminaGiocatore(esistente); } }, icon("cestino"), "Elimina"),
        esistente.telefono || utenteTelegram(esistente.telegram) ? el("a.btn", { href: linkMessaggio(esistente, ""), target: "_blank", rel: "noopener", "data-chat": canaleDi(esistente) }, icon("messaggio"), nomeCanale(esistente)) : null,
        el("button.btn", { type: "button", "data-invita": "", onclick: () => { sheet.close(); setTimeout(() => apriVoglio({ invita: [esistente.id] }), 0); } }, icon("racchetta"), "Invita"),
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      smetti();
      const dati = { nome: nome.value.trim().replace(/\s+/g, " "), soprannome: soprannome.value.trim().replace(/\s+/g, " "), telefono: telefono.value.trim(), canale, telegram: utenteTelegram(telegram.value), livello: livello.value.trim(), note: note.value.trim(), ...legame };
      if (!dati.nome) { nome.focus(); return false; }
      if (canale === "telegram" && telegram.value.trim() && !dati.telegram) { toast("L'utente di Telegram si scrive come @nome"); telegram.focus(); return false; }
      if (esistente) { update(GIOCATORI, esistente.id, dati); toast("Giocatore aggiornato"); }
      else { create(GIOCATORI, dati, VIS.PRIVATE); toast(dati.telefono ? "Giocatore aggiunto" : "Giocatore aggiunto, senza numero"); }
    },
  });
  for (const c of [nome, soprannome, telefono, telegram, livello]) c.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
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
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Dove"), luogo),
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
      el("p.meta", { style: "margin:14px 0 4px" }, "Tra graffe ciò che cambia: {nome} chi lo riceve, {quando} gli orari, {dove} il posto. Con più inviti, ogni volta ne trovi uno a caso."),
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
  const durata = prefs.durata;   // sempre un'ora (16/12: la scelta della durata non serviva)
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
  // TC Matchmaking collegato (16/12): gli orari scelti anche sulla bacheca di là, un match per orario. Si può cercare
  // solo lì, senza scrivere a nessuno.
  let bacheca = !!prefs.tc?.bacheca;
  const rigaBacheca = el("div.riga", { "data-bacheca": "" });
  function disegnaBacheca() {
    rigaBacheca.replaceChildren(el("div.testo", {}, el("b", {}, "Anche sulla bacheca di TC Matchmaking"),
      el("span", {}, bacheca ? "un match per orario: chi si unisce lo confermi da qui" : "solo a chi scegli qui sopra")),
    el("button.spunta", { type: "button", class: bacheca ? "on" : "", "aria-pressed": bacheca ? "true" : "false", "aria-label": "Anche sulla bacheca di TC Matchmaking" }, bacheca ? icon("spunta") : null));
    rigaBacheca.classList.toggle("tennis__scelto", bacheca);
  }
  rigaBacheca.onclick = () => { bacheca = !bacheca; disegnaBacheca(); bottone(); };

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
        // I giorni in cui puoi (16/12, «evidenzia i giorni dove ci sono disponibilità»): col circolo letto, quante delle
        // tue ore senza impegni hanno un campo libero; senza circolo, quante ore sono senza impegni.
        const mie = x.ore.filter((o) => !o.occupato);
        const letti = prefs.circolo ? campiDi(x.giorno, durata) : undefined;
        const liberi = Array.isArray(letti) ? mie.filter((o) => campiPer(letti, o.ora, { esclusi: prefs.circolo.esclusi })?.inizio).length : null;
        const disponibile = liberi == null ? mie.length > 0 : liberi > 0;
        return el("button.tennis__di", { type: "button", role: "tab", "data-di": x.giorno, "aria-selected": x.giorno === aperto ? "true" : "false",
          "data-liberi": liberi == null ? null : String(liberi),
          class: [x.giorno === aperto ? "on" : "", disponibile ? "disponibile" : "libero", quante ? "scelto" : ""].join(" ").trim(),
          onclick: () => { aperto = x.giorno; disegnaQuando(); } },
          el("small", {}, colonnaBreve(x.data)), el("b", {}, String(x.data.getDate())),
          el("i", {}, quante ? quanti(quante, "1 ora", "ore") : liberi ? `${liberi} ${liberi === 1 ? "libero" : "liberi"}` : ""));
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
    if (b && sheet?.aperto()) b.lastChild.textContent = scelti.size && invitati.size ? `Scrivi ${aChi(nomeDi(daInvitare()[0]))}` : bacheca && !invitati.size ? "Pubblica" : "Scrivi";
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
  disegnaBacheca();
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
      fascia("Con chi"),
      chi,
      prefs.tc ? rigaBacheca : null,
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio"), testo),
      el("div.tennis__sotto-messaggio", {},
        el("p.meta", {}, "{nome} diventa il nome di ciascuno. Un tocco per persona: WhatsApp (o Telegram, per chi l'hai scelto) si apre col testo, tu premi invia."),
        prefs.messaggi.inviti.length > 1 ? el("button.tennis__parola", { type: "button", "data-altro-testo": "", onclick: () => { modello = unInvito(prefs.messaggi.inviti, modello); aMano = false; riscrivi(); if (!scelti.size) toast("Scegli un orario: il testo cambia"); } }, "Un altro testo") : null),
    ],
    confirmLabel: "Scrivi",
    onConfirm: () => {
      if (!scelti.size) { toast("Scegli almeno un orario"); return false; }
      const suBacheca = !!prefs.tc && bacheca;
      if (!invitati.size && !suBacheca) { toast("Scegli almeno una persona"); return false; }
      if (suBacheca && orari().length > 4) { toast("Sulla bacheca al più quattro orari"); return false; }
      const chi = daInvitare();
      const corpo = testo.value.trim() || scritto();
      // Dentro il tocco: la chat della prima persona si apre subito (WhatsApp o Telegram, com'è scelto per lei); le altre dal foglio della partita.
      if (chi.length) window.open(linkMessaggio(chi[0], perNome(corpo, chi[0].nome, chi[0].soprannome)), "_blank", "noopener");
      const dati = {
        orari: orari(), durata, luogo: prefs.luogo, testo: corpo,
        inviti: chi.map((g, n) => ({ pid: g.id, nome: g.nome, stato: n ? "da_mandare" : "mandato", quando: n ? null : Date.now() })),
        stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false,
      };
      const { id: nuovo } = create(PARTITE, dati, VIS.PRIVATE);
      // Sulla bacheca: un match per orario, a tuo nome; gli id restano nella partita (`tc`), che li chiude quando si fissa.
      if (suBacheca) {
        const campoDi = (o) => { const letti = prefs.circolo ? campiDi(o.giorno, durata) : null; return letti ? campiPer(letti, o.ora, { esclusi: prefs.circolo.esclusi })?.nomi?.[0] || "" : ""; };
        mmFn({ azione: "pubblica", orari: dati.orari.map((o) => ({ ...o, campo: campoDi(o) })), durata, tipo: "singolare" })
          .then(({ data }) => {
            if (data.pubblicati.length) update(PARTITE, nuovo, { tc: data.pubblicati });
            leggiTc(() => ridisegnaPagina?.(), true);
            const no = data.errori?.length ? ` (${data.errori.length} no: ${data.errori[0].errore})` : "";
            toast(data.pubblicati.length ? `Sulla bacheca di TC Matchmaking${no}` : `Sulla bacheca no: ${data.errori?.[0]?.errore || "riprova"}`, { ms: 4000 });
          })
          .catch((e) => { console.warn("tennis: tc pubblica", e); toast(`Sulla bacheca no: ${erroreTc(e)}`, { ms: 5000 }); });
      }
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
  const per = (testo, i) => linkMessaggio(giocatoreDi(i.pid), perNome(testo, i.nome, soprannomeDi(i.pid)));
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

  // I match messi sulla bacheca di TC Matchmaking da questa partita (16/12): fissata, si chiudono; riaperta, si riaprono.
  const idsTc = () => (p.tc || []).map((x) => x.id);
  const tcDiQui = () => (tc.match || []).filter((m) => idsTc().includes(m.id));
  function chiudiTc(stato_, tranne = null) {
    const ids = idsTc().filter((id) => id !== tranne);
    if (ids.length) azioneTc({ azione: "stato", ids, stato: stato_ }).then(() => leggiTc(() => { if (sheet?.aperto()) disegna(); ridisegnaPagina?.(); }, true));
  }

  async function fissa(pid, o, { nome = null, tcId = null } = {}) {
    const inv = nome ? { nome } : p.inviti.find((i) => i.pid === pid);
    chiede = null;
    salva({ stato: "fissata", giorno: o.giorno, ora: o.ora, con: pid, conNome: inv.nome, tcFissato: tcId,
      inviti: p.inviti.map((i) => (i.pid === pid ? { ...i, stato: "si", quando: Date.now() } : i)) });
    chiudiTc("chiuso", tcId);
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
    // Fissata con chi si era unito su TC Matchmaking: là la conferma si toglie; e i match di là tornano aperti.
    if (p.tcFissato && String(p.con || "").startsWith("tc:")) azioneTc({ azione: "sconferma", id: p.tcFissato, chi: p.con.slice(3) });
    if (idsTc().length) chiudiTc("aperto");
    salva({ stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false, confermaTesto: null, trovatoTesto: null, tcFissato: null,
      inviti: p.inviti.map((i) => (i.pid === p.con ? { ...i, stato: "mandato", confermato: false } : i.stato === "avvisato" ? { ...i, stato: "mandato" } : i)) });
    toast("Partita riaperta");
  }

  // Le azioni di una riga: una parola con la sua icona (15/12: spunta e × per le risposte, il messaggio per ciò che apre WhatsApp).
  const parola = (testo, onclick, accento = false, icona = null) => el("button.tennis__parola", { type: "button", class: accento ? "tennis__parola--accento" : "", onclick }, icona ? icon(icona) : null, testo);
  // Il collegamento si rifà al tocco: il testo può essere stato riscritto un attimo prima, senza ridisegnare.
  const apre = (testo, href, dopo, accento = false, icona = "messaggio") => el("a.tennis__parola", { class: accento ? "tennis__parola--accento" : "", href: href(), target: "_blank", rel: "noopener",
    onclick: (e) => { e.currentTarget.href = href(); setTimeout(dopo, 0); } }, icon(icona), testo);
  const si = (i) => () => { if (p.orari.length > 1) { chiede = i.pid; disegna(); } else fissa(i.pid, p.orari[0]); };

  // Ogni riga dice a che punto è quella persona e, a parole, cosa puoi fare; una risposta segnata si può sempre
  // cambiare (15/12: un «sì» toccato per sbaglio restava): «Cambia risposta» la riporta in attesa.
  const inAttesa = (i) => () => segna(i.pid, { stato: "mandato" });
  function rigaInvito(i) {
    let sotto = STATI[i.stato] || "";
    let azioni = [];
    if (fissata()) {
      if (i.pid === p.con) {
        sotto = i.confermato ? "disponibile: gioca con te · conferma mandata" : "disponibile: gioca con te";
        azioni = [apre(i.confermato ? "Conferma ancora" : "Manda la conferma", () => linkConferma(i), () => segna(i.pid, { confermato: true }), !i.confermato), parola("Cambia risposta", riapri, false, "ripeti")];
      } else if (i.stato === "mandato") { sotto = "non ha ancora risposto"; azioni = [apre("Avvisa che hai trovato", () => linkTrovato(i), () => segna(i.pid, { stato: "avvisato" }), true)]; }
      else if (i.stato === "avvisato") { sotto = "avvisato che hai già trovato"; azioni = [parola("Non l'ho avvisato", inAttesa(i), false, "ripeti")]; }
      else if (i.stato === "da_mandare") sotto = "non invitato";
      else if (i.stato === "no") { sotto = "non può"; azioni = [parola("Cambia risposta", inAttesa(i), false, "ripeti")]; }
    } else if (i.stato === "da_mandare") {
      sotto = "messaggio da mandare";
      azioni = [apre(`Scrivi su ${nomeCanale(giocatoreDi(i.pid))}`, () => linkInvito(i), () => segna(i.pid, { stato: "mandato", quando: Date.now() }), true)];
    } else if (i.stato === "mandato") {
      sotto = "messaggio mandato: cosa ha risposto?";
      azioni = [parola("Disponibile", si(i), true, "spunta"), parola("No", () => segna(i.pid, { stato: "no", quando: Date.now() }), false, "chiudi"), apre("Scrivi ancora", () => linkInvito(i), () => {})];
    } else if (i.stato === "no") {
      sotto = "non può";
      azioni = [parola("Cambia risposta", inAttesa(i), false, "ripeti")];
    }
    const sopra = soprannomeDi(i.pid);
    return el("div.riga.tennis__invito", { "data-pid": i.pid, "data-stato": i.stato },
      el("div.testo", {}, el("b", {}, i.nome, sopra && sopra !== nomeProprio(i.nome) ? el("small", {}, ` «${sopra}»`) : null), el("span", {}, sotto)),
      azioni.length ? el("div.tennis__parole.tennis__parole--sotto", {}, ...azioni) : null,
      chiede === i.pid ? el("div.tennis__quale", {}, el("span.etichetta-campo", {}, "Quando giocate?"),
        el("div.segmenti", { style: "padding-top:0;flex-wrap:wrap" }, ...p.orari.map((o) => el("button.pillola", { type: "button", onclick: () => fissa(i.pid, o) }, orarioBreve(o))),
          el("button.pillola", { type: "button", onclick: () => { chiede = null; disegna(); } }, "annulla"))) : null);
  }

  /** Sulla bacheca di TC Matchmaking: per ogni orario messo là, chi si è unito; da fissare, «Conferma» fissa la partita con lui. */
  function sezioneTc() {
    if (!idsTc().length) return [];
    const letti = tcDiQui();
    const righe = (p.tc || []).map((x) => {
      const m = letti.find((y) => y.id === x.id);
      const quando_ = orarioBreve({ giorno: x.giorno, ora: x.ora });
      if (!m) return el("div.riga", { "data-tc": x.id }, el("div.testo", {}, el("b", {}, quando_), el("span", {}, tc.match ? "non c'è più su TC Matchmaking" : tc.errore || "leggo…")));
      const attesa = m.adesioni.filter((a) => !a.confermato);
      return el("div.riga.tennis__invito", { "data-tc": x.id },
        el("div.testo", {}, el("b", {}, quando_), el("span", {}, tcInFrase(m).sotto)),
        !fissata() && m.stato === "aperto" && attesa.length ? el("div.tennis__parole.tennis__parole--sotto", {}, ...attesa.map((a) => el("button.tennis__parola.tennis__parola--accento", {
          type: "button", "data-conferma-tc": a.chi,
          onclick: async () => {
            if (!(await azioneTc({ azione: "conferma", id: m.id, chi: a.chi }))) return;
            fissa(`tc:${a.chi}`, { giorno: m.giorno, ora: m.dalle }, { nome: a.nome, tcId: m.id });
          } }, icon("spunta"), `Gioca con ${nomeProprio(a.nome)}`))) : null);
    });
    return [fascia("Sulla bacheca di TC Matchmaking", appTc() ? el("a", { href: appTc(p.tc[0].giorno), target: "_blank", rel: "noopener" }, "apri") : null), ...righe];
  }

  function disegna() {
    const fuori = stato.giocatori.filter((g) => !p.inviti.some((i) => i.pid === g.id));
    const campi = stato.prefs.sito ? el("a.riga__link", { href: stato.prefs.sito, target: "_blank", rel: "noopener" }, "Apri il sito dei campi", icon("freccia")) : null;
    corpo.replaceChildren(...[
      el("p.tennis__quando", {}, fissata() ? `${cap(orarioInFrase(p))} con ${p.conNome || "…"}` : cap(orariInFrase(p.orari))),
      (p.durata || 60) !== 60 || p.luogo ? el("p.meta", {}, [(p.durata || 60) !== 60 ? durataInFrase(p.durata) : null, p.luogo || null].filter(Boolean).join(" · ")) : null,
      !fissata() ? campi : null,
      fissata() ? el("div.riga.riga--task.tennis__campo", { "data-campo": p.campo ? "prenotato" : "da-prenotare", onclick: (e) => { if (!e.target.closest("a")) salva({ campo: !p.campo }); } },
        el("div.testo", {}, el("b", {}, p.campo ? "Campo prenotato" : "Campo da prenotare"), campi),
        el("button.spunta", { type: "button", class: p.campo ? "on" : "", "aria-label": p.campo ? "Campo non ancora prenotato" : "Segna il campo come prenotato", "aria-pressed": p.campo ? "true" : "false" },
          p.campo ? icon("spunta") : null)) : null,
      ...sezioneTc(),
      p.inviti.length ? fascia("Inviti") : null,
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
    insiemeBtn.hidden = fissata() || !p.inviti.some((i) => i.stato === "da_mandare");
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
  // Lo stesso messaggio, senza nome, a più chat insieme: WhatsApp chiede a chi mandarlo (Telegram, se chi manca è tutto lì).
  const insiemeBtn = el("button.btn", { type: "button", title: "Lo stesso messaggio, senza il nome, a più chat: le scegli tu", onclick: () => {
    const restano = p.inviti.filter((i) => i.stato === "da_mandare").map((i) => giocatoreDi(i.pid));
    const tutti = restano.length && restano.every((g) => canaleDi(g) === "telegram") ? "telegram" : "whatsapp";
    window.open(linkMessaggio({ canale: tutti }, perNome(p.testo, "", "")), "_blank", "noopener");
    salva({ inviti: p.inviti.map((i) => (i.stato === "da_mandare" ? { ...i, stato: "mandato", quando: Date.now() } : i)) });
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
      window.open(da.href, "_blank", "noopener"); // dentro il tocco: la chat si apre (WhatsApp o Telegram)
      da.fatto();
      return false; // il foglio resta: tornando c'è la persona dopo
    },
  });
  disegna();
  if (idsTc().length) leggiTc(() => { if (sheet.aperto()) disegna(); });
  return sheet;
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** «a Luca», «ad Anna» */
const aChi = (nome) => { const n = nomeProprio(nome); return `${/^a/i.test(n) ? "ad" : "a"} ${n}`; };

function eliminaPartita(p, togliEvento) {
  remove(PARTITE, p.id);
  // Anche i match messi sulla bacheca di TC Matchmaking (chi si era unito riceve un avviso): con «Annulla» la partita
  // torna, ma senza di loro.
  if (p.tc?.length) { azioneTc({ azione: "elimina", ids: p.tc.map((x) => x.id) }).then(() => leggiTc(() => ridisegnaPagina?.(), true)); p = { ...p, tc: null, tcFissato: null }; }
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
    if (!stato.giocatori.length && !stato.prefs.tc) { scegli("giocatori"); toast("Prima aggiungi chi gioca con te"); apriGiocatore(); return; }
    apriVoglio();
  });
  contesto(container, "");

  function scegli(s) { scheda = s; scrivi(CHIAVE_SCHEDA, s); render(); }

  function rigaPartita(p) {
    const q = quandoPartita(p);
    const fatta = passata(p);
    const fissata = p.stato === "fissata";
    const titolo = fissata ? `${cap(oraInFrase(p.ora))} con ${nomeProprio(p.conNome)}` : (p.orari || []).map(orarioBreve).join(" · ");
    // Messa anche sulla bacheca di TC Matchmaking: chi si è unito di là.
    const suTc = !fissata && !fatta && p.tc?.length ? (() => {
      const nomi = (tc.match || []).filter((m) => p.tc.some((x) => x.id === m.id)).flatMap((m) => m.adesioni.filter((a) => !a.confermato).map((a) => nomeProprio(a.nome)));
      return nomi.length ? `su TC: ${elencoNomi([...new Set(nomi)])} ${nomi.length === 1 ? "si unisce" : "si uniscono"}` : "sulla bacheca di TC";
    })() : null;
    const sotto = fissata
      ? [p.luogo || null, fatta ? null : p.campo ? "campo prenotato" : "campo da prenotare"].filter(Boolean).join(" · ")
      : fatta ? "non fissata" : [invitiInFrase(p) || null, suTc].filter(Boolean).join(" · ");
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
        el("b", {}, cap(orarioInFrase(primo))), el("span", {}, primo.nomi.join(", ")), icon("freccia")),
      // Gli altri in tessere verticali, come i giorni di «Voglio giocare» (16/12): il giorno sopra, l'ora sotto.
      poi.length ? el("div.tennis__quadro-poi", {}, el("small", {}, poi.length > 6 ? `Poi · e altri ${poi.length - 6}` : "Poi"),
        el("div.tennis__quadro-tessere", {}, ...poi.slice(0, 6).map((x) => { const d = new Date(`${x.giorno}T12:00:00`);
          return el("button", { type: "button", "data-libero": chiave(x), title: `${cap(orarioInFrase(x))}: ${x.nomi.join(", ")}`, onclick: apri(x) },
            el("small", {}, `${colonnaBreve(d)} ${d.getDate()}`), el("b", {}, x.ora)); }))) : null)];
  }

  /** I tuoi match di TC Matchmaking che non vengono da una partita di qui (proposti di là, o a cui ti sei unito). */
  function matchTc() {
    if (!stato.prefs.tc) return [];
    leggiTc(() => { if (container.isConnected) render(); });
    if (!tc.match) return tc.errore || tc.inLettura ? [fascia("Su TC Matchmaking"), el("div.riga", { "data-tc-stato": "" }, el("div.testo", {}, el("span", {}, tc.errore ? `Non letti: ${tc.errore}.` : "Leggo TC Matchmaking…")))] : [];
    const diQui = new Set(stato.partite.flatMap((p) => (p.tc || []).map((x) => x.id)));
    const ora = new Date();
    const loro = tc.match.filter((m) => !diQui.has(m.id) && inizioTc(m) > ora && (m.stato === "aperto" || m.adesioni.some((a) => a.confermato) || m.ruolo !== "autore"));
    if (!loro.length) return [];
    return [fascia("Su TC Matchmaking", appTc() ? el("a", { href: appTc(), target: "_blank", rel: "noopener" }, "apri") : null),
      ...loro.map((m) => { const f = tcInFrase(m);
        return el("div.riga.riga--task.riga--a-capo", { "data-tc": m.id, onclick: () => apriMatchTc(m, render) },
          colonnaGiorno(inizioTc(m)),
          el("div.testo", {}, el("b", {}, f.titolo), el("span", { class: f.daFare ? "tardi" : "" }, f.sotto)),
          icon("freccia", "riga__freccia")); })];
  }

  function partite() {
    const perData = (a, b) => (quandoPartita(a)?.getTime() || 0) - (quandoPartita(b)?.getTime() || 0);
    const vive = stato.partite.filter((p) => !passata(p)).sort(perData);
    const fissate = vive.filter((p) => p.stato === "fissata");
    const aperte = vive.filter((p) => p.stato !== "fissata");
    const vecchie = stato.partite.filter((p) => passata(p)).sort((a, b) => perData(b, a)).slice(0, 12);
    return [
      ...quadro(),
      !vive.length && dati.ha("partite") && !(stato.prefs.tc && tc.match?.length) ? vuoto("Nessuna partita in vista", stato.giocatori.length
        ? "Tocca + e scegli quando: i messaggi sono già scritti."
        : "Comincia dalla scheda Giocatori: aggiungi chi gioca con te.") : null,
      fissate.length ? fascia("In programma") : null,
      ...fissate.map(rigaPartita),
      aperte.length ? fascia("Da fissare") : null,
      ...aperte.map(rigaPartita),
      ...matchTc(),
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
      el("div.riga.riga--a-capo", { "data-id": "tc", onclick: () => apriTc(render) },
        el("div.pallino", {}, icon("persone")),
        el("div.testo", {}, el("b", {}, "TC Matchmaking"), el("span", {}, stato.prefs.tc ? `collegato${stato.prefs.tc.bacheca ? ": «Voglio giocare» pubblica anche sulla bacheca" : ""}` : "collega l'app del circolo per vedere qui i tuoi match di là")),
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

  container.append(schede, corpo, piu);
  ridisegnaPagina = render;
  leggiAbitudini().then((p) => { stato.prefs = p; }).catch((e) => console.warn("tennis: abitudini", e)).finally(() => { dati.arriva("prefs"); render(); });
  const stop1 = watchVisible(GIOCATORI, {}, (docs) => { stato.giocatori = docs; dati.arriva("giocatori"); render(); });
  const stop2 = watchVisible(PARTITE, {}, (docs) => { stato.partite = docs; dati.arriva("partite"); render(); });
  return () => { stop1(); stop2(); dati.ferma(); piu.remove(); if (ridisegnaPagina === render) ridisegnaPagina = null; };
}
