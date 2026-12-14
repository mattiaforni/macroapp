// Tennis (14/12, richiesta di Mattia): trovare con chi giocare senza scrivere ogni volta gli stessi messaggi.
// Qui le regole e i testi, senza interfaccia (la pagina è modules/tennis): gli orari da proporre nei prossimi giorni
// (le abitudini della persona meno ciò che è già in calendario), come si dicono in una frase, i messaggi pronti per
// WhatsApp e la storia degli inviti di ciascun giocatore.
//
// tennis_players { nome, telefono, livello, note, voceId?, googleId? }
// tennis_matches { orari [{ giorno "AAAA-MM-GG", ora "HH:MM" }], durata (minuti), luogo, testo (con «{nome}»),
//                  inviti [{ pid, nome, stato: da_mandare | mandato | si | no | avvisato, quando (ms), confermato? }],
//                  stato: aperta | fissata, giorno, ora, con (pid), conNome, evento { id, calId }?, campo (prenotato) }
// users.tennis   { feriali ["18:00", …], festivi [...], durata, luogo, sito } — le abitudini, per persona.
import { isoGiorno, nomeProprio } from "./ui.js";
import { numeroInternazionale } from "./rubrica.js";

export const DURATE = [[60, "un'ora"], [90, "un'ora e mezza"], [120, "due ore"]];
export const ORE_POSSIBILI = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00"];
const PREDEFINITE = { feriali: ["18:00", "19:00", "20:00"], festivi: ["09:00", "10:00", "11:00"], durata: 60, luogo: "", sito: "" };
const ANTICIPO_MS = 2 * 3600e3; // un orario tra meno di due ore non si propone
const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const GIORNI_BREVI = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

const ORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const ore = (x, base) => (Array.isArray(x) ? [...new Set(x.filter((o) => ORA.test(o)))].sort() : base);

/** Le abitudini come le usa l'app, da `users.tennis` (anche assente o scritto male). */
export function abitudini(t) {
  const x = t || {};
  return {
    feriali: ore(x.feriali, PREDEFINITE.feriali),
    festivi: ore(x.festivi, PREDEFINITE.festivi),
    durata: DURATE.some(([m]) => m === x.durata) ? x.durata : PREDEFINITE.durata,
    luogo: String(x.luogo || "").trim(),
    sito: /^https:\/\/\S+$/.test(String(x.sito || "").trim()) ? String(x.sito).trim() : "",
  };
}

/** «feriali alle 18, 19 e 20 · sabato e domenica alle 9, 10 e 11» */
export function abitudiniInFrase(p) {
  const elenco = (a) => { const o = a.map(oraBreve); return o.length > 1 ? `${o.slice(0, -1).join(", ")} e ${o.at(-1)}` : o[0]; };
  return [p.feriali.length ? `feriali alle ${elenco(p.feriali)}` : null, p.festivi.length ? `sabato e domenica alle ${elenco(p.festivi)}` : null]
    .filter(Boolean).join(" · ") || "nessun orario scelto";
}

export const chiave = (o) => `${o.giorno} ${o.ora}`;
export const inizioDi = (o) => new Date(`${o.giorno}T${o.ora}:00`);
const perOrario = (a, b) => chiave(a).localeCompare(chiave(b));
/** "19:00" → "19", "19:30" → "19:30" */
export const oraBreve = (ora) => { const [h, m] = ora.split(":"); return m === "00" ? String(Number(h)) : `${Number(h)}:${m}`; };

/**
 * I giorni tra cui scegliere: `giorni` giorni da `da` (più `salta`), ciascuno con le ore delle abitudini; un'ora già
 * presa da un evento del calendario porta il suo titolo in `occupato` (si può scegliere lo stesso). Gli orari in
 * `altri` (aggiunti a mano) entrano nel loro giorno. → [{ giorno, data, ore: [{ ora, occupato }] }]
 */
export function giorniProposti({ da = new Date(), giorni = 7, salta = 0, prefs, durata = 60, eventi = [], altri = [] } = {}) {
  const fuori = (eventi || []).filter((e) => !e.tuttoIlGiorno && e.stato !== "cancelled" && e.inizio && e.fine)
    .map((e) => ({ da: new Date(e.inizio).getTime(), a: new Date(e.fine).getTime(), titolo: e.titolo || "impegno" }));
  const occupato = (o) => {
    const i = inizioDi(o).getTime();
    return fuori.find((e) => e.da < i + durata * 60e3 && e.a > i)?.titolo || null;
  };
  const elenco = [];
  for (let n = 0; n < giorni; n++) {
    const d = new Date(da.getFullYear(), da.getMonth(), da.getDate() + salta + n, 12);
    const giorno = isoGiorno(d);
    const festivo = d.getDay() === 0 || d.getDay() === 6;
    const sue = new Set((festivo ? prefs.festivi : prefs.feriali).filter((ora) => inizioDi({ giorno, ora }).getTime() - da.getTime() >= ANTICIPO_MS));
    for (const o of altri) if (o.giorno === giorno) sue.add(o.ora);
    if (sue.size) elenco.push({ giorno, data: d, ore: [...sue].sort().map((ora) => ({ ora, occupato: occupato({ giorno, ora }) })) });
  }
  // Orari a mano fuori dalla settimana mostrata: il loro giorno si vede comunque.
  for (const o of altri) {
    if (elenco.some((g) => g.giorno === o.giorno)) continue;
    const mie = altri.filter((x) => x.giorno === o.giorno).map((x) => x.ora).sort();
    elenco.push({ giorno: o.giorno, data: new Date(`${o.giorno}T12:00:00`), ore: [...new Set(mie)].map((ora) => ({ ora, occupato: occupato({ giorno: o.giorno, ora }) })) });
  }
  return elenco.sort((a, b) => a.giorno.localeCompare(b.giorno));
}

