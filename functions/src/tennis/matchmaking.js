// TC Matchmaking (16/12, richiesta di Mattia: «connettere D&D e TC Matchmaking», nei due sensi): l'app del circolo in
// cui un gruppo di soci trova un match (repository mattiaforni/tcr-torneo-pwa). Dalla sua scheda in TC Matchmaking la
// persona genera un codice, «tcm:<progetto>:<chiave>», e lo incolla una volta in Partite: lo tiene il server in
// tc_account/{uid} (l'app non lo rilegge). Con quello si chiama la function `dd` di TC Matchmaking a nome della persona:
// i suoi match (degli altri giocatori solo i nomi: in TC Matchmaking telefoni e schede restano lì), un match nuovo da
// «Voglio giocare», chiudere, riaprire, eliminare i propri, confermare chi si è unito.
// Le notifiche di D&D (categoria «partite»): ogni giro di giroAvvisi rilegge i match e avvisa di chi si è unito ai tuoi
// e di chi ti ha confermato (`novita`, funzione pura, provata in strumenti/prova-matchmaking.mjs).

export const CODICE = /^tcm:([a-z][a-z0-9-]{3,38}[a-z0-9]):([A-Za-z0-9_-]{32})$/;

export class MatchmakingError extends Error {
  /** codice: "codice" (non vale più) | "accesso" (non approvato) | "dati" | "permesso" | "assente" | "stato" | "rete" | "risposta" */
  constructor(msg, codice) { super(msg); this.codice = codice; }
}

/** Il codice incollato, ripulito: → { progetto, chiave } o null. */
export function codiceValido(s) {
  const m = CODICE.exec(String(s || "").trim());
  return m ? { progetto: m[1], chiave: m[2] } : null;
}

export const indirizzo = (progetto) => `https://europe-west1-${progetto}.cloudfunctions.net/dd`;
const APP = /^https:\/\/[a-z0-9-]+\.(web\.app|firebaseapp\.com)$/;
/**
 * Dove si apre l'app, anche su un giorno («?giorno=AAAA-MM-GG» apre la Bacheca lì). `app` è l'indirizzo che TC Matchmaking
 * dice («chi»: da dove si è fatto il codice; con un sito suo può non essere <progetto>.web.app); se manca, quello di base.
 */
export const sitoApp = (progetto, giorno = "", app = "") =>
  `${APP.test(app || "") ? app : `https://${progetto}.web.app`}/${giorno ? `?giorno=${giorno}` : ""}`;

/** Una richiesta a TC Matchmaking a nome della persona (`conto`: { progetto, chiave }). → il corpo della risposta. */
export async function chiama(conto, azione, dati = {}, { fetch = globalThis.fetch } = {}) {
  let r;
  try {
    r = await fetch(indirizzo(conto.progetto), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${conto.chiave}` },
      body: JSON.stringify({ ...dati, azione }),
    });
  } catch (e) { throw new MatchmakingError(`TC Matchmaking non risponde (${String(e.message || e).slice(0, 80)})`, "rete"); }
  let corpo = null;
  try { corpo = await r.json(); } catch (e) { /* sotto */ }
  if (r.ok && corpo?.ok) return corpo;
  const motivo = corpo?.motivo || (r.status === 401 ? "codice" : r.status === 404 ? "assente" : "risposta");
  throw new MatchmakingError(corpo?.errore || `TC Matchmaking risponde ${r.status}`, motivo);
}

const GIORNI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
/** «gio 17 dic alle 19:00» */
export function quando(m) {
  const d = new Date(`${m.giorno}T12:00:00Z`);
  return `${GIORNI[d.getUTCDay()]} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]} alle ${m.dalle}`;
}

/** Ciò che serve ricordare di un match per accorgersi delle novità. */
const foto = (m) => ({ ruolo: m.ruolo, adesioni: m.adesioni.map((a) => a.chi).sort(), confermati: m.adesioni.filter((a) => a.confermato).map((a) => a.chi).sort() });

/**
 * Le novità per la persona tra l'ultimo giro (`visti`: { idMatch: foto }, null se non ce n'è mai stato uno) e i match
 * di adesso (`match`, come li dà `miei`). Una persona che si unisce a un tuo match; tu confermato in quello di un altro.
 * Al primo giro (o subito dopo il collegamento) nessun avviso: si prende nota di com'è.
 * → { messaggi: [{ titolo, testo, url, tag }], visti }.
 */
export function novita(visti, match) {
  const dopo = Object.fromEntries(match.map((m) => [m.id, foto(m)]));
  if (!visti) return { messaggi: [], visti: dopo };
  const messaggi = [];
  for (const m of match) {
    const prima = visti[m.id];
    const url = "/#/tennis";
    if (m.ruolo === "autore") {
      for (const a of m.adesioni.filter((x) => !(prima?.adesioni || []).includes(x.chi))) {
        messaggi.push({ titolo: `${a.nome} si unisce al tuo match`, testo: `${quando(m)}${a.messaggio ? ` · «${a.messaggio}»` : ""}. Confermalo da Partite.`, url, tag: `tcm-${m.id}-${a.chi}` });
      }
    } else if (m.ruolo === "confermato" && prima?.ruolo !== "confermato") {
      messaggi.push({ titolo: `Match confermato: ${quando(m)}`, testo: `${m.autore} ha confermato che giocate insieme${m.campo ? ` · ${m.campo}` : ""}.`, url, tag: `tcm-${m.id}` });
    }
  }
  return { messaggi, visti: dopo };
}

/**
 * Il giro delle notifiche (da giroAvvisi, ogni 5 minuti): per ogni persona collegata, i suoi match e le novità.
 * Un codice che non vale più si segna (`errore`) e non si richiama finché la persona non ricollega.
 * `invia(uids, categoria, msg)` è quella di src/avvisi.js. → quante notifiche mandate.
 */
export async function giro(db, invia, { fetch = globalThis.fetch } = {}) {
  const conti = await db.collection("tc_account").get();
  let mandate = 0;
  for (const d of conti.docs) {
    const c = d.data();
    if (c.errore === "codice" || !c.progetto || !c.chiave) continue;
    try {
      const { match } = await chiama(c, "miei", {}, { fetch });
      const esito = novita(c.visti || null, match);
      for (const msg of esito.messaggi) mandate += await invia([d.id], "partite", msg);
      await d.ref.update({ visti: esito.visti, errore: null });
    } catch (e) {
      if (e instanceof MatchmakingError && (e.codice === "codice" || e.codice === "accesso")) await d.ref.update({ errore: e.codice }).catch(() => {});
      else console.warn("matchmaking: giro", e.codice || "", String(e.message || e).slice(0, 120));
    }
  }
  return mandate;
}
