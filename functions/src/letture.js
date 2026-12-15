// Letture in più per Chiedi e per il connettore di claude.ai (15/12, richiesta di Mattia: «letture complete di tutta
// l'app»). Gli strumenti di sola lettura delle sezioni che src/chiedi.js non copriva: spese ricorrenti, piano dei
// congedi, Partite e campi del circolo, prodotti scansionati, banca, proposte in attesa, revisioni della settimana,
// bozze, e il profilo (casa, calendari, collegamenti, consumi dell'AI).
//
// Stesse regole di Chiedi: si legge con l'Admin SDK, quindi ogni strumento filtra a mano (`c.visibili`: le cose proprie
// e quelle condivise della propria casa). Le cose private dell'altra persona non entrano mai; ciò che è solo di chi lo
// scrive (Partite, banca, domande, consumi) si legge per `ownerUid`.
//
// Una sezione nuova dell'app: il suo strumento va qui (o in chiedi.js) e la sua collezione in COPERTURA (src/mcp.js);
// la prova del connettore si ferma se una collezione delle regole non è né coperta né esclusa.

const s = (x) => (typeof x === "string" ? x.trim() : "");
const MAX_GIORNI_CAMPI = 4;

export const STRUMENTI_IN_PIU = [
  { name: "ricorrenti", description: "Le spese ricorrenti della casa (affitto, bollette, abbonamenti): descrizione, importo, chi paga, ogni quanto e la prossima data.",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "congedi", description: "Il piano dei congedi per una nascita (sezione Congedi): giorno della nascita, chi è il genitore dipendente, integrazione dell'azienda, reddito dell'autonoma e le scadenze già spuntate. Le regole e le date delle scadenze le calcola l'app.",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "partite", description: "La sezione Partite (tennis), solo di chi scrive: le persone con cui gioca, le partite cercate o fissate con gli inviti e le risposte, e le sue abitudini (ore di ogni giorno, durata, posto).",
    input_schema: { type: "object", properties: { stato: { type: "string", enum: ["aperte", "fissate", "tutte"], description: "Quali partite (predefinito: tutte)." } }, required: [] } },
  { name: "campi_liberi", description: `Le ore in cui un campo del circolo è libero, lette adesso dal sito delle prenotazioni con l'accesso della persona (serve «Il circolo» collegato nella pagina Partite). Al più ${MAX_GIORNI_CAMPI} giorni per chiamata, da oggi in poi. Solo lettura: non prenota.`,
    input_schema: { type: "object", properties: {
      giorni: { type: "array", items: { type: "string" }, description: "I giorni AAAA-MM-GG." },
      durata: { type: "integer", enum: [60, 90, 120], description: "Minuti di gioco (predefinito 60)." },
    }, required: ["giorni"] } },
  { name: "scansioni", description: "I prodotti scansionati dalla casa (codice a barre): nome, marca, indice da 0 a 100 e fascia. Con `codice` la scheda intera di un prodotto: nutrienti, additivi, cosa pesa sull'indice.",
    input_schema: { type: "object", properties: {
      testo: { type: "string", description: "Parole nel nome o nella marca (facoltativo)." },
      codice: { type: "string", description: "Il codice di un prodotto (es. b2) per la scheda intera (facoltativo)." },
    }, required: [] } },
  { name: "banca", description: "Il collegamento con la banca di chi scrive: banca, conti (mascherati), ultima lettura, uscite non ancora contabilizzate e quelle scartate col motivo. Le uscite da confermare sono tra le proposte (strumento proposte).",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "proposte", description: "Le azioni in attesa di conferma nell'app (pagina Proposte): quelle nate dalle note del diario, dalla banca, da Drive, da Chiedi e da questa chat.",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "revisioni", description: "Le revisioni della settimana scritte la domenica dall'app (le ultime), e le ultime domande fatte a Chiedi con le risposte.",
    input_schema: { type: "object", properties: { quali: { type: "string", enum: ["settimana", "domande"], description: "Predefinito: settimana." } }, required: [] } },
  { name: "bozze", description: "Le bozze di messaggi e gli appunti salvati dalle azioni confermate (nessuna pagina dell'app li mostra).",
    input_schema: { type: "object", properties: {}, required: [] } },
  { name: "profilo", description: "Chi scrive e la sua casa: i nomi dei due, il calendario della casa e gli altri calendari scelti, cosa è collegato (Google, banca, circolo, notifiche), le sezioni della barra in basso, i modelli dell'AI scelti e quanto è costata l'AI questo mese.",
    input_schema: { type: "object", properties: {}, required: [] } },
];