// ───────────── In una frase ─────────────

const giorniTra = (a, b) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);

/**
 * «oggi», «domani», «giovedì 17» entro una settimana, poi «giovedì 24 dicembre». Con `relativo: false` sempre il
 * giorno (nei messaggi: uno scritto la sera e mandato la mattina dopo non deve dire «domani»).
 */
export function giornoInFrase(giorno, oggi = new Date(), { relativo = true } = {}) {
  const d = new Date(`${giorno}T12:00:00`);
  const tra = giorniTra(oggi, d);
  if (relativo && tra === 0) return "oggi";
  if (relativo && tra === 1) return "domani";
  return `${GIORNI[d.getDay()]} ${d.getDate()}${tra < 0 || tra > 6 ? ` ${MESI[d.getMonth()]}` : ""}`;
}
/** «alle 19», «alle 19:30», «all'una» */
export const oraInFrase = (ora) => (ora === "01:00" ? "all'una" : Number(ora.split(":")[0]) === 1 ? `all'${oraBreve(ora)}` : `alle ${oraBreve(ora)}`);
export const orarioInFrase = (o, oggi, modo) => `${giornoInFrase(o.giorno, oggi, modo)} ${oraInFrase(o.ora)}`;
/** «gio 17 alle 19», per le righe strette. */
export function orarioBreve(o) {
  const d = new Date(`${o.giorno}T12:00:00`);
  return `${GIORNI_BREVI[d.getDay()]} ${d.getDate()} ${oraInFrase(o.ora)}`;
}

const elencoO = (voci, ultimo = " o ") => (voci.length > 1 ? `${voci.slice(0, -1).join(", ")}${ultimo}${voci.at(-1)}` : voci[0] || "");

/** «giovedì 17 alle 19 o sabato 19 alle 10»; più ore nello stesso giorno: «giovedì 17 alle 18 o alle 19, oppure sabato 19 alle 10». */
export function orariInFrase(orari, oggi = new Date(), modo = undefined) {
  const perGiorno = new Map();
  for (const o of [...orari].sort(perOrario)) perGiorno.set(o.giorno, [...(perGiorno.get(o.giorno) || []), o.ora]);
  const pezzi = [...perGiorno].map(([giorno, sue]) => `${giornoInFrase(giorno, oggi, modo)} ${elencoO(sue.map(oraInFrase))}`);
  const doppi = [...perGiorno.values()].some((sue) => sue.length > 1);
  return doppi && pezzi.length > 1 ? pezzi.join(", oppure ") : elencoO(pezzi);
}

export const durataInFrase = (minuti) => DURATE.find(([m]) => m === minuti)?.[1] || `${minuti} minuti`;

// ───────────── Messaggi ─────────────
// Nel testo «{nome}» è il nome proprio di chi lo riceve: lo stesso invito va a più persone.

/** L'invito proposto per questi orari: si può riscrivere nel foglio prima di mandarlo. */
export function testoInvito({ orari, durata = 60, luogo = "" }, oggi = new Date()) {
  const dove = [luogo ? `a ${luogo}` : null, durata !== 60 ? durataInFrase(durata) : null].filter(Boolean).join(", ");
  return `Ciao {nome}! Ti va di giocare ${orariInFrase(orari, oggi, { relativo: false })}?${dove ? ` Sarebbe ${dove}.` : ""} Fammi sapere!`;
}

/** A chi ha detto sì. */
export function testoConferma(p, oggi = new Date()) {
  return `Perfetto {nome}, allora ci vediamo ${orarioInFrase(p, oggi, { relativo: false })}${p.luogo ? ` a ${p.luogo}` : ""}. ${p.campo ? "Il campo è prenotato." : "Al campo penso io."}`;
}

/** Agli altri invitati, quando la partita è fissata con qualcun altro. */
export const testoTrovato = () => "Ciao {nome}, per questa volta ho già trovato: grazie lo stesso, alla prossima!";

