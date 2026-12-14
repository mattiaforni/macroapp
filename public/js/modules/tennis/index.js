// Tennis (14/12, richiesta di Mattia): le persone con cui gioca e gli inviti a giocare, con i messaggi per WhatsApp
// già scritti. Nel menu si chiama «Partite». Due schede in alto, a parole: «Agenda» e «Giocatori».
//
// «Voglio giocare» (il +): gli orari dei prossimi giorni tra cui scegliere — le abitudini della persona, con quelli
// già presi da un impegno del calendario segnati —, chi invitare (in cima chi non senti da più tempo) e il messaggio,
// che si scrive da solo dagli orari scelti e si può correggere. Poi, nel foglio della partita, un tocco per persona:
// «Scrivi a Luca» apre WhatsApp sulla sua chat col messaggio pronto (wa.me: l'invio lo fa sempre la persona, WhatsApp
// non lascia mandare da soli dal proprio numero). Le risposte si segnano con «Sì» o «No»; al sì la partita è fissata,
// finisce in calendario e restano da mandare la conferma a chi gioca e un «ho già trovato» agli altri.
// Tutto privato di chi lo scrive. Regole, frasi e testi in core/tennis.js.
import { el, icon, toast, fascia, vuoto, fab, colonnaGiorno, attesa, contesto, isoGiorno, nomeProprio, quanti } from "../../core/ui.js";
import { doc, getDoc, updateDoc } from "https://www.gstatic.com/firebasejs/11.3.0/firebase-firestore.js";
import { db } from "../../core/firebase.js";
import { session } from "../../core/auth.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { openSheet, campo } from "../../components/sheet.js";
import { persone as personeRubrica } from "../../core/rubrica.js";
import { cercaContatti, caricaContatti, suContatti } from "../../core/contatti-google.js";
import { statoGoogle } from "../../core/google.js";
import { eventiNoti, leggiEventi, scriviEventi, creaEvento, eliminaEvento, calendariNoti } from "../../core/calendario.js";
import {
  DURATE, ORE_POSSIBILI, abitudini, abitudiniInFrase, chiave, inizioDi, oraBreve, giorniProposti, orariInFrase, orarioInFrase,
  orarioBreve, oraInFrase, durataInFrase, testoInvito, testoConferma, testoTrovato, perNome, linkWhatsApp, quandoPartita, passata, STATI,
  invitiInFrase, sottoGiocatore, perInvito,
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
  const telefono = el("input", { value: g.telefono || "", type: "tel", inputmode: "tel", placeholder: "Per aprire la sua chat su WhatsApp", autocomplete: "off", enterkeyhint: "done" });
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
      campo("Telefono", telefono),
      campo("Livello", livello),
      campo("Note", note),
      esistente ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); eliminaGiocatore(esistente); } }, icon("cestino"), "Elimina"),
        esistente.telefono ? el("a.btn", { href: linkWhatsApp(esistente.telefono, ""), target: "_blank", rel: "noopener" }, icon("messaggio"), "WhatsApp") : null,
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      smetti();
      const dati = { nome: nome.value.trim().replace(/\s+/g, " "), telefono: telefono.value.trim(), livello: livello.value.trim(), note: note.value.trim(), ...legame };
      if (!dati.nome) { nome.focus(); return false; }
      if (esistente) { update(GIOCATORI, esistente.id, dati); toast("Giocatore aggiornato"); }
      else { create(GIOCATORI, dati, VIS.PRIVATE); toast(dati.telefono ? "Giocatore aggiunto" : "Giocatore aggiunto, senza numero"); }
    },
  });
  for (const c of [nome, telefono, livello]) c.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

function eliminaGiocatore(g) {
  remove(GIOCATORI, g.id);
  const { id: _id, ownerUid, householdId, visibility, createdAt, updatedAt, ...dati } = g;
  toast("Giocatore eliminato", { ms: 5000, azione: { label: "Annulla", fn: () => create(GIOCATORI, dati, VIS.PRIVATE) } });
}

// ───────────── Abitudini ─────────────

