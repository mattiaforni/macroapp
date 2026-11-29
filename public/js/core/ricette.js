// Ricette (29/11): la parte che fa i conti, senza interfaccia (la usano la pagina Cucina, le proposte e le prove).
//
// Una ricetta in `recipes`:
//   nome, descrizione, porzioni (quelle per cui sono scritte le dosi), note,
//   ingredienti [{ id, nome, quantita (numero o null: «q.b.»), unita }],
//   passi [{ titolo, testo, secondi }] — nel testo «{id}» è un ingrediente, mostrato con la sua dose adattata.
//
// Adattamento, come nella ricetta nativa della chat di Claude: tutte le dosi si moltiplicano per lo stesso fattore,
// che nasce o dalle porzioni scelte (porzioni / porzioni di base) o da una dose scritta a mano («ho 300 g di farina»:
// fattore = 300 / dose di base, e le porzioni seguono). Le dosi adattate si arrotondano a misure che si usano in
// cucina e cambiano unità quando serve (1200 g → 1,2 kg; 0,25 l → 250 ml).

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Unità riconosciute: [nome mostrato, plurale, altri modi di scriverla (anche quelli della ricetta di Claude)].
const UNITA = [
  ["g", "g", ["gr", "grammo", "grammi"]],
  ["kg", "kg", ["chilo", "chili", "kilo"]],
  ["ml", "ml", []],
  ["cl", "cl", []],
  ["l", "l", ["lt", "litro", "litri"]],
  ["cucchiaio", "cucchiai", ["tbsp", "cucchiaio da tavola"]],
  ["cucchiaino", "cucchiaini", ["tsp"]],
  ["tazza", "tazze", ["cup"]],
  ["bicchiere", "bicchieri", []],
  ["pizzico", "pizzichi", ["pinch"]],
  ["spicchio", "spicchi", []],
  ["fetta", "fette", []],
  ["foglia", "foglie", []],
  ["rametto", "rametti", []],
  ["mazzetto", "mazzetti", []],
  ["bustina", "bustine", []],
  ["noce", "noci", []],
  ["oz", "oz", []],
  ["lb", "lb", []],
  ["fl oz", "fl oz", ["fl_oz"]],
];
const PER_NOME = new Map();
for (const [nome, plurale, altri] of UNITA) for (const x of [nome, plurale, ...altri]) PER_NOME.set(norm(x), nome);
const PLURALE = new Map(UNITA.map(([n, p]) => [n, p]));

/** L'unità come la scriviamo noi («tbsp» → «cucchiaio», «grammi» → «g»); una sconosciuta resta com'è. */
export function unitaNota(u) {
  const k = norm(u).replace(/\.$/, "");
  return PER_NOME.get(k) || String(u || "").trim();
}

const numero = (x) => {
  if (typeof x === "number") return Number.isFinite(x) && x > 0 ? x : null;
  const t = String(x ?? "").trim().replace(",", ".");
  if (!t) return null;
  const FRAZ = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
  let m = /^(\d+)?\s*([½¼¾⅓⅔])$/.exec(t);
  if (m) return (Number(m[1]) || 0) + FRAZ[m[2]];
  m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(t); // «1 1/2»
  if (m && Number(m[3])) return Number(m[1]) + Number(m[2]) / Number(m[3]);
  m = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (m && Number(m[2])) return Number(m[1]) / Number(m[2]);
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
};
/** Un numero scritto da una persona («1,5», «1/2», «½», «1 1/2») o null. */
export const leggiNumero = numero;

const NUM = "(\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+|\\d*\\s*[½¼¾⅓⅔]|\\d+(?:[.,]\\d+)?)";

/**
 * Una riga scritta a mano → ingrediente: «200 g farina 00», «2 uova», «1/2 cucchiaino di sale», «sale q.b.»,
 * «farina: 200 g». Senza numero la dose resta vuota (non si adatta).
 */
