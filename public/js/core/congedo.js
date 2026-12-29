// Congedi (1/12, richiesta di Mattia): regole e conti del piano dei congedi per una nascita, senza interfaccia.
// Caso coperto: un genitore dipendente del settore privato (il padre) e l'altra autonoma iscritta alla Gestione
// separata INPS (la madre). Qui stanno solo le regole generali, lette sulle schede INPS il 1° dicembre 2026 (FONTI) e, per la
// manovra 2027 e i sostegni, sulla stampa il 29 dicembre 2026 (testo della Camera, comma 267 e 268; non la Gazzetta);
// ciò che è della casa (data della nascita, chi è dipendente, integrazione dell'azienda, reddito, mesi di parentale, fascia
// ISEE, cose fatte) sta in Firestore, `leave_plans` (docs/MODELLO-DATI.md), e arriva qui come `piano`. Il repository è pubblico (regola 6).
//
// Chi: «dip» il genitore dipendente, «aut» l'autonoma, «insieme» tutti e due.
// I testi dei fogli sono nel formato di testoRicco (ui.js): «## » titoli, «- » elenchi, **grassetto**.
// I testi parlano a chi guarda (1/12, richiesta di Mattia: il modulo è di tutti e due): in seconda persona a chi legge,
// col nome all'altra persona. `chi` = { dip: { tu, nome }, aut: { tu, nome } }: i nomi vengono dalla casa, non dal codice.

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** «2027-03-10» → Date a mezzanotte, ora del telefono; null se non è una data. */
export function giorno(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 ? d : null;
}
/** Stesso giorno, n mesi dopo (o prima); a fine mese si ferma all'ultimo giorno (31 gennaio + 1 mese = 28 febbraio). */
export function piuMesi(d, n) {
  const r = new Date(d.getFullYear(), d.getMonth() + n, d.getDate());
  if (r.getDate() !== d.getDate()) r.setDate(0);
  return r;
}
export function piuGiorni(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
/** «10 marzo 2027». */
export const dataLunga = (d) => `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`;
/** «10 mar». */
export const dataBreve = (d) => `${d.getDate()} ${MESI[d.getMonth()].slice(0, 3)}`;
// Punto delle migliaia anche a quattro cifre («7.943 €»): toLocaleString in italiano lo mette solo da cinque.
const euro = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;

/** L'integrazione dell'azienda sull'indennità INPS, in punti percentuali (0–70). */
export function integrazione(piano) {
  const n = Number(piano?.integrazione);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 70) : 0;
}
/** Quanto prende il dipendente in congedo parentale: { alta, bassa } in percentuale (80% e 30% INPS più l'azienda). */
export function percentuali(piano) {
  const i = integrazione(piano);
  return { alta: Math.min(100, 80 + i), bassa: Math.min(100, 30 + i) };
}
/** Reddito annuo dell'autonoma, se scritto. */
const redditoDi = (piano) => (Number(piano?.reddito) > 0 ? Number(piano.reddito) : null);
/** Indennità di maternità della Gestione separata: 80% di 1/365 del reddito per ogni giorno, 5 mesi (≈151 giorni). */
export const stimaMaternita = (reddito) => (reddito / 365) * 0.8 * 151;
/** Congedo parentale della Gestione separata: 30% di 1/365 del reddito al giorno, per un mese di 30 giorni. */
export const stimaParentale = (reddito) => (reddito / 365) * 0.3 * 30;

/** Mesi di parentale che il dipendente pensa di prendere (0,5–7, a mezzi mesi); 3 finché non è scritto. */
export function mesiParentale(piano) {
  const m = Math.round(Number(piano?.parentaleMesi) * 2) / 2;
  return m >= 0.5 ? Math.min(m, 7) : 3;
}
/** «2 mesi e mezzo», «un mese», «mezzo mese». */
export function durataMesi(m) {
  const interi = Math.floor(m), mezzo = m % 1 ? " e mezzo" : "";
  return !interi ? "mezzo mese" : interi === 1 ? `un mese${mezzo}` : `${interi} mesi${mezzo}`;
}
/** Il parentale nel piano: { mesi, da, a } (`a` = il giorno del rientro). Senza un inizio scritto parte a maternità finita. */
export function parentale(piano) {
  const n = giorno(piano?.nascita);
  if (!n) return null;
  const mesi = mesiParentale(piano);
  const scelto = giorno(piano?.parentaleDal);
  const da = scelto && scelto > n ? scelto : piuMesi(n, 3);
  return { mesi, da, a: piuGiorni(piuMesi(da, Math.floor(mesi)), mesi % 1 ? 15 : 0) };
}
/** Fascia ISEE rispetto ai 40.000 euro, che decide bonus nuovi nati e Nidi gratis: «sopra» | «sotto» | null (non scritta). */
export const fasciaIsee = (piano) => (["sopra", "sotto"].includes(piano?.isee) ? piano.isee : null);
/** Il nido: il primo settembre in cui il bambino ha almeno tre mesi (bonus nido e Nidi gratis: dai 3 ai 36 mesi). */
function inizioNido(n) {
  const tre = piuMesi(n, 3);
  const settembre = new Date(tre.getFullYear(), 8, 1);
  return tre <= settembre ? settembre : new Date(tre.getFullYear() + 1, 8, 1);
}