/** Quando e dove giochi di solito: da qui gli orari proposti in «Voglio giocare». */
function apriAbitudini(onSalvate) {
  const p = { ...stato.prefs, feriali: [...stato.prefs.feriali], festivi: [...stato.prefs.festivi] };
  const luogo = el("input", { value: p.luogo, placeholder: "Il circolo, come lo scrivi nei messaggi", autocomplete: "off" });
  const sito = el("input", { value: p.sito, type: "url", inputmode: "url", placeholder: "https://… la pagina dove prenoti i campi", autocomplete: "off" });
  function ore(quali) {
    const riga = el("div.tennis__ore.tennis__ore--tutte");
    const disegna = () => riga.replaceChildren(...ORE_POSSIBILI.map((o) => el("button.pillola", {
      type: "button", class: p[quali].includes(o) ? "on" : "", "data-ora": o,
      onclick: () => { p[quali] = p[quali].includes(o) ? p[quali].filter((x) => x !== o) : [...p[quali], o].sort(); disegna(); },
    }, oraBreve(o))));
    disegna();
    return riga;
  }
  return openSheet({
    title: "Quando gioco di solito",
    body: [
      el("p.meta", { style: "margin:14px 0 4px" }, "Gli orari che «Voglio giocare» ti propone nei prossimi giorni. Lì ne puoi sempre aggiungere altri."),
      el("div.campo", { "data-campo": "feriali" }, el("label", {}, "Dal lunedì al venerdì, alle"), ore("feriali")),
      el("div.campo", { "data-campo": "festivi" }, el("label", {}, "Sabato e domenica, alle"), ore("festivi")),
      el("div.campo", {}, el("label", {}, "Di solito per"), parole(DURATE, p.durata, (v) => { p.durata = v; })),
      campo("Dove", luogo),
      campo("Sito dei campi", sito),
    ],
    onConfirm: async () => {
      const indirizzo = sito.value.trim();
      if (indirizzo && !/^https:\/\/\S+$/.test(indirizzo)) { toast("L'indirizzo del sito comincia con https://"); sito.focus(); return false; }
      const nuove = abitudini({ ...p, luogo: luogo.value, sito: indirizzo });
      try { await updateDoc(doc(db, "users", session.user.uid), { tennis: nuove }); }
      catch (e) { console.warn("tennis: abitudini", e); toast("Non sono riuscito a salvare: riprova"); return false; }
      stato.prefs = nuove;
      onSalvate?.();
      toast("Abitudini salvate");
    },
  });
}

// ───────────── Voglio giocare ─────────────