export function leggiIngrediente(riga) {
  let t = String(riga || "").replace(/^[-•*·]\s*/, "").trim();
  if (!t) return null;
  // «farina: 200 g» / «farina 200 g» con la dose in fondo
  const inFondo = new RegExp(`^(.+?)[:,]?\\s+${NUM}\\s*([a-zA-Zà-ù_. ]{0,20})$`).exec(t);
  const inTesta = new RegExp(`^${NUM}\\s*(.*)$`).exec(t);
  let q = null, resto = t, unita = "";
  if (inTesta) { q = numero(inTesta[1]); resto = inTesta[2].trim(); }
  else if (inFondo && numero(inFondo[2]) != null && (!inFondo[3].trim() || PER_NOME.has(norm(inFondo[3]).replace(/\.$/, "")))) {
    return { nome: inFondo[1].trim(), quantita: numero(inFondo[2]), unita: unitaNota(inFondo[3]) };
  }
  if (q != null) {
    // L'unità è la prima parola (o le prime due: «fl oz») se la conosciamo.
    const parole = resto.split(/\s+/);
    const due = norm(parole.slice(0, 2).join(" ")), una = norm(parole[0] || "").replace(/\.$/, "");
    if (parole.length > 2 && PER_NOME.has(due)) { unita = PER_NOME.get(due); resto = parole.slice(2).join(" "); }
    else if (PER_NOME.has(una) && parole.length > 1) { unita = PER_NOME.get(una); resto = parole.slice(1).join(" "); }
    resto = resto.replace(/^d[i']\s*/i, "").trim();
  }
  return { nome: resto || t, quantita: resto ? q : null, unita: resto ? unita : "" };
}

/** Come si scrive un ingrediente nel foglio di modifica (l'inverso di leggiIngrediente). */
export function rigaIngrediente(i) {
  if (i.quantita == null) return i.nome;
  const q = String(Math.round(i.quantita * 1000) / 1000).replace(".", ",");
  const u = i.quantita > 1 && PLURALE.get(i.unita) ? PLURALE.get(i.unita) : i.unita;
  return [q, u, i.nome].filter(Boolean).join(" ");
}

/** Durata scritta in un testo («cuoci 10 minuti», «1 ora e 30», «30 secondi») in secondi, o null. */
export function durataNelTesto(testo) {
  const t = String(testo || "").toLowerCase();
  let m = /(\d+)\s*or[ae]\s*(?:e\s*(\d+)\s*(?:min\w*)?|e\s+mezz[ao])?/.exec(t);
  if (m) return Number(m[1]) * 3600 + (m[2] ? Number(m[2]) * 60 : /mezz[ao]/.test(m[0]) ? 1800 : 0);
  m = /(\d+)(?:\s*[-–]\s*(\d+))?\s*(?:min\b|minut[oi])/.exec(t);
  if (m) return Number(m[2] || m[1]) * 60;
  m = /(\d+)\s*(?:sec\b|second[oi])/.exec(t);
  if (m) return Number(m[1]);
  return null;
}

/** «35 min», «1 h 10» */
export function durataBreve(secondi) {
  const s = Math.max(0, Math.round(secondi || 0));
  if (s < 60) return `${s} sec`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`;
}

/** Conto alla rovescia: «9:05», «1:02:30». */
export function orologio(secondi) {
  const s = Math.max(0, Math.ceil(secondi));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

let prossimo = 0;
const nuovoId = (usati) => { let id; do { id = `i${++prossimo}`; } while (usati.has(id)); usati.add(id); return id; };

/**
 * Una ricetta scritta da fuori (foglio di modifica, proposta dalla chat) → i campi da salvare, puliti.
 * `x`: { nome, descrizione, porzioni, note, ingredienti: [{ nome, quantita, unita, id? }] o righe di testo,
 * passi: [{ titolo, testo, secondi | minuti }] o righe di testo }. Nei passi «{farina}» (il nome di un ingrediente
 * tra graffe) o «{id}» diventa il riferimento all'ingrediente; graffe che non corrispondono a niente si tolgono.
 * `prima`: la ricetta com'era, per tenere gli id degli ingredienti che restano e i tempi dei passi non toccati.
 */
export function componi(x = {}, prima = null) {
  const usati = new Set((prima?.ingredienti || []).map((i) => i.id));
  const vecchi = new Map((prima?.ingredienti || []).map((i) => [norm(i.nome), i.id]));
  const presi = new Set();
  const ingredienti = [];
  for (const riga of [].concat(x.ingredienti || [])) {
    const i = typeof riga === "string" ? leggiIngrediente(riga) : riga && { nome: String(riga.nome || "").trim(), quantita: numero(riga.quantita), unita: unitaNota(riga.unita), id: riga.id };
    if (!i || !i.nome) continue;
    let id = i.id && !presi.has(i.id) ? String(i.id) : vecchi.get(norm(i.nome));
    if (!id || presi.has(id)) id = nuovoId(usati);
    presi.add(id); usati.add(id);
    ingredienti.push({ id, nome: i.nome.slice(0, 120), quantita: i.quantita ?? null, unita: String(i.unita || "").slice(0, 20) });
  }
  // Riferimenti nei passi: per id, poi per nome uguale, poi per nome che comincia così («{farina}» → «farina 00»).
  const perNome = (n) => {
    const k = norm(n);
    return ingredienti.find((i) => i.id === n.trim()) || ingredienti.find((i) => norm(i.nome) === k)
      || ingredienti.find((i) => norm(i.nome).startsWith(k) || k.startsWith(norm(i.nome))) || null;
  };
  const lega = (testo) => String(testo || "").replace(/\{([^{}]{1,80})\}/g, (_, n) => { const i = perNome(n); return i ? `{${i.id}}` : n; });
  const tempi = new Map((prima?.passi || []).map((p) => [norm(testoConNomi(p.testo, prima.ingredienti)), p]));
  const passi = [];
  for (const riga of [].concat(x.passi || [])) {
    let p;
    if (typeof riga === "string") {
      const t = riga.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "").trim();
      if (!t) continue;
      const m = /^([^:.!?{}]{2,40}):\s+(\S.*)$/.exec(t);
      const testo = m ? m[2] : t;
      const era = tempi.get(norm(testo));
      p = { titolo: m ? m[1].trim() : era?.titolo || "", testo, secondi: era ? era.secondi : durataNelTesto(testo) };
    } else if (riga && String(riga.testo || "").trim()) {
      const sec = Number(riga.secondi) > 0 ? Number(riga.secondi) : Number(riga.minuti) > 0 ? Number(riga.minuti) * 60 : null;
      p = { titolo: String(riga.titolo || "").trim(), testo: String(riga.testo).trim(), secondi: sec ?? null };
    } else continue;
    passi.push({ titolo: p.titolo.slice(0, 60), testo: lega(p.testo).slice(0, 2000), secondi: p.secondi ? Math.min(Math.round(p.secondi), 48 * 3600) : null });
  }
  const porzioni = Math.round(Number(x.porzioni));
  return {
    nome: String(x.nome || "").trim().slice(0, 120), descrizione: String(x.descrizione || "").trim().slice(0, 600),
    porzioni: porzioni >= 1 && porzioni <= 100 ? porzioni : 4, ingredienti: ingredienti.slice(0, 80), passi: passi.slice(0, 60),
    note: String(x.note || "").trim().slice(0, 3000),
  };
}

/** Il testo di un passo con i nomi tra graffe al posto degli id: così si legge e si riscrive nel foglio di modifica. */
export function testoConNomi(testo, ingredienti = []) {
  return String(testo || "").replace(/\{([^{}]+)\}/g, (tutto, id) => { const i = ingredienti.find((y) => y.id === id); return i ? `{${i.nome}}` : tutto; });
}

/** Un passo come riga del foglio di modifica: «Titolo: testo». */
export const rigaPasso = (p, ingredienti) => `${p.titolo ? `${p.titolo}: ` : ""}${testoConNomi(p.testo, ingredienti)}`;

// ───────────── Dosi adattate ─────────────

const FRAZIONI = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]];
const decimale = (n, cifre = 2) => String(Math.round(n * 10 ** cifre) / 10 ** cifre).replace(".", ",");

/** Un numero «da cucina» con le frazioni: 0,5 → ½, 1,5 → 1 ½, 2,3 → 2 ⅓. */
function conFrazioni(n) {
  const intero = Math.floor(n + 1e-9), resto = n - intero;
  if (resto < 0.09) return String(intero || (n > 0 ? "¼" : 0));
  if (resto > 0.91) return String(intero + 1);
  const [, segno] = FRAZIONI.reduce((a, b) => (Math.abs(b[0] - resto) < Math.abs(a[0] - resto) ? b : a));
  return intero ? `${intero} ${segno}` : segno;
}

/**
 * Una dose adattata, pronta da leggere: { numero, unita, testo }. Grammi e millilitri si arrotondano (mezzi sotto i
 * 10, interi sotto i 100, di 5 in 5 sopra) e diventano kg e litri da 1000 in su; kg e litri sotto 1 tornano g e ml;
 * il resto (cucchiai, pezzi) va a quarti e terzi. `esatta`: senza arrotondare (per il campo in cui la si corregge).
 */
export function dose(quantita, unita = "", fattore = 1) {
  if (quantita == null) return { numero: "", unita: "", testo: "" };
  let q = quantita * fattore, u = unitaNota(unita);
  if (u === "kg" && q < 1) { q *= 1000; u = "g"; }
  else if (u === "g" && q >= 1000) { q /= 1000; u = "kg"; }
  else if ((u === "l" && q < 1) || u === "cl") { q *= u === "cl" ? 10 : 1000; u = "ml"; }
  if (u === "ml" && q >= 1000) { q /= 1000; u = "l"; }
  let n;
  if (u === "g" || u === "ml") n = decimale(q < 10 ? Math.max(0.5, Math.round(q * 2) / 2) : q < 100 ? Math.round(q) : Math.round(q / 5) * 5, 1);
  else if (u === "kg" || u === "l") n = decimale(q, q < 10 ? 2 : 1);
  else if (u === "oz" || u === "lb" || u === "fl oz") n = decimale(q, 1);
  else n = conFrazioni(q);
  const plurale = PLURALE.get(u) && (q > 1.01 || /^\d+ /.test(n)) ? PLURALE.get(u) : u;
  return { numero: n, unita: plurale, testo: [n, plurale].filter(Boolean).join(" ") };
}

/** «200 g di farina», «2 uova», «sale»: un ingrediente dentro la frase di un passo. */
export function ingredienteInFrase(i, fattore = 1) {
  const d = dose(i.quantita, i.unita, fattore);
  if (!d.testo) return { dose: "", nome: i.nome };
  return { dose: d.testo, nome: d.unita ? `di ${i.nome}` : i.nome };
}

/** Il testo di un passo a pezzi: stringhe e { ingrediente } dove c'era «{id}». */
export function pezziPasso(testo, ingredienti = []) {
  const out = [];
  let ultimo = 0;
  const re = /\{([^{}]+)\}/g;
  for (let m; (m = re.exec(testo || ""));) {
    const i = ingredienti.find((y) => y.id === m[1]);
    if (!i) continue;
    if (m.index > ultimo) out.push(testo.slice(ultimo, m.index));
    out.push({ ingrediente: i });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < (testo || "").length) out.push(testo.slice(ultimo));
  return out;
}

/** Le porzioni che corrispondono a un fattore (per la riga «Porzioni» dopo aver corretto una dose a mano). */
export function porzioniPer(base, fattore) {
  const p = (base || 1) * fattore;
  return Math.abs(p - Math.round(p)) < 0.05 ? String(Math.round(p)) : decimale(p, 1);
}

/** Tempo totale dei passi con un tempo, in secondi. */
export const tempoTotale = (r) => (r.passi || []).reduce((n, p) => n + (p.secondi || 0), 0);

/** Gli ingredienti come voci della lista della spesa: { text, detail } con la dose adattata nel dettaglio («300 g»). */
export function vociPerLista(r, fattore = 1) {
  return (r.ingredienti || []).map((i) => ({
    text: i.nome.replace(/\s+/g, " ").trim(),
    detail: dose(i.quantita, i.unita, fattore).testo,
  })).filter((v) => v.text);
}

/** Ricerca: tutte le parole nel nome, nella descrizione o tra gli ingredienti. */
export function ricettaTrovata(r, testo) {
  const parole = norm(testo).split(/\s+/).filter(Boolean);
  if (!parole.length) return true;
  const dove = norm([r.nome, r.descrizione, ...(r.ingredienti || []).map((i) => i.nome)].join(" "));
  return parole.every((p) => dove.includes(p));
}