/**
 * Le cose da fare, con la data calcolata dalla nascita: [{ id, chi, data (Date | null), testo, sotto, pagina? }], in ordine di
 * data; quelle senza un giorno preciso in fondo. Gli id restano fermi: sono quelli segnati in `piano.fatte`.
 */
export function scadenze(piano) {
  const n = giorno(piano?.nascita);
  if (!n) return [];
  const par = parentale(piano);
  const isee = fasciaIsee(piano);
  const voci = [
    { id: "maternita", chi: "aut", data: piuMesi(n, -2), testo: "Domanda di indennità di maternità", sotto: "all'INPS, meglio prima che inizi il periodo; il medico invia il certificato di gravidanza", pagina: PAGINE.maternita },
    { id: "paternita-inizio", chi: "dip", data: piuMesi(n, -2), testo: "Primo giorno utile per la paternità", sotto: "i 10 giorni si possono usare da qui", pagina: PAGINE.paternita },
    { id: "paternita-avviso", chi: "dip", data: piuGiorni(n, -5), testo: "Comunicare all'azienda i giorni di paternità", sotto: "per iscritto, almeno 5 giorni prima" },
    { id: "nascita", chi: "insieme", data: n, testo: "Nascita", sotto: "dichiarazione in ospedale o in Comune, codice fiscale" },
    { id: "riposi", chi: "dip", data: piuGiorni(n, 1), testo: "Domanda dei riposi giornalieri", sotto: "a INPS e azienda, prima del primo giorno d'uso", pagina: PAGINE.riposi },
    { id: "parto", chi: "aut", data: piuGiorni(n, 30), testo: "Comunicare all'INPS la data del parto", sotto: "entro 30 giorni", pagina: PAGINE.maternita },
    { id: "toscana", chi: "aut", data: piuGiorni(n, 30), testo: "Contributo di 500 euro della Regione Toscana", sotto: "annunciato: guardare se sono usciti requisiti e domanda", pagina: PAGINE.toscana },
    { id: "isee", chi: "insieme", data: piuGiorni(n, 40), testo: "ISEE con il neonato nel nucleo", sotto: isee === "sopra" ? "facoltativo: sotto i 48.000 euro circa l'assegno unico supera il minimo" : "serve per assegno unico, bonus e nido", pagina: PAGINE.isee },
    { id: "parentale-domanda", chi: "dip", data: piuGiorni(par.da, -5), testo: "Domanda di congedo parentale", sotto: "all'INPS prima dell'inizio, all'azienda per iscritto almeno 5 giorni prima", pagina: PAGINE.parentale },
    { id: "parentale-inizio", chi: "dip", data: par.da, testo: "Inizio del congedo parentale", sotto: `${durataMesi(par.mesi)}, un'ipotesi: si cambia nei dati del piano` },
    { id: "parentale-fine", chi: "dip", data: par.a, testo: "Rientro dal congedo parentale", sotto: "il blocco si chiude con un giorno di lavoro effettivo" },
    { id: "maternita-fine", chi: "aut", data: piuMesi(n, 3), testo: "Fine dell'indennità di maternità", sotto: "un mese dopo con il periodo flessibile" },
    { id: "contributo", chi: "aut", data: piuMesi(n, 3), testo: "Contributo per baby-sitter o nido", sotto: "fino a 500 euro al mese per 3 mesi, al posto del parentale; si apre con il decreto", pagina: PAGINE.contributo },
    // Il fondo è solo per i nati dal 2027: lo apre l'INPS da sé entro tre mesi, resta da controllare.
    n.getFullYear() >= 2027 ? { id: "fondo", chi: "insieme", data: piuMesi(n, 3), testo: "Controllare il fondo «Valore nuovi nati»", sotto: "lo apre l'INPS, senza domanda: si vede in MyINPS", pagina: PAGINE.fondo } : null,
    { id: "assegno", chi: "insieme", data: piuGiorni(n, 120), testo: "Domanda di assegno unico", sotto: "appena c'è il codice fiscale; entro 120 giorni per avere gli arretrati", pagina: PAGINE.assegno },
    isee !== "sopra" ? { id: "nuovi-nati", chi: "insieme", data: piuGiorni(n, 120), testo: "Domanda del bonus nuovi nati", sotto: "1.000 euro, con ISEE fino a 40.000; entro 120 giorni", pagina: PAGINE.bonus } : null,
    { id: "paternita-fine", chi: "dip", data: piuMesi(n, 5), testo: "Ultimo giorno per i 10 giorni di paternità", sotto: "cinque mesi dalla nascita" },
    { id: "bonus-nido", chi: "insieme", data: new Date(inizioNido(n).getFullYear(), 11, 31), testo: "Domanda del bonus nido INPS", sotto: `${isee === "sopra" ? "1.500 euro l'anno" : "fino a 3.600 euro l'anno"}; dopo l'iscrizione, entro fine anno`, pagina: PAGINE.bonusNido },
    { id: "riposi-fine", chi: "dip", data: piuMesi(n, 12), testo: "Fine dei riposi giornalieri", sotto: "primo compleanno" },
    isee === "sopra"
      ? { id: "nido", chi: "insieme", data: null, testo: "Iscrizione al nido", sotto: "bando del Comune in primavera, per settembre" }
      : { id: "nido", chi: "insieme", data: null, testo: "Iscrizione al nido e bando Nidi gratis", sotto: "in primavera, per settembre", pagina: PAGINE.nidiGratis },
  ].filter(Boolean);
  return voci.sort((a, b) => (a.data ? a.data.getTime() : Infinity) - (b.data ? b.data.getTime() : Infinity));
}

