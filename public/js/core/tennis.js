// Tennis (14/12, richiesta di Mattia): trovare con chi giocare senza scrivere ogni volta gli stessi messaggi.
// Qui le regole e i testi, senza interfaccia (la pagina è modules/tennis): gli orari da proporre nei prossimi giorni
// (le abitudini della persona meno ciò che è già in calendario), come si dicono in una frase, i messaggi pronti per
// WhatsApp e la storia degli inviti di ciascun giocatore.
//
// tennis_players { nome, soprannome (come lo chiami nei messaggi), telefono, canale ("whatsapp" | "telegram": dove gli
//                  scrivi, 16/12), telegram (il suo utente, senza @, se il numero non basta), livello, note, voceId?, googleId? }
// tennis_matches { orari [{ giorno "AAAA-MM-GG", ora "HH:MM" }], durata (minuti), luogo, testo (con «{nome}»),
//                  inviti [{ pid, nome, stato: da_mandare | mandato | si | no | avvisato, quando (ms), confermato? }],
//                  stato: aperta | fissata, giorno, ora, con (pid), conNome, evento { id, calId }?, campo (prenotato),
//                  confermaTesto?, trovatoTesto? (la conferma e l'avviso agli altri, se riscritti per questa partita) }
// users.tennis   { giorni { "0"…"6": ["18:00", …] } (0 = domenica: ogni giorno le sue ore, anche nessuna), durata, luogo,
//                  sito, messaggi { inviti [testi], conferma, trovato } } — le abitudini e i testi, per persona.
//                  (Fino al 14/12 `feriali` e `festivi`: si leggono ancora, per chi non ha risalvato.)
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

/** I giorni della settimana nell'ordine in cui si leggono (lunedì → domenica), come numeri di `getDay()`. */
export const SETTIMANA = [1, 2, 3, 4, 5, 6, 0];
export const nomeGiorno = (g) => GIORNI[g];

// I testi di partenza. Nei testi: {nome} chi lo riceve, {quando} gli orari, {dove} «a <il posto>», {durata} «un'ora e
// mezza», {campo} «Il campo è prenotato.» o «Al campo penso io.». Più inviti: se ne prende uno a caso.
export const MESSAGGI = {
  inviti: [
    "Ciao {nome}! Ti va di giocare {quando} {dove}? Fammi sapere!",
    "Ciao {nome}, hai voglia di una partita {quando}? Fammi sapere quando puoi!",
    "{nome}, si gioca? Io potrei {quando} {dove}. Dimmi tu!",
  ],
  conferma: "Perfetto {nome}, allora ci vediamo {quando} {dove}. {campo}",
  trovato: "Ciao {nome}, per questa volta ho già trovato: grazie lo stesso, alla prossima!",
};
const LUNGO = 600;

/** I testi come li usa l'app, da `users.tennis.messaggi` (assenti o vuoti: quelli di partenza). */
export function messaggi(m) {
  const x = m || {};
  const uno = (s, base) => (typeof s === "string" && s.trim() ? s.trim().slice(0, LUNGO) : base);
  const inviti = Array.isArray(x.inviti) ? x.inviti.map((s) => String(s || "").trim().slice(0, LUNGO)).filter(Boolean).slice(0, 8) : [];
  return { inviti: inviti.length ? inviti : [...MESSAGGI.inviti], conferma: uno(x.conferma, MESSAGGI.conferma), trovato: uno(x.trovato, MESSAGGI.trovato) };
}

/** Uno a caso; con `dopo` (quello mostrato ora) il successivo, per cambiarlo con un tocco. */
export function unInvito(inviti, dopo = null) {
  if (dopo != null && inviti.includes(dopo)) return inviti[(inviti.indexOf(dopo) + 1) % inviti.length];
  return inviti[Math.floor(Math.random() * inviti.length)] || MESSAGGI.inviti[0];
}

/**
 * Le abitudini come le usa l'app, da `users.tennis` (anche assente o scritto male): `giorni[0…6]` sono le ore di
 * ciascun giorno della settimana (0 = domenica), anche nessuna («il venerdì non posso»).
 */