/** Foglio per cercare una partita: orari, persone, messaggio. «Prepara» apre il foglio della partita, coi messaggi. */
export function apriVoglio() {
  const { giocatori, partite, prefs } = stato;
  let salta = 0;                 // 0 = i prossimi sette giorni, 7 = i sette dopo
  let durata = prefs.durata;
  const scelti = new Map();      // «giorno ora» → { giorno, ora }
  const altri = [];              // orari aggiunti a mano
  const invitati = new Set();
  let aMano = false;             // il messaggio è stato riscritto: non lo si rifà dagli orari
  let eventi = statoGoogle().permessi?.calendario ? eventiNoti() || [] : [];

  const quando = el("div.tennis__giorni");
  const chi = el("div");
  const testo = el("textarea", { rows: 3, placeholder: "Scegli gli orari: il messaggio si scrive da solo" });
  testo.addEventListener("input", () => { aMano = !!testo.value.trim(); });
  const giornoAltro = el("input", { type: "date", "aria-label": "Giorno", min: isoGiorno(new Date()) });
  const oraAltro = el("input", { type: "time", "aria-label": "Ora", step: 900 });

  const orari = () => [...scelti.values()];
  function riscrivi() { if (!aMano) testo.value = scelti.size ? testoInvito({ orari: orari(), durata, luogo: prefs.luogo }) : ""; }
  function tocca(o) {
    if (scelti.has(chiave(o))) scelti.delete(chiave(o)); else scelti.set(chiave(o), o);
    riscrivi();
    disegnaQuando();
  }

  function disegnaQuando() {
    const giorni = giorniProposti({ prefs, durata, eventi, salta, altri });
    quando.replaceChildren(...[
      ...giorni.map((g) => {
        const presi = g.ore.filter((x) => x.occupato);
        return el("div.tennis__giorno", { "data-giorno": g.giorno },
          colonnaGiorno(g.data),
          el("div.tennis__ore", {},
            ...g.ore.map((x) => el("button.pillola", {
              type: "button", "data-ora": x.ora, class: [scelti.has(chiave({ giorno: g.giorno, ora: x.ora })) ? "on" : "", x.occupato ? "occupata" : ""].join(" ").trim(),
              "aria-pressed": scelti.has(chiave({ giorno: g.giorno, ora: x.ora })) ? "true" : "false",
              title: x.occupato ? `Hai già: ${x.occupato}` : null,
              onclick: () => tocca({ giorno: g.giorno, ora: x.ora }),
            }, oraBreve(x.ora))),
            presi.length ? el("small.tennis__occupato", {}, `hai già: ${[...new Set(presi.map((x) => x.occupato))].join(", ")}`) : null,
          ));
      }),
      !giorni.length ? el("p.meta", { style: "padding:12px 0" }, "Nessun orario in questi giorni: aggiungine uno qui sotto, o cambia le abitudini.") : null,
    ].filter(Boolean));
  }

  function disegnaChi() {
    const ordinati = perInvito(giocatori, partite);
    chi.replaceChildren(...ordinati.map((g) => el("div.riga", { "data-id": g.id, class: invitati.has(g.id) ? "tennis__scelto" : "", onclick: () => { if (invitati.has(g.id)) invitati.delete(g.id); else invitati.add(g.id); disegnaChi(); } },
      el("div.testo", {}, el("b", {}, g.nome), el("span", {}, sottoGiocatore(g, partite))),
      el("button.spunta", { type: "button", class: invitati.has(g.id) ? "on" : "", "aria-label": invitati.has(g.id) ? `Togli ${g.nome}` : `Invita ${g.nome}`, "aria-pressed": invitati.has(g.id) ? "true" : "false" },
        invitati.has(g.id) ? icon("spunta") : null))));
  }

  function aggiungiAltro() {
    if (!giornoAltro.value || !oraAltro.value) { toast("Scrivi il giorno e l'ora"); return; }
    const o = { giorno: giornoAltro.value, ora: oraAltro.value };
    if (inizioDi(o) < new Date()) { toast("Quell'orario è già passato"); return; }
    if (!altri.some((x) => chiave(x) === chiave(o))) altri.push(o);
    scelti.set(chiave(o), o);
    oraAltro.value = "";
    riscrivi();
    disegnaQuando();
  }

  disegnaQuando();
  disegnaChi();
  const sheet = openSheet({
    title: "Voglio giocare",
    body: [
      el("div.fascia", {}, el("span", {}, "Quando"),
        el("button", { type: "button", "data-settimana": "", onclick: (e) => { salta = salta ? 0 : 7; e.currentTarget.textContent = salta ? "i prossimi giorni" : "la settimana dopo"; disegnaQuando(); } }, "la settimana dopo")),
      quando,
      el("div.tennis__altro", {}, giornoAltro, oraAltro, el("button.tennis__parola.tennis__parola--accento", { type: "button", onclick: aggiungiAltro }, "Aggiungi")),
      el("div.campo", { style: "margin-top:16px" }, el("label", {}, "Per"), parole(DURATE, durata, (v) => { durata = v; riscrivi(); disegnaQuando(); })),
      fascia("Con chi"),
      chi,
      el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio"), testo),
      el("p.meta.ricetta__aiuto", {}, "{nome} diventa il nome di ciascuno. Lo mandi tu, un tocco per persona, dal foglio che si apre dopo."),
    ],
    confirmLabel: "Prepara",
    onConfirm: () => {
      if (!scelti.size) { toast("Scegli almeno un orario"); return false; }
      if (!invitati.size) { toast("Scegli almeno una persona"); return false; }
      const dati = {
        orari: orari().sort((a, b) => chiave(a).localeCompare(chiave(b))), durata, luogo: prefs.luogo,
        testo: testo.value.trim() || testoInvito({ orari: orari(), durata, luogo: prefs.luogo }),
        inviti: perInvito(giocatori, partite).filter((g) => invitati.has(g.id)).map((g) => ({ pid: g.id, nome: g.nome, stato: "da_mandare", quando: null })),
        stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false,
      };
      const { id: nuovo } = create(PARTITE, dati, VIS.PRIVATE);
      // Il foglio della partita prende il posto di questo: lì ci sono i messaggi da mandare.
      setTimeout(() => apriPartita({ id: nuovo, ...dati }), 0);
    },
  });
  // Il calendario riletto: un impegno messo da poco segna la sua ora.
  if (statoGoogle().permessi?.calendario) leggiEventi().then((e) => { eventi = e; if (sheet.aperto()) disegnaQuando(); }).catch(() => {});
  return sheet;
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
  const telefonoDi = (pid) => stato.giocatori.find((g) => g.id === pid)?.telefono || "";
  const fissata = () => p.stato === "fissata";

  function salva(dati) { Object.assign(p, dati); update(PARTITE, p.id, dati); disegna(); }
  function segna(pid, cambi) { salva({ inviti: p.inviti.map((i) => (i.pid === pid ? { ...i, ...cambi } : i)) }); }

  const linkInvito = (i) => linkWhatsApp(telefonoDi(i.pid), perNome(p.testo, i.nome));
  const linkConferma = (i) => linkWhatsApp(telefonoDi(i.pid), perNome(testoConferma(p), i.nome));
  const linkTrovato = (i) => linkWhatsApp(telefonoDi(i.pid), perNome(testoTrovato(), i.nome));

  /** La prossima cosa da mandare: { etichetta, href, fatto() } o null. È il pulsante in basso a destra. */
  function prossima() {
    if (!fissata()) {
      const i = p.inviti.find((x) => x.stato === "da_mandare");
      return i ? { etichetta: `Scrivi ${aChi(i.nome)}`, href: linkInvito(i), fatto: () => segna(i.pid, { stato: "mandato", quando: Date.now() }) } : null;
    }
    const chi = p.inviti.find((x) => x.pid === p.con);
    if (chi && !chi.confermato) return { etichetta: `Conferma ${aChi(chi.nome)}`, href: linkConferma(chi), fatto: () => segna(chi.pid, { confermato: true }) };
    const altro = p.inviti.find((x) => x.pid !== p.con && x.stato === "mandato");
    return altro ? { etichetta: `Avvisa ${nomeProprio(altro.nome)}`, href: linkTrovato(altro), fatto: () => segna(altro.pid, { stato: "avvisato" }) } : null;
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
    salva({ stato: "aperta", giorno: null, ora: null, con: null, conNome: null, evento: null, campo: false,
      inviti: p.inviti.map((i) => (i.pid === p.con ? { ...i, stato: "mandato", confermato: false } : i.stato === "avvisato" ? { ...i, stato: "mandato" } : i)) });
    toast("Partita riaperta");
  }

  const parola = (testo, onclick, accento = false) => el("button.tennis__parola", { type: "button", class: accento ? "tennis__parola--accento" : "", onclick }, testo);
  const apre = (testo, href, dopo, accento = false) => el("a.tennis__parola", { class: accento ? "tennis__parola--accento" : "", href, target: "_blank", rel: "noopener", onclick: () => setTimeout(dopo, 0) }, testo);
  const si = (i) => () => { if (p.orari.length > 1) { chiede = i.pid; disegna(); } else fissa(i.pid, p.orari[0]); };

  function rigaInvito(i) {
    let sotto = STATI[i.stato] || "";
    let azioni = [];
    if (fissata()) {
      if (i.pid === p.con) { sotto = i.confermato ? "gioca con te · confermato" : "gioca con te"; azioni = [apre(i.confermato ? "Riscrivi" : "Conferma", linkConferma(i), () => segna(i.pid, { confermato: true }), !i.confermato)]; }
      else if (i.stato === "mandato") { sotto = "aspetta ancora una risposta"; azioni = [apre("Avvisa", linkTrovato(i), () => segna(i.pid, { stato: "avvisato" }), true)]; }
      else if (i.stato === "da_mandare") sotto = "non invitato";
      else if (i.stato === "si") sotto = "aveva detto sì";
    } else if (i.stato === "da_mandare") {
      azioni = [apre("Scrivi", linkInvito(i), () => segna(i.pid, { stato: "mandato", quando: Date.now() }), true)];
    } else if (i.stato === "mandato") {
      azioni = [parola("Sì", si(i), true), parola("No", () => segna(i.pid, { stato: "no", quando: Date.now() })), apre("Riscrivi", linkInvito(i), () => {})];
    } else if (i.stato === "no") {
      azioni = [parola("Sì", si(i))];
    }
    return el("div.riga.tennis__invito", { "data-pid": i.pid, "data-stato": i.stato },
      el("div.testo", {}, el("b", {}, i.nome), el("span", {}, sotto)),
      azioni.length ? el("div.tennis__parole", {}, ...azioni) : null,
      chiede === i.pid ? el("div.tennis__quale", {}, el("span.etichetta-campo", {}, "Quando giocate?"),
        el("div.segmenti", { style: "padding-top:0;flex-wrap:wrap" }, ...p.orari.map((o) => el("button.pillola", { type: "button", onclick: () => fissa(i.pid, o) }, orarioBreve(o))))) : null);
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
      !fissata() ? el("div.campo", { style: "margin-top:18px" }, el("label", {}, "Messaggio"), messaggio) : null,
    ].filter(Boolean));
    // Il pulsante in basso a destra dice sempre la prossima cosa da fare.
    const b = document.querySelector("#foglio .btn--conferma");
    if (b && sheet?.aperto()) b.lastChild.textContent = prossima()?.etichetta || "Fatto";
    const titolo = document.querySelector("#foglio .foglio__testa h2");
    if (titolo && sheet?.aperto()) titolo.textContent = fissata() ? "Partita fissata" : "Partita da fissare";
    riapriBtn.hidden = !fissata();
    insiemeBtn.hidden = fissata() || !p.inviti.some((i) => i.stato === "da_mandare");
  }

  const messaggio = el("textarea", { rows: 3 }, p.testo || "");
  messaggio.addEventListener("change", () => { if (messaggio.value.trim()) salva({ testo: messaggio.value.trim() }); else messaggio.value = p.testo; });
  const riapriBtn = el("button.btn", { type: "button", onclick: riapri }, icon("ripeti"), "Riapri");
  // Lo stesso messaggio, senza nome, a più chat insieme: WhatsApp chiede a chi mandarlo.
  const insiemeBtn = el("button.btn", { type: "button", title: "Lo stesso messaggio, senza il nome, a più chat: le scegli in WhatsApp", onclick: () => {
    window.open(linkWhatsApp("", perNome(p.testo, "")), "_blank", "noopener");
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
      window.open(da.href, "_blank", "noopener"); // dentro il tocco: WhatsApp si apre sulla chat
      da.fatto();
      return false; // il foglio resta: tornando c'è la persona dopo
    },
  });
  disegna();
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

  function partite() {
    const perData = (a, b) => (quandoPartita(a)?.getTime() || 0) - (quandoPartita(b)?.getTime() || 0);
    const vive = stato.partite.filter((p) => !passata(p)).sort(perData);
    const fissate = vive.filter((p) => p.stato === "fissata");
    const aperte = vive.filter((p) => p.stato !== "fissata");
    const vecchie = stato.partite.filter((p) => passata(p)).sort((a, b) => perData(b, a)).slice(0, 12);
    return [
      !vive.length && dati.ha("partite") ? vuoto("Nessuna partita in vista", stato.giocatori.length
        ? "Tocca + e scegli quando: i messaggi per WhatsApp sono già scritti."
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
    ];
  }

  function giocatori() {
    if (!stato.giocatori.length) {
      return dati.ha("giocatori") ? [vuoto("Ancora nessun giocatore", "Tocca + e scrivi il nome: se è tra i tuoi contatti, il numero arriva da lì.")] : [];
    }
    return [...stato.giocatori].sort((a, b) => (a.nome || "").localeCompare(b.nome || "")).map((g) => el("div.riga.riga--a-capo", { "data-id": g.id, onclick: () => apriGiocatore(g) },
      el("div.pallino", {}, icon("persona")),
      el("div.testo", {}, el("b", {}, g.nome), el("span", {}, sottoGiocatore(g, stato.partite))),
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
  leggiAbitudini().then((p) => { stato.prefs = p; }).catch((e) => console.warn("tennis: abitudini", e)).finally(() => { dati.arriva("prefs"); render(); });
  const stop1 = watchVisible(GIOCATORI, {}, (docs) => { stato.giocatori = docs; dati.arriva("giocatori"); render(); });
  const stop2 = watchVisible(PARTITE, {}, (docs) => { stato.partite = docs; dati.arriva("partite"); render(); });
  return () => { stop1(); stop2(); dati.ferma(); piu.remove(); };
}