/**
 * Il primo anno su una linea (1/12, come nella pagina fatta in chat): dai tre mesi prima della nascita ai dodici dopo.
 * Ritorna { inizio, fine, nascita, mesi: [Date] (primo di ogni mese), righe: [{ id, chi, nome, da, a, ipotesi, tratti? }] };
 * null senza una data di nascita valida. Le ipotesi (parentale, contributo, nido a settembre) si disegnano a tratti; `tratti` =
 * [[da, a]] quando un periodo si interrompe (i riposi durante il parentale, che si prende a giornate intere).
 */
export function anno(piano) {
  const n = giorno(piano?.nascita);
  if (!n) return null;
  const p = percentuali(piano);
  const inizio = new Date(n.getFullYear(), n.getMonth() - 3, 1);
  const fine = new Date(n.getFullYear(), n.getMonth() + 13, 1);
  const mesi = [];
  for (let d = new Date(inizio); d < fine; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) mesi.push(d);
  const nido = inizioNido(n);
  const par = parentale(piano);
  const isee = fasciaIsee(piano);
  const anno1 = piuMesi(n, 12);
  const righe = [
    { id: "maternita", chi: "aut", nome: "Indennità di maternità, 80%", da: piuMesi(n, -2), a: piuMesi(n, 3) },
    { id: "paternita", chi: "dip", nome: "Paternità, finestra dei 10 giorni", da: piuMesi(n, -2), a: piuMesi(n, 5) },
    { id: "parentale", chi: "dip", nome: `Parentale al ${p.alta}%${par.mesi > 3 ? `, poi ${p.bassa}%` : ""}: ${durataMesi(par.mesi)}`, da: par.da, a: par.a, ipotesi: true },
    { id: "riposi", chi: "dip", nome: "Riposi giornalieri, 2 ore al giorno", da: n, a: anno1,
      tratti: [[n, par.da < anno1 ? par.da : anno1], [par.a, anno1]].filter(([da, a]) => da < a) },
    { id: "contributo", chi: "aut", nome: "Baby-sitter o nido, 500 € per 3 mesi", da: piuMesi(n, 3), a: piuMesi(n, 14), ipotesi: true },
    { id: "assegno", chi: "insieme", nome: isee === "sopra" ? "Assegno unico, circa 90 € al mese" : "Assegno unico, ogni mese", da: piuMesi(n, -2), a: fine },
    { id: "nido", chi: "insieme", nome: isee === "sopra" ? "Nido, con il bonus INPS" : "Nido, bonus INPS e Nidi gratis", da: nido, a: fine, ipotesi: true },
  ].filter((r) => r.da < fine);
  return { inizio, fine, nascita: n, mesi, righe };
}

/**
 * Una persona del piano vista da chi legge: `tu` (è chi guarda) e il nome proprio. Dà le parole per scriverne:
 * `sogg` soggetto a metà frase («tu» | «Giulia»), `Sogg` a inizio frase, `a` («a te» | «a Giulia»),
 * `v(seconda, terza)` sceglie la forma («prendi» | «prende»), `fa(seconda, terza)` mette anche il soggetto
 * («prendi» | «Giulia prende»: in seconda persona il soggetto non si scrive).
 */
export function persona({ tu = false, nome = "" } = {}) {
  const n = String(nome || "").trim() || "l'altra persona";
  const sogg = tu ? "tu" : n;
  const v = (seconda, terza) => (tu ? seconda : terza);
  return { tu, nome: n, sogg, Sogg: sogg.charAt(0).toUpperCase() + sogg.slice(1), a: tu ? "a te" : `a ${n}`, v,
    fa: (seconda, terza) => (tu ? seconda : `${n} ${terza}`),
    Fa: (seconda, terza) => { const t = tu ? seconda : `${n} ${terza}`; return t.charAt(0).toUpperCase() + t.slice(1); } };
}

/**
 * Cosa spetta, come righe che si aprono: [{ id, chi, icona, titolo, sotto, valore?, sostegno?, testo, pagine? }]. `valore` è la
 * percentuale pagata o l'importo, a destra della riga; `sostegno` segna gli aiuti da chiedere di tutti e due; `pagine` le pagine dei servizi in fondo al foglio. `sotto` è la riga breve sotto il
 * titolo, `testo` il foglio di lettura. Senza una data di nascita valida i periodi restano senza date.
 */