export function abitudini(t) {
  const x = t || {};
  const suoi = x.giorni && typeof x.giorni === "object" ? x.giorni : null;
  const giorni = {};
  for (let g = 0; g < 7; g++) {
    const festivo = g === 0 || g === 6;
    giorni[g] = suoi && Array.isArray(suoi[g]) ? ore(suoi[g], []) : ore(festivo ? x.festivi : x.feriali, festivo ? PREDEFINITE.festivi : PREDEFINITE.feriali);
  }
  return {
    giorni,
    // Sempre un'ora (16/12, Mattia: «non voglio selezionare la durata, non mi serve»); le partite già scritte tengono la loro.
    durata: PREDEFINITE.durata,
    luogo: String(x.luogo || "").trim(),
    sito: /^https:\/\/\S+$/.test(String(x.sito || "").trim()) ? String(x.sito).trim() : "",
    messaggi: messaggi(x.messaggi),
    // Il sito del circolo collegato (15/12): con che utente, e i campi che non contano (il muro, quello all'aperto d'inverno).
    circolo: x.circolo && typeof x.circolo === "object" ? { utente: String(x.circolo.utente || ""), esclusi: Array.isArray(x.circolo.esclusi) ? x.circolo.esclusi.map(String) : [] } : null,
    // TC Matchmaking collegato (16/12): con che nome, su quale progetto (il codice lo tiene il server), e se «Voglio
    // giocare» pubblica anche sulla bacheca (assente = sì).
    tc: x.tc && typeof x.tc === "object" && x.tc.progetto ? { nome: String(x.tc.nome || ""), progetto: String(x.tc.progetto), bacheca: x.tc.bacheca !== false } : null,
  };
}

/**
 * Dove si può giocare a quell'ora, dai campi liberi del giorno letti dal sito del circolo (`campi`: [{ id, nome,
 * liberi: ["19:00", "19:15"…], prenotabile }]): i campi non hanno tutti la griglia alle ore tonde, quindi vale un
 * inizio da `ora` a 45 minuti dopo; conta il primo, e i campi che ce l'hanno.
 * → null se il giorno non è stato letto; { inizio: "19:15" | null (tutto pieno), nomi: [campi liberi a quell'inizio], prenotabile }
 */
export function campiPer(campi, ora, { esclusi = [] } = {}) {
  if (!Array.isArray(campi)) return null;
  const suoi = campi.filter((c) => !esclusi.includes(String(c.id)));
  const m = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const da = m(ora);
  const primi = suoi.map((c) => ({ c, inizio: (c.liberi || []).find((s) => m(s) >= da && m(s) <= da + 45) })).filter((x) => x.inizio);
  if (!primi.length) return { inizio: null, nomi: [], prenotabile: suoi.some((c) => c.prenotabile !== false) };
  const inizio = primi.map((x) => x.inizio).sort()[0];
  const liberi = primi.filter((x) => x.inizio === inizio);
  return { inizio, nomi: liberi.map((x) => x.c.nome), prenotabile: liberi.some((x) => x.c.prenotabile !== false) };
}

/** «da lunedì a giovedì alle 18, 19 e 20 · sabato e domenica alle 9, 10 e 11»: i giorni di fila con le stesse ore insieme. */
export function abitudiniInFrase(p) {
  const elenco = (a) => { const o = a.map(oraBreve); return o.length > 1 ? `${o.slice(0, -1).join(", ")} e ${o.at(-1)}` : o[0]; };
  const gruppi = [];
  for (const g of SETTIMANA) {
    const sue = p.giorni[g] || [];
    const ultimo = gruppi.at(-1);
    if (ultimo && ultimo.ore.join() === sue.join()) ultimo.giorni.push(g); else gruppi.push({ giorni: [g], ore: sue });
  }
  const nome = (gg) => (gg.length === 7 ? "tutti i giorni" : gg.length === 1 ? GIORNI[gg[0]] : gg.length === 2 ? `${GIORNI[gg[0]]} e ${GIORNI[gg[1]]}` : `da ${GIORNI[gg[0]]} a ${GIORNI[gg.at(-1)]}`);
  return gruppi.filter((x) => x.ore.length).map((x) => `${nome(x.giorni)} alle ${elenco(x.ore)}`).join(" · ") || "nessun orario scelto";
}

export const chiave = (o) => `${o.giorno} ${o.ora}`;
/** Un orario si propone solo se mancano almeno due ore. */
export const proponibile = (o, da = new Date()) => inizioDi(o).getTime() - da.getTime() >= ANTICIPO_MS;
export const inizioDi = (o) => new Date(`${o.giorno}T${o.ora}:00`);
const perOrario = (a, b) => chiave(a).localeCompare(chiave(b));
/** "19:00" → "19", "19:30" → "19:30" */
export const oraBreve = (ora) => { const [h, m] = ora.split(":"); return m === "00" ? String(Number(h)) : `${Number(h)}:${m}`; };

/**
 * I giorni tra cui scegliere: `giorni` giorni da `da` (più `salta`), ciascuno con le ore delle abitudini; un'ora già
 * presa da un evento del calendario porta il suo titolo in `occupato` (si può scegliere lo stesso). Gli orari in
 * `altri` (aggiunti a mano) entrano nel loro giorno. Con `tutti` anche i giorni senza ore (per sceglierne una a mano).
 * → [{ giorno, data, ore: [{ ora, occupato }] }]
 */