/** Il testo per una persona: «{nome}» → il suo nome proprio (senza nome sparisce: «Ciao!»). */
export function perNome(testo, nome = "") {
  const n = nomeProprio(nome);
  return String(testo || "").replace(/(\s*)\{nome\}/g, (_, spazio) => (n ? `${spazio}${n}` : ""));
}

/** WhatsApp aperto sulla chat di quel numero col messaggio già scritto; senza numero, WhatsApp chiede a chi mandarlo. */
export function linkWhatsApp(telefono, testo) {
  return `https://wa.me/${numeroInternazionale(telefono)}?text=${encodeURIComponent(testo)}`;
}

// ───────────── Partite e giocatori ─────────────

/** Quando si gioca (fissata) o il primo degli orari proposti. */
export function quandoPartita(p) {
  if (p.stato === "fissata" && p.giorno && p.ora) return inizioDi(p);
  const primo = [...(p.orari || [])].sort(perOrario)[0];
  return primo ? inizioDi(primo) : null;
}

/** Una partita è passata quando è finito l'orario fissato, o l'ultimo di quelli proposti. */
export function passata(p, ora = new Date()) {
  const ultimi = p.stato === "fissata" && p.giorno && p.ora ? [p] : p.orari || [];
  if (!ultimi.length) return true;
  return ultimi.every((o) => inizioDi(o).getTime() + (p.durata || 60) * 60e3 < ora.getTime());
}

export const STATI = { da_mandare: "da scrivere", mandato: "in attesa", si: "sì", no: "no", avvisato: "avvisato" };

/** «Luca da scrivere · Marco in attesa» */
export const invitiInFrase = (p) => (p.inviti || []).map((i) => `${nomeProprio(i.nome)} ${STATI[i.stato] || ""}`.trim()).join(" · ");

/**
 * La storia di un giocatore nelle partite: { giocata: Date | null (l'ultima fissata con lui, già passata),
 * prossima: Date | null, invitato: ms | null (l'ultimo messaggio), inviti, si, no }.
 */
export function storia(pid, partite, ora = new Date()) {
  const s = { giocata: null, prossima: null, invitato: null, inviti: 0, si: 0, no: 0 };
  for (const p of partite || []) {
    const inv = (p.inviti || []).find((i) => i.pid === pid);
    if (!inv || inv.stato === "da_mandare") continue;
    s.inviti++;
    if (inv.stato === "si") s.si++;
    if (inv.stato === "no") s.no++;
    if (inv.quando && (!s.invitato || inv.quando > s.invitato)) s.invitato = inv.quando;
    if (p.stato === "fissata" && p.con === pid) {
      const q = quandoPartita(p);
      if (q && passata(p, ora)) { if (!s.giocata || q > s.giocata) s.giocata = q; }
      else if (q && (!s.prossima || q < s.prossima)) s.prossima = q;
    }
  }
  return s;
}

/** «una settimana fa», «3 giorni fa», «ieri», «oggi», «2 mesi fa» */
export function quantoFa(quando, ora = new Date()) {
  const g = giorniTra(new Date(quando), ora);
  if (g <= 0) return "oggi";
  if (g === 1) return "ieri";
  if (g < 7) return `${g} giorni fa`;
  if (g < 14) return "una settimana fa";
  if (g < 60) return `${Math.floor(g / 7)} settimane fa`;
  return `${Math.floor(g / 30)} mesi fa`;
}

/** Cosa dire di un giocatore sotto il nome: livello, quando avete giocato, quando l'hai sentito. */
export function sottoGiocatore(g, partite, ora = new Date()) {
  const s = storia(g.id, partite, ora);
  return [
    g.livello || null,
    s.prossima ? `giocate ${orarioBreve({ giorno: isoGiorno(s.prossima), ora: `${String(s.prossima.getHours()).padStart(2, "0")}:${String(s.prossima.getMinutes()).padStart(2, "0")}` })}` : null,
    s.giocata ? `giocato ${quantoFa(s.giocata, ora)}` : null,
    s.invitato && !s.prossima && (!s.giocata || s.invitato > s.giocata.getTime()) ? `sentito ${quantoFa(s.invitato, ora)}` : null,
    !s.inviti ? "mai invitato" : null,
    !g.telefono ? "senza numero" : null,
  ].filter(Boolean).join(" · ");
}

/** Chi invitare per primo: chi non senti da più tempo (mai sentito, in cima), poi per nome. */
export function perInvito(giocatori, partite, ora = new Date()) {
  const ultimo = (g) => { const s = storia(g.id, partite, ora); return Math.max(s.invitato || 0, s.giocata?.getTime() || 0, s.prossima?.getTime() || 0); };
  return [...giocatori].map((g) => [ultimo(g), g]).sort((a, b) => a[0] - b[0] || (a[1].nome || "").localeCompare(b[1].nome || "")).map(([, g]) => g);
}