/** Etichetta del passo, mostrata in Chiedi mentre cerca. */
export const PASSI_IN_PIU = {
  ricorrenti: "Guardo le spese ricorrenti", congedi: "Guardo il piano dei congedi", partite: "Guardo le partite",
  campi_liberi: "Leggo i campi liberi dal sito del circolo", scansioni: "Guardo i prodotti scansionati", banca: "Guardo la banca",
  proposte: "Guardo le proposte in attesa", revisioni: "Rileggo le revisioni", bozze: "Guardo le bozze", profilo: "Guardo il profilo",
};

const OGNI = { week: "ogni settimana", month: "ogni mese", year: "ogni anno" };
const TIPI_PROPOSTA = {
  task: "task nuovo", shopping_item: "lista della spesa", expense: "spesa", manual_entry: "voce del manuale", event: "evento nuovo", event_update: "evento da modificare",
  draft: "bozza", project_summary: "sintesi di un progetto", task_done: "task da segnare fatto", task_due: "scadenza da spostare", journal_entry: "nota", recipe: "ricetta",
  leave_plan: "piano dei congedi", note: "appunto", azione: "azione",
};
const ORIGINI = { agent: "da una nota", bank: "dalla banca", share: "da una condivisione", chiedi: "da Chiedi", drive: "da Drive", mcp: "da questa chat" };

/**
 * Le letture in più di una persona. `c` è il contesto di strumentiDi (src/chiedi.js): { db, uid, hid, casa, utente,
 * visibili, codice, fonteDi, chi, giorno, ms, euro, parole, punteggio, nomeProgetto, wansport? }.
 */