export function giorniProposti({ da = new Date(), giorni = 7, salta = 0, prefs, durata = 60, eventi = [], altri = [], tutti = false } = {}) {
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
    const sue = new Set((prefs.giorni[d.getDay()] || []).filter((ora) => proponibile({ giorno, ora }, da)));
    for (const o of altri) if (o.giorno === giorno) sue.add(o.ora);
    if (sue.size || tutti) elenco.push({ giorno, data: d, ore: [...sue].sort().map((ora) => ({ ora, occupato: occupato({ giorno, ora }) })) });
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
/** «martedì 15 dicembre», con «oggi, » o «domani, » davanti: il giorno scritto per intero, dove si sceglie. */
export function giornoEsteso(giorno, oggi = new Date()) {
  const d = new Date(`${giorno}T12:00:00`);
  const tra = giorniTra(oggi, d);
  return `${tra === 0 ? "oggi, " : tra === 1 ? "domani, " : ""}${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()]}`;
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
// Nel testo «{nome}» è chi lo riceve (il soprannome, se no il nome proprio): lo stesso invito va a più persone.

/** Un testo di `MESSAGGI` (o riscritto dalla persona) con i suoi pezzi al posto delle graffe; «{nome}» resta. */
export function componi(modello, { quando = "", luogo = "", durata = null, campo = null } = {}) {
  return String(modello || "")
    .replaceAll("{quando}", quando)
    .replaceAll("{dove}", luogo ? `a ${luogo}` : "")
    .replaceAll("{durata}", durata ? durataInFrase(durata) : "")
    .replaceAll("{campo}", campo == null ? "" : campo ? "Il campo è prenotato." : "Al campo penso io.")
    .replace(/[ \t]{2,}/g, " ").replace(/ ([?!.,;:])/g, "$1").trim();
}

/** L'invito per questi orari, da `modello` (uno dei testi della persona): si può riscrivere prima di mandarlo. */
export function testoInvito({ orari, durata = 60, luogo = "", modello = MESSAGGI.inviti[0] }, oggi = new Date()) {
  return componi(modello, { quando: orariInFrase(orari, oggi, { relativo: false }), luogo, durata });
}

/** A chi ha detto sì. */
export function testoConferma(p, oggi = new Date(), modello = MESSAGGI.conferma) {
  return componi(modello, { quando: orarioInFrase(p, oggi, { relativo: false }), luogo: p.luogo, durata: p.durata || 60, campo: !!p.campo });
}

/** Agli altri invitati, quando la partita è fissata con qualcun altro. */
export const testoTrovato = (modello = MESSAGGI.trovato) => componi(modello);

/**
 * Il testo per una persona: «{nome}» → il soprannome, se no il nome proprio. Senza nome sparisce («Ciao!»), e una
 * frase che cominciava dal nome riparte con la maiuscola.
 */
export function perNome(testo, nome = "", soprannome = "") {
  const n = String(soprannome || "").trim() || nomeProprio(nome);
  const t = String(testo || "").replace(/(\s*)\{nome\}/g, (_, spazio) => (n ? `${spazio}${n}` : ""));
  if (n) return t;
  const pulito = t.replace(/^[\s,;:]+/, "");
  return pulito.charAt(0).toUpperCase() + pulito.slice(1);
}

/** WhatsApp aperto sulla chat di quel numero col messaggio già scritto; senza numero, WhatsApp chiede a chi mandarlo. */
export function linkWhatsApp(telefono, testo) {
  return `https://wa.me/${numeroInternazionale(telefono)}?text=${encodeURIComponent(testo)}`;
}

// Dove si scrive a ciascuno (16/12, richiesta di Mattia): WhatsApp o Telegram, scelto nel foglio del giocatore.
export const CANALI = [["whatsapp", "WhatsApp"], ["telegram", "Telegram"]];
export const canaleDi = (g) => (g?.canale === "telegram" ? "telegram" : "whatsapp");
export const nomeCanale = (g) => (canaleDi(g) === "telegram" ? "Telegram" : "WhatsApp");
/** «@luca_r», «t.me/luca_r» → «luca_r»; ciò che non è un utente di Telegram → "". */
export const utenteTelegram = (x) => { const u = String(x || "").trim().replace(/^(https?:\/\/)?t\.me\//i, "").replace(/^@/, ""); return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u) ? u : ""; };

/**
 * Telegram aperto sulla chat col messaggio già scritto: dall'utente (t.me/nome), se no dal numero (t.me/+39…, se la
 * persona si lascia trovare dal numero); senza l'uno né l'altro Telegram chiede a chi mandarlo.
 */
export function linkTelegram({ telefono = "", telegram = "" } = {}, testo = "") {
  const t = encodeURIComponent(testo);
  const u = utenteTelegram(telegram);
  const n = numeroInternazionale(telefono);
  if (u || n) return `https://t.me/${u || `+${n}`}${t ? `?text=${t}` : ""}`;
  return `https://t.me/share/url?url=${t}`;
}

/** La chat di quel giocatore, dove gli scrivi tu (`canale`), col messaggio pronto. */
export const linkMessaggio = (g, testo) => (canaleDi(g) === "telegram" ? linkTelegram(g || {}, testo) : linkWhatsApp(g?.telefono || "", testo));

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
    canaleDi(g) === "telegram" ? "Telegram" : null,
    !g.telefono && !(canaleDi(g) === "telegram" && utenteTelegram(g.telegram)) ? "senza numero" : null,
  ].filter(Boolean).join(" · ");
}

/** Chi invitare per primo: chi non senti da più tempo (mai sentito, in cima), poi per nome. */
export function perInvito(giocatori, partite, ora = new Date()) {
  const ultimo = (g) => { const s = storia(g.id, partite, ora); return Math.max(s.invitato || 0, s.giocata?.getTime() || 0, s.prossima?.getTime() || 0); };
  return [...giocatori].map((g) => [ultimo(g), g]).sort((a, b) => a[0] - b[0] || (a[1].nome || "").localeCompare(b[1].nome || "")).map(([, g]) => g);
}

/**
 * I prossimi campi liberi nelle ore in cui la persona gioca di solito (15/12, il quadro in cima a Partite): dai
 * giorni proposti (abitudini, meno ciò che è già passato o troppo vicino), tolte le ore prese da un impegno del
 * calendario, quelle in cui il circolo ha un campo (`campiDel(giorno)` → i campi letti, o niente se non letti).
 * → [{ giorno, fascia (l'ora dell'abitudine), ora (l'inizio vero del campo), nomi }] in ordine di tempo.
 */
export function prossimiCampi({ prefs, eventi = [], campiDel, da = new Date(), giorni = 7 } = {}) {
  const esito = [];
  for (const g of giorniProposti({ da, giorni, prefs, durata: prefs.durata, eventi })) {
    const campi = campiDel(g.giorno);
    if (!Array.isArray(campi)) continue;
    for (const x of g.ore) {
      if (x.occupato) continue;
      const c = campiPer(campi, x.ora, { esclusi: prefs.circolo?.esclusi || [] });
      if (c?.inizio) esito.push({ giorno: g.giorno, fascia: x.ora, ora: c.inizio, nomi: c.nomi });
    }
  }
  return esito;
}

// ───────────── TC Matchmaking (16/12) ─────────────

/** I match di TC Matchmaking (come li dà la function `matchmaking`, azione «miei») in parole. */
export const inizioTc = (m) => new Date(`${m.giorno}T${m.dalle}:00`);
export const elencoNomi = (nomi) => (nomi.length > 1 ? `${nomi.slice(0, -1).join(", ")} e ${nomi.at(-1)}` : nomi[0] || "");
/** «Il tuo match» · «con Marco» · e sotto a che punto è: chi si è unito, chi è confermato, cosa resta da fare. */
export function tcInFrase(m) {
  const confermati = m.adesioni.filter((a) => a.confermato).map((a) => nomeProprioTc(a.nome));
  const attesa = m.adesioni.filter((a) => !a.confermato).map((a) => nomeProprioTc(a.nome));
  if (m.ruolo !== "autore") {
    return { titolo: `${m.dalle} · match di ${nomeProprioTc(m.autore)}`, sotto: m.ruolo === "confermato" ? "confermato: giocate insieme" : "ti sei unito: aspetti la conferma", daFare: false };
  }
  const titolo = `${m.dalle} · il tuo match${m.tipo === "doppio" ? " di doppio" : ""}`;
  if (confermati.length >= m.posti) return { titolo, sotto: `confermato con ${elencoNomi(confermati)}`, daFare: false };
  if (attesa.length) return { titolo, sotto: `${elencoNomi(attesa)} ${attesa.length === 1 ? "si unisce" : "si uniscono"}: da confermare`, daFare: true };
  if (confermati.length) return { titolo, sotto: `confermato con ${elencoNomi(confermati)} · ne cerchi ancora ${m.posti - confermati.length}`, daFare: false };
  return { titolo, sotto: m.stato === "chiuso" ? "chiuso" : "nessuno si è ancora unito", daFare: false };
}
const nomeProprioTc = (n) => String(n || "").trim().split(/\s+/)[0] || "Un socio";