export function strumenti(piano, chi = { dip: { tu: true }, aut: { tu: false } }) {
  const D = persona(chi?.dip), A = persona(chi?.aut);
  const n = giorno(piano?.nascita);
  const p = percentuali(piano);
  const i = integrazione(piano);
  const conAzienda = (inps, tot) => (i ? `${tot}% (${inps}% INPS + ${i}% azienda)` : `${inps}%`);
  const il = (d) => (d ? dataLunga(d) : "…");
  const r = redditoDi(piano);
  const par = parentale(piano);
  const isee = fasciaIsee(piano);
  const sopra = isee === "sopra";
  const scritto = par && Number(piano?.parentaleMesi) > 0; // i mesi li avete scelti voi, non sono il valore di partenza

  return [
    {
      id: "paternita", chi: "dip", icona: "calendario", titolo: "Congedo di paternità", sotto: "10 giorni lavorativi, anche separati", valore: "100%", pagine: [PAGINE.paternita],
      testo: `10 giorni lavorativi pagati al 100%, dal ${il(n && piuMesi(n, -2))} al ${il(n && piuMesi(n, 5))}.

- A giorni, anche separati. Non a ore.
- Contano solo i giorni lavorativi: due settimane di calendario.
- ${D.Fa("Puoi usarli", "può usarli")} già prima del parto, per esempio per visite ed esami.
- Chi lo usa non può essere licenziato fino al primo compleanno del figlio.

## Come si chiede
${D.Fa("Comunichi", "comunica")} all'azienda le date per iscritto, almeno 5 giorni prima. Nessuna domanda all'INPS: l'indennità arriva in busta paga.`,
    },
    {
      id: "parentale", chi: "dip", icona: "persone", titolo: "Congedo parentale", sotto: scritto ? `${durataMesi(par.mesi)}, dal ${dataBreve(par.da)} al ${dataBreve(par.a)}` : `3 mesi, poi ${p.bassa}% fino al sesto`, valore: `${p.alta}%`, pagine: [PAGINE.parentale, PAGINE.quartoMese, PAGINE.ccnl],
      testo: `${D.Fa("Hai", "ha")} fino a 6 mesi, 7 se ne ${D.v("prendi", "prende")} almeno 3. Dal giorno dopo la nascita fino ai 14 anni.

## Quanto
- **Mesi 1-3**: ${conAzienda(80, p.alta)}. Da usare entro il ${il(n && piuMesi(n, 72))}.
- **Quarto mese**: la manovra 2027 porta da 3 a 4 i mesi all'80% per il primo figlio, ma sono della coppia. I giornali non concordano se un genitore da solo può prenderli tutti e 4, e a chi è in Gestione separata l'80% non spetta: contate su 3 finché l'INPS non esce con la circolare.
- **Fino al sesto mese**: ${conAzienda(30, p.bassa)}. Entro il ${il(n && piuMesi(n, 168))}.
- **Settimo mese**: non pagato, salvo reddito sotto 19.885 euro (soglia 2026).${par ? `\n\n## Nel piano\n${durataMesi(par.mesi).replace(/^./, (c) => c.toUpperCase())}, dal ${il(par.da)} al rientro del ${il(par.a)}${par.mesi <= 3 ? `: tutto al ${p.alta}%` : `: i primi 3 mesi al ${p.alta}%, poi al ${p.bassa}%`}. È un'ipotesi: mesi e inizio si cambiano nei dati del piano.` : ""}

## Regole
- L'80% spetta solo al genitore dipendente: i mesi maggiorati sono tutti ${D.v("tuoi", `di ${D.nome}`)}.
- Prima del parentale va preso almeno un giorno di paternità: l'80% è legato alla fine di quel congedo.
- La coppia ha 9 mesi pagati: 3 di ciascuno e 3 a scelta. Se ${A.fa("usi solo i tuoi 3", "usa solo i suoi 3")}, ${D.fa("arrivi a 6", "arriva a 6")}.
- A mesi, a giorni o a ore. Ogni blocco va chiuso con un rientro effettivo, altrimenti sabati e domeniche in mezzo contano come congedo.
- Ferie, tredicesima e quattordicesima non si riducono (CCNL Terziario, art. 198).

## Come si chiede
- Preavviso scritto all'azienda di almeno 5 giorni. Per periodi sotto i 15 giorni nello stesso mese, richiesta mensile con il calendario.
- Domanda online all'INPS prima dell'inizio: presentata dopo, paga solo i giorni successivi.
- L'azienda anticipa l'indennità. L'INPS ha 55 giorni per rispondere, ma non serve aspettare.`,
    },
    {
      id: "riposi", chi: "dip", icona: "orologio", titolo: "Riposi giornalieri", sotto: `2 ore al giorno${n ? ` fino al ${dataBreve(piuMesi(n, 12))}` : ""}`, valore: "100%", pagine: [PAGINE.riposi, PAGINE.circolare140],
      testo: `2 ore al giorno pagate al 100% fino al ${il(n && piuMesi(n, 12))}. Spettano ${D.a} perché ${A.fa("sei autonoma", "è autonoma")}.

- 2 ore con un orario giornaliero di almeno 6 ore, 1 ora sotto.
- Dalla nascita, anche mentre ${A.fa("ricevi", "riceve")} l'indennità di maternità.
- Non spettano nei periodi in cui ${A.fa("sei", "è")} in congedo parentale.
- Valgono nei giorni lavorati. Il cumulo nello stesso giorno con il parentale a ore va verificato.

## Come si chiede
Domanda online all'INPS e all'azienda, prima del primo giorno. Si usano subito, senza attendere l'esito. Con l'azienda si concorda se entrare dopo o uscire prima.`,
    },
    {
      id: "malattia", chi: "dip", icona: "salute", titolo: "Malattia del figlio", sotto: "senza limite fino a 3 anni, non retribuita", valore: "0%",
      testo: `Fino ai 3 anni senza limite di giorni; dai 3 ai 14 anni, 10 giorni l'anno per genitore. Non retribuita, con il certificato del pediatra.`,
    },
    {
      id: "maternita", chi: "aut", icona: "calendario", titolo: "Indennità di maternità",
      sotto: r ? `5 mesi, circa ${euro(stimaMaternita(r))} lordi` : "5 mesi, anche lavorando", valore: "80%", pagine: [PAGINE.maternita, PAGINE.freelance],
      testo: `5 mesi più il giorno del parto, all'80% del reddito, pagati dall'INPS con bonifico. ${A.Fa("Puoi", "può")} continuare a lavorare e fatturare.

## Periodo
- **Standard**, 2 mesi prima e 3 dopo: dal ${il(n && piuMesi(n, -2))} al ${il(n && piuMesi(n, 3))}.
- **Flessibile**, 1 mese prima e 4 dopo: dal ${il(n && piuMesi(n, -1))} al ${il(n && piuMesi(n, 4))}. Si sceglie nella domanda, senza certificato.
- L'importo totale è lo stesso: cambia solo quali mesi copre.

## Quanto
- 80% × reddito ÷ 365 per ogni giorno del periodo, sul reddito utile ai fini contributivi.${r ? `\n- Con ${euro(r)} l'anno: circa ${euro(stimaMaternita(r))} lordi in tutto.` : ""}
- 3 mesi in più solo con il reddito dell'anno prima sotto 9.532 euro (soglia 2026).

## Requisiti
- ${A.v("La tua iscrizione", `L'iscrizione di ${A.nome}`)} alla Gestione separata: si controlla nel cassetto previdenziale INPS. Con una cassa professionale le regole sono quelle della cassa.
- Almeno un mese di contributi nei 12 mesi prima dell'inizio, in regola.

## Come si chiede
- Il medico invia all'INPS il certificato di gravidanza con la data presunta.
- Domanda online su inps.it, «Domande di maternità e paternità», meglio prima dell'inizio del periodo.
- Entro 30 giorni dal parto si comunica all'INPS la data di nascita.
- Il diritto si perde un anno dopo la fine del periodo.`,
    },
    {
      id: "dopo", chi: "aut", icona: "scambio", titolo: "Dopo la maternità",
      sotto: r ? `parentale: circa ${euro(stimaParentale(r))} al mese` : "parentale al 30% o contributo nido", valore: "30%", pagine: [PAGINE.parentaleGS, PAGINE.contributo],
      testo: `Tre strade, anche combinate.

## Riprendere a lavorare
Mentre ${D.fa("usi i tuoi", "usa i suoi")} mesi di parentale pagati al ${p.alta}%. È la combinazione che perde meno.

## Congedo parentale
- 3 mesi ${A.v("tuoi", `di ${A.nome}`)}, non trasferibili, al 30% di 1/365 del reddito al giorno.${r ? ` Circa ${euro(stimaParentale(r))} lordi al mese.` : ""}
- Entro il ${il(n && piuMesi(n, 144))} (12 anni), a giorni e non a ore.
- Bisogna sospendere davvero l'attività. Domanda all'INPS prima dell'inizio.
- Quando ${A.fa("sei", "è")} in congedo parentale, ${D.fa("perdi", "perde")} i riposi giornalieri: conviene ${A.v("prenderlo", "che lo prenda")} quando ${D.fa("sei", "è")} già in congedo.

## Contributo per baby-sitter o nido
- Fino a 500 euro al mese per 3 mesi, al posto del parentale e senza smettere di lavorare.
- Il parentale rende più di 500 euro al mese solo con un reddito annuo sopra 20.000 euro circa${r ? `: con ${euro(r)} sono circa ${euro(stimaParentale(r))} al mese, ma bisogna fermarsi` : ""}.`,
    },
    {
      id: "contributo", chi: "aut", icona: "regalo", titolo: "Contributo baby-sitter o nido", sotto: "al mese per 3 mesi, si apre con il decreto", valore: "500 €", pagine: [PAGINE.contributo],
      testo: `Fino a 500 euro al mese, per 3 mesi al massimo, per baby-sitter o servizi per l'infanzia. È nella manovra 2027 (comma 268 del testo della Camera), in prova dal 2027 al 2029.

- Per chi è autonomo e iscritto all'INPS, Gestione separata compresa secondo la stampa. La relazione tecnica e il testo non coincidono del tutto: decide il decreto.
- Al posto del congedo parentale: ${A.fa("scegli", "sceglie")} l'uno o l'altro. ${A.Fa("Puoi", "può")} continuare a lavorare.
- Da usare negli 11 mesi dopo la maternità: dal ${il(n && piuMesi(n, 3))} al ${il(n && piuMesi(n, 14))}.
- I fondi sono 15 milioni l'anno: conviene chiederlo appena si apre.
- Le fonti lette non parlano di un limite di ISEE.

## Come si chiede
Non ancora: serve un decreto, atteso entro 60 giorni dall'entrata in vigore della legge. Poi l'INPS dirà come fare domanda.`,
    },
    {
      id: "toscana", chi: "aut", icona: "regalo", titolo: "Contributo della Toscana", sotto: "una volta sola, annunciato per il 2027", valore: "500 €", pagine: [PAGINE.toscana],
      testo: `«Si nasce in Toscana»: 500 euro alle neomamme dal 2027, quindi ${A.a}.

**Annunciato** dalla Regione il 22 ottobre 2026. Al 29 dicembre non risultano requisiti, eventuale limite di ISEE né modo di fare domanda. I fondi annunciati bastano per circa 10.000 contributi: conviene controllare subito dopo la nascita.`,
    },
    {
      id: "incastro", chi: "insieme", icona: "ripeti", titolo: "Come incastrare i mesi", sotto: "un'ipotesi per il primo anno",
      testo: `Un'ipotesi, da adattare.

- **Nascita**: ${D.Fa("prendi", "prende")} i 10 giorni di paternità; ${A.fa("ricevi", "riceve")} l'indennità di maternità e ${A.v("riduci", "riduce")} il lavoro quanto serve.
- **${D.v("Dal tuo rientro", `Dal rientro di ${D.nome}`)}**: riposi giornalieri, giornata più corta di 2 ore a stipendio pieno.
- **Dal ${il(n && piuMesi(n, 3))}**: finisce l'indennità di maternità e ${A.fa("riprendi", "riprende")} i clienti.
- **Dal ${il(par?.da)} al ${il(par?.a)}**: ${D.fa("sei", "è")} in parentale per ${par ? durataMesi(par.mesi) : "…"}, ${!par || par.mesi <= 3 ? `al ${p.alta}%` : `3 mesi al ${p.alta}% e il resto al ${p.bassa}%`}. In quei giorni niente riposi giornalieri.
- **${n && inizioNido(n) > par.a ? `Dal rientro al ${dataLunga(inizioNido(n))}` : "Se il nido tarda"}**: restano da coprire con ${A.v("il tuo contributo", `il contributo di ${A.nome}`)} per baby-sitter, quando si apre, o con le ferie.
- **Settembre**: nido, con il bonus INPS${sopra ? " da 1.500 euro l'anno" : " e, se l'ISEE lo consente, Nidi gratis"}.
- **Riserva**: ${A.v("il tuo parentale", `il parentale di ${A.nome}`)} (in alternativa al contributo) e ${D.v("i tuoi mesi rimasti", `i mesi rimasti di ${D.nome}`)}, per estati e imprevisti.

Regola d'incastro: quando ${A.fa("sei", "è")} in congedo parentale, ${D.fa("perdi", "perde")} i riposi giornalieri.`,
    },
    {
      id: "assegno", chi: "insieme", sostegno: true, icona: "regalo", titolo: "Assegno unico", sotto: sopra ? "al mese il primo anno, poi circa 60" : "ogni mese, in base all'ISEE", valore: sopra ? "90 €" : null, pagine: [PAGINE.assegno, PAGINE.assegnoImporti, PAGINE.isee],
      testo: `Ogni mese, a tutti: cambia l'importo.

- **Con ISEE alto o senza ISEE**: il minimo, 58,30 euro al mese nel 2026 e circa 60 nel 2027. Fino al primo compleanno aumenta della metà: circa 90 euro.
- **Il minimo scatta sopra i 46.582 euro** di ISEE (2026; circa 48.000 nel 2027). Tra 40.000 e quella soglia si prende un po' di più: solo in quel caso l'ISEE serve.
- Gli importi del 2027 sono stime sull'inflazione: li fissa la circolare INPS di inizio anno.

## Come si chiede
Fa domanda uno dei due sul sito INPS, dopo la nascita, con il codice fiscale del bambino. Decorre dal settimo mese di gravidanza: entro il ${il(n && piuGiorni(n, 120))} arrivano anche gli arretrati, dopo si perdono.`,
    },
    {
      id: "bonus-nido", chi: "insieme", sostegno: true, icona: "regalo", titolo: "Bonus nido INPS", sotto: sopra ? "l'anno, circa 136 € al mese" : "l'anno al massimo, in base all'ISEE", valore: sopra ? "1.500 €" : "3.600 €", pagine: [PAGINE.bonusNido],
      testo: `Rimborsa la retta del nido, pubblico o privato autorizzato, fino ai 3 anni.

- **ISEE sopra 40.000 euro o senza ISEE**: fino a 1.500 euro l'anno, circa 136 al mese per 11 mesi.
- **ISEE fino a 40.000 euro**: fino a 3.600 euro l'anno.
- Mai più della retta pagata, un mese alla volta.

## Come si chiede
Domanda sul sito INPS dopo l'iscrizione, fatta dal genitore che paga la retta, entro il 31 dicembre dell'anno di frequenza. Si allegano le ricevute dei mesi pagati. Una domanda accolta dovrebbe valere anche per gli anni dopo: da confermare quando la fate.`,
    },
    n && n.getFullYear() < 2027 ? null : {
      id: "fondo", chi: "insieme", sostegno: true, icona: "regalo", titolo: "Fondo «Valore nuovi nati»", sotto: "l'anno fino ai 18, su un conto del bambino", valore: "100 €", pagine: [PAGINE.fondo],
      testo: `Dalla manovra 2027, per i nati dal 1° gennaio 2027: lo Stato versa 100 euro l'anno fino ai 18 anni, 1.800 in tutto, su una posizione INPS intestata al bambino. Senza limiti di ISEE.

## Come si chiede
Non si chiede: la posizione la apre l'INPS entro tre mesi dalla nascita. Da controllare in MyINPS dal ${il(n && piuMesi(n, 3))}.`,
    },
    sopra ? null : {
      id: "nuovi-nati", chi: "insieme", sostegno: true, icona: "regalo", titolo: "Bonus nuovi nati", sotto: "una volta sola, ISEE fino a 40.000 €", valore: "1.000 €", pagine: [PAGINE.bonus, PAGINE.isee],
      testo: `1.000 euro una volta sola, con ISEE fino a 40.000 euro. Domanda all'INPS entro 120 giorni dalla nascita (${il(n && piuGiorni(n, 120))}), pena la decadenza.`,
    },
    sopra ? null : {
      id: "nidi-gratis", chi: "insieme", sostegno: true, icona: "regalo", titolo: "Nidi gratis", sotto: "Regione Toscana, ISEE fino a 40.000 €", pagine: [PAGINE.nidiGratis],
      testo: `Contributo della Regione sulla retta, oltre al bonus nido INPS. Con ISEE fino a 40.000 euro e bambini da 3 a 36 mesi. Bando 2027/28 atteso in primavera; il nido deve aderire e la domanda la fa chi ha chiesto il bonus nido.`,
    },
    sopra ? {
      id: "esclusi", chi: "insieme", icona: "info", titolo: "Cosa non vi spetta", sotto: "sostegni con ISEE fino a 40.000 €", pagine: [PAGINE.bonus, PAGINE.nidiGratis],
      testo: `Con l'ISEE sopra 40.000 euro restano fuori, e non sono tra le scadenze:

- **Bonus nuovi nati**: 1.000 euro una volta sola.
- **Nidi gratis** della Regione Toscana.
- **Bonus nido** nell'importo pieno: spetta quello da 1.500 euro.

Con un figlio solo non spetta nemmeno il bonus mamme lavoratrici, che parte da due figli.

Se l'ISEE fatto dopo la nascita scendesse sotto 40.000 euro, cambiate la fascia nei dati del piano: tornano le domande. Per il bonus nuovi nati c'è tempo fino al ${il(n && piuGiorni(n, 120))}.`,
    } : null,
    {
      id: "verifiche", chi: "insieme", icona: "avviso", titolo: "Da verificare", sotto: "quarto mese, decreto, importi 2027", pagine: [PAGINE.manovra, PAGINE.quartoMese, PAGINE.toscana],
      testo: `La manovra 2027 è passata alla Camera il 22 dicembre 2026; il voto finale del Senato, sullo stesso testo, era in calendario il 29 dicembre. In vigore dal 1° gennaio 2027. Qui le novità vengono dalla stampa: resta da rileggere il testo in Gazzetta Ufficiale.

- **Quarto mese all'80%**: spetta ${D.a} se ${A.fa("non sei dipendente", "non è dipendente")}? Nella circolare INPS. Fino a 3 mesi il dubbio non vi tocca.
- **Contributo baby-sitter o nido**: decreto, domanda e Gestione separata.
- **Assegno unico**: importi e soglie del 2027.
- ${A.v("La tua iscrizione", `L'iscrizione di ${A.nome}`)} alla Gestione separata: conferma dal cassetto previdenziale.
- Orario giornaliero ${D.v("del tuo contratto", `del contratto di ${D.nome}`)}: almeno 6 ore, per avere 2 ore di riposi.
- Riposi giornalieri e parentale a ore nello stesso giorno: chiedere a INPS o patronato.
- I 3 mesi «a scelta» tra un dipendente e un'iscritta alla Gestione separata: chiedere al patronato.${isee ? "" : "\n- ISEE sopra o sotto 40.000 euro: decide bonus nuovi nati e Nidi gratis. Si scrive nei dati del piano."}
- Toscana: requisiti e decorrenza dei 500 euro.
- Comune: date delle iscrizioni al nido.

Ricognizione su fonti pubbliche, non una consulenza.`,
    },
  ].filter(Boolean);
}

/**
 * Le pagine dei servizi (1/12, richiesta di Mattia: «ci volevo i link alle pagine dei servizi»): le schede INPS dove si
 * fa la domanda e le pagine di Regione e Comune. Le usano le scadenze, i fogli di «Cosa spetta» e le Fonti.
 */
export const PAGINE = {
  paternita: { nome: "INPS, congedo di paternità obbligatorio", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.congedo-di-paternit-obbligatorio-58988.congedo-di-paternit-obbligatorio.html" },
  parentale: { nome: "INPS, congedo parentale dei dipendenti", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.50583.indennit-di-congedo-parentale-per-lavoratrici-e-lavoratori-dipendenti.html" },
  riposi: { nome: "INPS, riposi giornalieri", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.50581.indennit-per-riposi-giornalieri-per-padri-e-madri-dipendenti.html" },
  circolare140: { nome: "INPS, circolare 140/2019: riposi del padre con madre autonoma", url: "https://servizi2.inps.it/CircolariZIP/Circolare%20numero%20140%20del%2018-11-2019.pdf" },
  maternita: { nome: "INPS, maternità della Gestione separata", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.indennit-di-maternit-paternit-per-lavoratrici-e-lavoratori-iscritti-alla-gestione-separata-58666.indennit-di-maternit-paternit-per-lavoratrici-e-lavoratori-iscritti-alla-gestione-separata.html" },
  freelance: { nome: "INPS, maternità e paternità da freelance", url: "https://www.inps.it/it/it/inps-comunica/notizie/dettaglio-news-page.news.2025.09.maternit-e-paternit-da-freelance.html" },
  parentaleGS: { nome: "INPS, congedo parentale della Gestione separata", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.50290.indennit-per-congedo-parentale-per-lavoratrici-e-lavoratori-iscritti-alla-gestione-separata.html" },
  assegno: { nome: "INPS, assegno unico", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.assegno-unico-e-universale-per-i-figli-a-carico-55984.assegno-unico-e-universale-per-i-figli-a-carico.html" },
  bonus: { nome: "INPS, bonus nuovi nati", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.bonus-nuovi-nati.html" },
  isee: { nome: "INPS, ISEE precompilato", url: "https://www.inps.it/it/it/dettaglio-scheda.it.schede-servizio-strumento.schede-servizi.Portale-unico-ISEE.html" },
  bonusNido: { nome: "INPS, bonus asilo nido", url: "https://www.inps.it/it/it/inps-comunica/notizie/dettaglio-news-page.news.2026.03.bonus-asilo-nido-2026-attivo-il-servizio-per-la-domanda.html" },
  nidiGratis: { nome: "Nidi gratis, Regione Toscana (ANCI Toscana)", url: "https://ancitoscana.it/nidi-gratis-2026-bando-per-le-famiglie/" },
  toscana: { nome: "«Si nasce in Toscana» (intoscana)", url: "https://www.intoscana.it/it/si-nasce-in-toscana-dalla-regione-dieci-milioni-di-euro-per-sostenere-la-natalita/" },
  ccnl: { nome: "CCNL Terziario, art. 198 (Lexplain)", url: "https://www.lexplain.it/congedo-parentale-dopo-il-rinnovo-del-contratto-commercio-2024/" },
  quartoMese: { nome: "Congedo parentale 2027, come si dividono i mesi all'80% (Money.it)", url: "https://www.money.it/congedo-parentale-2027-mesi-80-per-cento-manovra-come-funziona" },
  contributo: { nome: "Autonomi, 500 euro per baby-sitter e nido (Il Sole 24 Ore)", url: "https://www.ilsole24ore.com/art/genitori-partita-iva-fino-500-euro-mese-baby-sitting-e-nido-posto-congedo-parentale-AJCRE01B" },
  fondo: { nome: "Fondo Valore nuovi nati (ENAC)", url: "https://www.enacinforma.it/fondo-valore-nuovi-nati-100-euro/" },
  assegnoImporti: { nome: "Assegno unico 2027, importi e soglie (Il Gazzettino)", url: "https://www.ilgazzettino.it/economia/news/assegno_unico_aumenti_rivalutazione_soglie_isee_gennaio_niente_pagamento-9939120.html" },
  manovra: { nome: "Manovra 2027 articolo per articolo (Ticonsiglio)", url: "https://www.ticonsiglio.com/legge-di-bilancio-2027/" },
};

/** Le pagine lette per scrivere le regole: [{ nome, url }]. */
export const FONTI = Object.values(PAGINE);