export function lettureDi(c) {
  const { db, uid, hid, casa, utente, visibili, codice, fonteDi, chi, giorno, ms, euro, parole, punteggio, nomeProgetto } = c;
  const miei = async (coll, quanti = 300) => (await db.collection(coll).where("ownerUid", "==", uid).orderBy("createdAt", "desc").limit(quanti).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const oggi = () => giorno(new Date());

  return {
    async ricorrenti() {
      const tutte = await visibili("recurring_expenses", "createdAt", 200);
      return { ricorrenti: tutte.map((r) => ({
        codice: codice("k", { tipo: "ricorrente", id: r.id, titolo: s(r.description) || "Ricorrente", sotto: `${euro(r.amount)} ${OGNI[r.every] || "ogni mese"}` }),
        descrizione: s(r.description), importo: euro(r.amount), pagata_da: chi(r.paidBy), divisa: r.split === "full" ? "tutta a carico dell'altro" : "a metà",
        ogni: OGNI[r.every] || "ogni mese", prossima: giorno(r.nextDate), attiva: r.active !== false,
      })) };
    },

    async congedi() {
      const piano = (await visibili("leave_plans", "createdAt", 5))[0];
      if (!piano) return { piano: null, nota: "Nessun piano dei congedi: si crea dalla pagina Congedi dell'app." };
      return { piano: { nascita: s(piano.nascita), dipendente: chi(piano.dipendente), integrazione_punti: Number(piano.integrazione) || 0,
        reddito_autonoma: piano.reddito ? euro(piano.reddito) : "non scritto", scadenze_spuntate: Array.isArray(piano.fatte) ? piano.fatte : [] },
        nota: "Le regole, le date delle scadenze e gli importi li calcola l'app nella pagina Congedi." };
    },

    async partite({ stato = "tutte" } = {}) {
      const [giocatori, partite] = await Promise.all([miei("tennis_players"), miei("tennis_matches", 60)]);
      const t = utente.tennis || {};
      const GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
      const scelte = partite.filter((p) => stato === "tutte" || (stato === "fissate" ? p.stato === "fissata" : p.stato !== "fissata"));
      return {
        giocatori: giocatori.map((g) => ({ codice: codice("g", { tipo: "giocatore", id: g.id, titolo: s(g.nome), sotto: s(g.livello) }),
          nome: s(g.nome), soprannome: s(g.soprannome), livello: s(g.livello), telefono: s(g.telefono), scrivo_su: g.canale === "telegram" ? "Telegram" : "WhatsApp", note: s(g.note).slice(0, 300) })),
        partite: scelte.slice(0, 30).map((p) => ({
          codice: codice("m", { tipo: "partita", id: p.id, titolo: p.stato === "fissata" ? `Partita con ${s(p.conNome)}` : "Partita cercata", sotto: p.stato === "fissata" ? `${s(p.giorno)} ${s(p.ora)}` : giorno(p.createdAt) }),
          stato: p.stato === "fissata" ? "fissata" : "aperta", cercata_il: giorno(p.createdAt), durata_minuti: p.durata || 60, luogo: s(p.luogo),
          ...(p.stato === "fissata" ? { giorno: s(p.giorno), ora: s(p.ora), con: s(p.conNome), campo_prenotato: !!p.campo, in_calendario: !!p.evento?.id }
            : { orari_proposti: (p.orari || []).map((o) => `${s(o.giorno)} ${s(o.ora)}`) }),
          // Dal 16/12: per chi è «mandato», ciò che ha risposto su Telegram (letto dal server, ancora da confermare nell'app).
          inviti: (p.inviti || []).map((i) => {
            const l = i.stato === "mandato" ? p.lette?.[i.pid] : null;
            const detto = l?.testo ? `mandato; su Telegram ha risposto «${s(l.testo).slice(0, 200)}»${l.stato === "si" ? " (sembra un sì, da confermare nell'app)" : l.stato === "no" ? " (sembra un no, da confermare nell'app)" : ""}` : "mandato, senza risposta";
            return `${s(i.nome)}: ${{ da_mandare: "da mandare", mandato: detto, si: "disponibile", no: "no", avvisato: "avvisato che è già trovato" }[i.stato] || s(i.stato)}`;
          }),
        })),
        abitudini: { ore: Object.fromEntries(Object.entries(t.giorni || {}).filter(([, ore]) => Array.isArray(ore) && ore.length).map(([g, ore]) => [GIORNI[g] || g, ore])),
          durata_minuti: t.durata || 60, luogo: s(t.luogo), circolo_collegato: !!t.circolo?.utente, telegram_collegato: !!t.telegram && !t.telegram.scaduta },
      };
    },

    // Come la function `campi` (index.js), senza la sessione tenuta: una chiamata entra, legge ed esce.
    async campi_liberi({ giorni = [], durata = 60 } = {}) {
      const lista = [...new Set((Array.isArray(giorni) ? giorni : []).filter((g) => /^\d{4}-\d{2}-\d{2}$/.test(g) && g >= oggi()))].slice(0, MAX_GIORNI_CAMPI);
      if (!lista.length) return { errore: `Servono da uno a ${MAX_GIORNI_CAMPI} giorni AAAA-MM-GG, da oggi in poi.` };
      const conto = await db.collection("tennis_account").doc(uid).get();
      if (!conto.exists) return { errore: "Il circolo non è collegato: si collega dalla pagina Partite dell'app («Il circolo»)." };
      const w = c.wansport || await import("./tennis/wansport.js");
      const esclusi = new Set(utente.tennis?.circolo?.esclusi || []);
      try {
        const sessione = await w.accedi(conto.data());
        const esito = await w.liberiNeiGiorni(sessione, lista, { durata: [60, 90, 120].includes(durata) ? durata : 60 });
        return { durata_minuti: [60, 90, 120].includes(durata) ? durata : 60, giorni: Object.fromEntries(lista.map((g) => [g, esito[g] === null || esito[g] === undefined ? "non letto"
          : esito[g].filter((k) => !esclusi.has(k.id)).map((k) => ({ campo: s(k.nome), inizi_liberi: k.liberi || [] })).filter((k) => k.inizi_liberi.length)])),
          nota: "Un giorno senza campi è pieno. Prenotare si fa dal sito del circolo, non da qui." };
      } catch (e) {
        return { errore: e?.codice === "credenziali" ? "L'accesso al sito del circolo non vale più: va ricollegato dalla pagina Partite." : "Il sito del circolo non ha risposto: riprova tra poco." };
      }
    },

    async scansioni({ testo = "", codice: cod = "" } = {}) {
      if (s(cod)) {
        const f = fonteDi(cod);
        if (!f || f.tipo !== "prodotto") return { errore: "Codice sconosciuto: cerca prima il prodotto con lo strumento scansioni." };
        // La scheda è comune a tutte le case (prodotti/{ean}); si legge solo per un prodotto che la casa ha scansionato.
        const sua = (await visibili("scansioni", "createdAt", 600)).find((x) => x.ean === f.id);
        const p = sua ? (await db.collection("prodotti").doc(f.id).get()).data() : null;
        if (!p) return { errore: "Prodotto non trovato tra quelli scansionati." };
        return { nome: s(p.nome), marca: s(p.marca), quantita: s(p.quantita), categoria: s(p.categoria), indice: p.indice ?? null, fascia: s(p.fascia),
          nova: p.nova ?? null, bio: !!p.bio, nutrienti_per_100g: p.nutrienti || {}, additivi: (p.additivi || []).map((a) => `${s(a.codice)} ${s(a.nome)}${a.rischio ? ` (rischio ${a.rischio})` : ""}`),
          componenti_dell_indice: p.componenti || {}, mancano: p.mancano || [], ...(p.parziale ? { nota: "Scheda incompleta su Open Food Facts: indice parziale." } : {}) };
      }
      const ps = parole(testo);
      const tutte = (await visibili("scansioni", "createdAt", 600)).filter((x) => !ps.length || punteggio(`${x.nome} ${x.marca} ${x.categoria}`, ps) > 0)
        .sort((x, y) => ms(y.scansionataAt) - ms(x.scansionataAt));
      return { numero: tutte.length, prodotti: tutte.slice(0, 40).map((x) => ({
        codice: codice("b", { tipo: "prodotto", id: s(x.ean), titolo: s(x.nome) || s(x.ean), sotto: s(x.marca) }),
        nome: s(x.nome) || "(non trovato)", marca: s(x.marca), indice: x.indice ?? null, fascia: s(x.fascia), scansionato: giorno(x.scansionataAt), volte: x.volte || 1 })) };
    },

    async banca() {
      const b = (await db.collection("bank_connections").doc(uid).get()).data();
      if (!b || b.ownerUid !== uid || !b.active) return { collegata: false, nota: "La banca non è collegata: si collega dalla pagina Banca dell'app." };
      const inAttesa = b.lettura?.inAttesa || [];
      return { collegata: true, banca: s(b.aspsp?.name), conti: (b.accounts || []).map((a) => [s(a.product) || s(a.details) || s(a.type) || "conto", s(a.ibanMask) || s(a.idMask)].filter(Boolean).join(" ")),
        ultima_lettura: giorno(b.lastSyncAt), consenso_fino_al: giorno(b.consentExpiresAt), ...(b.needsRenewal ? { avviso: "Il consenso è scaduto: va rinnovato dalla pagina Banca." } : {}),
        ...(s(b.lastError) ? { ultimo_errore: s(b.lastError).slice(0, 200) } : {}),
        non_ancora_contabilizzate: inAttesa.slice(0, 15).map((x) => `${s(x.giorno)} ${s(x.descrizione)} ${euro(x.importo)}`),
        scartate: (b.scartati || []).slice(0, 12).map((x) => `${s(x.giorno)} ${s(x.descrizione)} ${euro(x.importo)} (${s(x.motivo)})`) };
    },

    async proposte() {
      // Gli indici di `proposals` hanno lo stato prima della data: le query sono le stesse dell'app.
      const q = (base) => base.where("status", "==", "pending").orderBy("createdAt", "desc").limit(200).get();
      const [mie, casaQ] = await Promise.all([q(db.collection("proposals").where("ownerUid", "==", uid)),
        hid ? q(db.collection("proposals").where("householdId", "==", hid).where("visibility", "==", "shared")) : { docs: [] }]);
      const viste = new Map();
      for (const d of [...mie.docs, ...casaQ.docs]) if (!viste.has(d.id)) viste.set(d.id, { id: d.id, ...d.data() });
      const tutte = [...viste.values()].sort((x, y) => ms(y.createdAt) - ms(x.createdAt));
      const out = [];
      for (const p of tutte.slice(0, 50)) {
        const x = p.payload || {};
        out.push({ codice: codice("a", { tipo: "proposta", id: p.id, titolo: s(p.summary) || TIPI_PROPOSTA[p.kind] || "Proposta", sotto: ORIGINI[p.source] || "" }),
          tipo: TIPI_PROPOSTA[p.kind] || s(p.kind), origine: ORIGINI[p.source] || s(p.source), del: giorno(p.createdAt),
          cosa: s(p.summary) || s(x.text) || s(x.description) || s(x.name) || s(x.nome) || "", ...(x.amount ? { importo: euro(x.amount) } : {}),
          ...(p.projectId ? { progetto: await nomeProgetto(p.projectId) } : {}) });
      }
      return { numero: tutte.length, proposte: out, nota: "Si confermano o si scartano nell'app (pagina Proposte)." };
    },

    async revisioni({ quali = "settimana" } = {}) {
      const tutte = (await miei("domande", 60)).filter((d) => (quali === "domande" ? d.tipo !== "settimana" : d.tipo === "settimana") && d.stato === "fatta");
      return { [quali === "domande" ? "domande" : "revisioni"]: tutte.slice(0, quali === "domande" ? 10 : 4).map((d) => ({ del: giorno(d.createdAt),
        turni: (d.turni || []).filter((t) => s(t.risposta)).slice(-3).map((t) => ({ ...(quali === "domande" ? { domanda: s(t.domanda).slice(0, 300) } : {}), risposta: s(t.risposta).slice(0, 4000) })) })) };
    },

    async bozze() {
      const tutte = await miei("notes", 60);
      return { bozze: tutte.slice(0, 30).map((n) => ({ del: giorno(n.createdAt), tipo: n.type === "draft" ? "bozza" : "appunto",
        ...(n.type === "draft" ? { canale: s(n.channel), a: s(n.to), oggetto: s(n.subject) } : {}), testo: s(n.text).slice(0, 2000) })) };
    },

    async profilo() {
      const mese = oggi().slice(0, 7);
      const [consumi, banca, circolo] = await Promise.all([
        db.collection("consumi").doc(`${uid}_${mese.replace("-", "")}`).get(), db.collection("bank_connections").doc(uid).get(), db.collection("tennis_account").doc(uid).get(),
      ]);
      const k = consumi.exists ? consumi.data() : null;
      const g = utente.google || {};
      const dollari = (n) => `${(Number(n) || 0).toFixed(2)} $`;
      return {
        tu: s(casa.memberNames?.[uid]) || s(utente.displayName), casa: hid ? { nome: s(casa.name), con: (casa.members || []).filter((m) => m !== uid).map((m) => s(casa.memberNames?.[m]) || "l'altra persona") } : null,
        calendari: { della_casa: s(casa.calendario?.nome) || "non scelto", altri: (utente.calendari || []).map((x) => `${s(x.nome)}${x.modificabile ? " (ci si scrive)" : " (sola lettura)"}`) },
        collegamenti: { google: g.collegato ? { account: s(g.email), ...(g.scaduto ? { avviso: "permesso scaduto: va ricollegato" } : {}), permessi: Object.entries(g.permessi || {}).filter(([, v]) => v).map(([n]) => n) } : "non collegato",
          banca: !!(banca.exists && banca.data().active), circolo: circolo.exists, notifiche_su_telefoni: Object.keys(utente.dispositivi || {}).length },
        barra_in_basso: Array.isArray(utente.barra) && utente.barra.length ? utente.barra : ["diario", "lista", "spese", "task"],
        modelli_ai: { note: utente.modelli?.note || "sonnet", progetti: utente.modelli?.progetti || "opus", domande: utente.modelli?.domande || "sonnet" },
        costo_ai_del_mese: k ? { mese, claude: dollari(k.claude?.usd), gemini: dollari(k.gemini?.usd), per_voce: Object.fromEntries(Object.entries(k.voci || {}).map(([n, v]) => [n, dollari(v.usd)])) } : { mese, nota: "nessun consumo registrato" },
      };
    },
  };
}
