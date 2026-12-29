// Congedi (1/12, richiesta di Mattia): il piano dei congedi per una nascita, per tutti e due. Nasce da una pagina fatta
// in chat con Claude; qui prende la grammatica dell'app. Regole e conti in core/congedo.js (niente di personale nel
// codice: il repository è pubblico); i dati della casa in `leave_plans`, un documento per casa:
//
// leave_plans { nascita «AAAA-MM-GG» (prevista, poi quella vera), dipendente (uid del genitore dipendente),
//               integrazione (punti % che l'azienda aggiunge all'indennità INPS), reddito (annuo dell'autonoma, o null),
//               parentaleMesi (mesi che il dipendente pensa di prendere, o null = 3), parentaleDal («AAAA-MM-GG», o null = a
//               maternità finita), isee («sopra» | «sotto» i 40.000 euro, o null),
//               fatte [id delle scadenze spuntate] }
//
// Il modulo è di tutti e due: chi guarda è «Tu», l'altra persona ha il suo nome (dalla casa), e i testi dei fogli le parlano
// in seconda persona (core/congedo.js, `persona`). In alto tre pillole, come nella pagina Progetto: Insieme, Tu e l'altra
// persona, in quest'ordine per chiunque guardi (la vista ricordata è il ruolo, `dip` o `aut`). Ogni vista ha
// (sera del 1/12, richiesta di Mattia: «l'artifact è molto più figo», «ci volevo i link alle pagine dei servizi»), dall'alto:
// «Adesso» (le scadenze in ritardo o entro 45 giorni), «Il primo anno» (i periodi su una linea, dai tre mesi prima della
// nascita ai dodici dopo, con la nascita e oggi), «Quanto entra» (le righe di «Cosa spetta» con la percentuale pagata a
// destra; in Insieme quelle di tutti e due, sotto il nome di ciascuno), «Più avanti», «Fatte» e, in Insieme, «Per tutti
// e due» (incastro dei mesi, cosa non spetta, verifiche, fonti; i sostegni dal 29/12 stanno in «Quanto entra» con l'importo) e i dati del piano. Le scadenze hanno il giorno a sinistra e la
// spunta a destra come i task (le spunte sono della casa: le vedete in due) e, dove c'è, il link alla pagina del servizio;
// i fogli di «Cosa spetta» finiscono con le pagine dove si fa la domanda.
// Senza piano: il + in basso a destra apre il foglio dei dati (data, chi è dipendente, integrazione, reddito). Con il
// piano il + non c'è: non c'è niente da aggiungere, i dati si correggono dalla riga «Dati del piano».
import { el, icon, toast, fascia, vuoto, fab, attesa, colonnaGiorno, testoRicco, nomeProprio } from "../../core/ui.js";
import { create, update, remove, watchVisible, VIS } from "../../core/db.js";
import { session } from "../../core/auth.js";
import { getHousehold } from "../../core/household.js";
import { openSheet } from "../../components/sheet.js";
import { giorno, dataLunga, scadenze, strumenti, integrazione, FONTI, persona, anno, fasciaIsee, durataMesi, mesiParentale } from "../../core/congedo.js";

export const id = "congedo";
export const title = "Congedi";
export const nav = false; // dal menu a sinistra; chi vuole la mette nella barra in basso
const navIcon = "persone";
export { navIcon as icon };

const COLL = "leave_plans";
const CHIAVE_VISTA = "macroapp.congedo.vista"; // "insieme" | "dip" | "aut"
const leggi = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const scrivi = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

/** Numero scritto all'italiana («24.000», «20,5») o niente. */
function numero(s) {
  const t = String(s || "").trim().replace(/\./g, "").replace(",", ".");
  const n = Number(t);
  return t && Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Le due persone del piano viste da chi guarda: uid del dipendente (`dip`) e dell'altra (`aut`), `chi` per i testi
 * (core/congedo.js), i nomi delle pillole e il loro ordine (prima chi guarda).
 */
function persone(piano, casa, dipendente = piano?.dipendente) {
  const io = session.user.uid;
  const membri = casa?.members?.length ? casa.members : [io];
  const dip = membri.includes(dipendente) ? dipendente : io;
  const aut = membri.find((m) => m !== dip) || null;
  const nomeDi = (uid) => (uid && nomeProprio(casa?.memberNames?.[uid])) || "l'altra persona";
  const chi = { dip: { tu: dip === io, nome: nomeDi(dip) }, aut: { tu: aut === io, nome: nomeDi(aut) } };
  const pillola = (ruolo) => (chi[ruolo].tu ? "Tu" : persona(chi[ruolo]).Sogg);
  return { dip, aut, io, membri, chi, nomeDi,
    nomi: { insieme: "Insieme", dip: pillola("dip"), aut: pillola("aut") },
    ordine: aut === io ? ["insieme", "aut", "dip"] : ["insieme", "dip", "aut"] };
}

/** Una pagina di un servizio come riga che apre il sito (fuori dall'app). */
const rigaPagina = (f) => el("a.riga", { href: f.url, target: "_blank", rel: "noopener" },
  el("div.testo", {}, el("b", {}, f.nome)), icon("freccia", "riga__freccia"));

/** Foglio di sola lettura di una riga di «Cosa spetta», con le pagine dove si fa la domanda in fondo. */
function apriStrumento(s) {
  openSheet({ title: s.titolo, body: [
    el("div.sintesi-testo", { style: "margin-top:14px" }, ...testoRicco(s.testo)),
    s.pagine?.length ? fascia("Dove si chiede") : null,
    ...(s.pagine || []).map(rigaPagina),
  ].filter(Boolean) });
}

function apriFonti() {
  openSheet({
    title: "Fonti",
    body: [
      el("p.meta", { style: "margin-top:14px" }, "Schede INPS lette il 1° dicembre 2026; manovra e sostegni ricontrollati il 29 dicembre sulla stampa, non sul testo in Gazzetta. Anche CCNL e misura regionale vengono da fonti secondarie."),
      ...FONTI.map(rigaPagina),
    ],
  });
}

/**
 * Il primo anno su una linea: mesi in alto (il nome ogni due, con l'anno a gennaio), una riga per periodo col nome sopra
 * la barra, la nascita a tratti e oggi. Le barre di chi guarda hanno il colore d'accento, quelle dell'altra persona
 * l'inchiostro, le ipotesi sono a tratti. `ruolo` filtra i periodi di una persona («insieme» = tutti).
 */
export function lineaAnno(piano, chi, ruolo = "insieme") {
  const a = anno(piano);
  if (!a) return null;
  const tot = a.fine - a.inizio;
  const x = (d) => `${Math.max(0, Math.min(100, ((d - a.inizio) / tot) * 100)).toFixed(2)}%`;
  const righe = a.righe.filter((r) => ruolo === "insieme" || r.chi === ruolo);
  const chiDi = (r) => (r.chi === "insieme" ? "insieme" : chi[r.chi]?.tu ? "tu" : "altra");
  const oggi = new Date();
  const MESI3 = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
  return el("div.anno", { role: "img", "aria-label": `Il primo anno: ${righe.map((r) => r.nome).join(", ")}` },
    // Un mese sì e uno no; l'anno sul primo nome e sul primo di ogni anno nuovo.
    el("div.anno__mesi", {}, ...a.mesi.map((m, i, tutti) => {
      const nome = i % 2 === 0;
      const anno = nome && (i === 0 || tutti[i - 2]?.getFullYear() !== m.getFullYear());
      return el("span", { style: `left:${x(m)}`, class: nome ? "anno__nome-mese" : "" },
        nome ? `${MESI3[m.getMonth()]}${anno ? ` ${String(m.getFullYear()).slice(2)}` : ""}` : "");
    })),
    el("div.anno__righe", {},
      ...righe.map((r) => el("div.anno__riga", { "data-id": r.id, class: `anno__riga--${chiDi(r)}${r.ipotesi ? " anno__riga--ipotesi" : ""}` },
        el("span.anno__nome", { style: `margin-left:min(${x(r.da)}, calc(100% - 13em))` }, r.nome),
        ...(r.tratti || [[r.da, r.a]]).map(([da, a]) => el("span.anno__barra", { style: `left:${x(da)};width:calc(${x(a)} - ${x(da)})` })))),
      el("span.anno__segno.anno__segno--nascita", { style: `left:${x(a.nascita)}` }, el("small", {}, "nascita")),
      // «oggi» a sinistra della sua riga (di solito viene prima della nascita), a destra se è troppo vicino al bordo.
      oggi >= a.inizio && oggi < a.fine ? el("span.anno__segno.anno__segno--oggi", { style: `left:${x(oggi)}`,
        class: (oggi - a.inizio) / tot < 0.12 ? "" : "anno__segno--sinistra" }, el("small", {}, "oggi")) : null,
    ));
}

/** Foglio dei dati del piano: nuovo (dal +) o da correggere. Invio sulla data salva: è l'unico campo obbligatorio. */
export function apriDati(piano, casa) {
  let p = persone(piano, casa);
  let dipendente = p.dip;
  const nascita = el("input", { type: "date", value: piano?.nascita || "", autofocus: true, enterkeyhint: "done" });
  const quota = el("input", { value: piano ? String(integrazione(piano)).replace(".", ",") : "", inputmode: "decimal", autocomplete: "off", placeholder: "0" });
  const reddito = el("input", { value: piano?.reddito ? String(piano.reddito) : "", inputmode: "numeric", autocomplete: "off", placeholder: "Facoltativo: serve per le stime" });
  // 29/12: quanto parentale e da quando (senza: 3 mesi a maternità finita) e la fascia ISEE, che decide i sostegni.
  const mesi = el("input", { value: piano?.parentaleMesi ? String(piano.parentaleMesi).replace(".", ",") : "", inputmode: "decimal", autocomplete: "off", placeholder: "3", "data-campo": "mesi" });
  const dal = el("input", { type: "date", value: piano?.parentaleDal || "", "data-campo": "dal" });
  let isee = fasciaIsee(piano);
  const sceltaIsee = el("div.segmenti", { style: "padding-top:0", "data-campo": "isee" });
  const disegnaIsee = () => sceltaIsee.replaceChildren(...[["sotto", "Fino a 40.000 €"], ["sopra", "Oltre"], [null, "Non so"]].map(([v, nome]) => el("button.pillola", {
    type: "button", class: v === isee ? "on" : "", onclick: () => { isee = v; disegnaIsee(); } }, nome)));
  disegnaIsee();
  const chi = el("div.segmenti", { style: "padding-top:0" });
  // Le etichette dicono di chi è l'azienda e di chi il reddito, e cambiano scegliendo chi è dipendente.
  const etichettaQuota = el("label");
  const etichettaReddito = el("label");
  const etichettaMesi = el("label");
  const disegnaChi = () => {
    p = persone(piano, casa, dipendente);
    chi.replaceChildren(...p.membri.map((uid) => el("button.pillola", {
      type: "button", class: uid === dipendente ? "on" : "", onclick: () => { dipendente = uid; disegnaChi(); },
    }, uid === p.io ? "Io" : persona({ nome: p.nomeDi(uid) }).Sogg)));
    etichettaQuota.textContent = `Integrazione ${p.chi.dip.tu ? "della tua azienda" : `dell'azienda di ${p.chi.dip.nome}`}, %`;
    etichettaMesi.textContent = p.chi.dip.tu ? "Il tuo congedo parentale, mesi" : `Congedo parentale di ${p.chi.dip.nome}, mesi`;
    etichettaReddito.textContent = p.chi.aut.tu ? "Il tuo reddito annuo, €" : p.aut ? `Reddito annuo di ${p.chi.aut.nome}, €` : "Reddito annuo di chi è autonoma, €";
  };
  disegnaChi();

  const sheet = openSheet({
    title: piano ? "Dati del piano" : "Nuovo piano",
    body: [
      el("div.campo", { style: "margin-top:14px" }, el("label", {}, "Nascita, prevista o avvenuta"), nascita),
      p.membri.length > 1 ? el("div.campo", {}, el("label", {}, "Chi è dipendente"), chi) : null,
      el("div.campo", {}, etichettaQuota, quota),
      el("div.campo", {}, etichettaMesi, mesi),
      el("div.campo", {}, el("label", {}, "Dal giorno (vuoto: a maternità finita)"), dal),
      el("div.campo", {}, etichettaReddito, reddito),
      el("div.campo", {}, el("label", {}, "ISEE della famiglia"), sceltaIsee),
      el("p.meta", {}, "Il piano vale per un genitore dipendente del settore privato e l'altra autonoma in Gestione separata INPS. Questi dati li vedete solo voi due."),
      piano ? el("div.foglio__piede", {},
        el("button.btn.btn--pericolo", { type: "button", onclick: () => { sheet.close(); remove(COLL, piano.id); toast("Piano eliminato"); } }, icon("cestino"), "Elimina"),
      ) : null,
    ].filter(Boolean),
    onConfirm: () => {
      if (!giorno(nascita.value)) { nascita.focus(); return false; }
      const dati = { nascita: nascita.value, dipendente, integrazione: numero(quota.value) ?? 0, reddito: numero(reddito.value) || null,
        parentaleMesi: numero(mesi.value) ? mesiParentale({ parentaleMesi: numero(mesi.value) }) : null, parentaleDal: giorno(dal.value) ? dal.value : null, isee };
      if (piano) { update(COLL, piano.id, dati); toast("Piano aggiornato"); }
      else { create(COLL, { ...dati, fatte: [] }, session.householdId ? VIS.SHARED : VIS.PRIVATE); toast("Piano creato"); }
    },
  });
  nascita.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sheet.confirm(); } });
  return sheet;
}

export function mount(container) {
  let piano = null;
  let casa = null;
  let vista = leggi(CHIAVE_VISTA, "insieme");
  const dati = attesa(["piano", "casa"], () => render());
  const pillole = el("div.segmenti.segmenti--schede");
  const corpo = el("div");
  const piu = fab("Nuovo piano", () => apriDati(null, casa));
  piu.hidden = true;

  function scegli(v) { vista = v; scrivi(CHIAVE_VISTA, v); render(); }

  function spunta(s, fatta) {
    const fatte = new Set(piano.fatte || []);
    if (fatta) fatte.delete(s.id); else fatte.add(s.id);
    update(COLL, piano.id, { fatte: [...fatte] });
  }

  function rigaScadenza(s, p, fatte) {
    const fatta = fatte.has(s.id);
    const colonna = colonnaGiorno(s.data);
    const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
    if (s.data && !fatta && s.data < oggi) colonna.classList.add("tardi");
    const sotto = [vista === "insieme" && s.chi !== "insieme" ? p.nomi[s.chi] : null, s.sotto,
      s.data && s.data.getFullYear() !== oggi.getFullYear() ? String(s.data.getFullYear()) : null].filter(Boolean).join(" · ");
    return el("div.riga.riga--task.riga--a-capo", { class: fatta ? "fatta" : "", "data-id": s.id },
      colonna,
      el("div.testo", {}, el("b", {}, s.testo), sotto ? el("span", {}, sotto) : null,
        s.pagina && !fatta ? el("a.riga__link", { href: s.pagina.url, target: "_blank", rel: "noopener" },
          /inps\.it\//.test(s.pagina.url) ? "Apri la scheda INPS" : "Apri la pagina", icon("freccia")) : null),
      el("button.spunta", { type: "button", "aria-label": fatta ? "Riapri" : "Fatto", onclick: () => spunta(s, fatta) }, icon("spunta")));
  }

  const rigaStrumento = (s) => el("div.riga", { "data-id": s.id, onclick: () => apriStrumento(s) },
    el("div.pallino", {}, icon(s.icona)),
    el("div.testo", {}, el("b", {}, s.titolo), el("span", {}, s.sotto)),
    s.valore ? el("div.riga__valore.display", {}, s.valore) : icon("freccia", "riga__freccia"));

  function render() {
    if (!dati.pronta()) return;
    piu.hidden = !(dati.ha("piano") && !piano);
    if (!piano) {
      pillole.replaceChildren();
      corpo.replaceChildren(...(dati.ha("piano")
        ? [vuoto("Nessun piano dei congedi", "Tocca + e scrivi la data prevista: scadenze e periodi si calcolano da lì.")]
        : []));
      return;
    }
    const p = persone(piano, casa);
    if (!["insieme", "dip", "aut"].includes(vista)) vista = "insieme";
    pillole.replaceChildren(...p.ordine.map((v) => el("button.pillola", {
      type: "button", class: vista === v ? "on" : "", "data-vista": v, onclick: () => scegli(v),
    }, p.nomi[v])));

    const fatte = new Set(piano.fatte || []);
    const mie = scadenze(piano).filter((s) => vista === "insieme" || s.chi === vista);
    const aperte = mie.filter((s) => !fatte.has(s.id));
    const chiuse = mie.filter((s) => fatte.has(s.id));
    // Adesso: in ritardo o entro 45 giorni; il resto più avanti.
    const entro = new Date(); entro.setHours(0, 0, 0, 0); entro.setDate(entro.getDate() + 45);
    const adesso = aperte.filter((s) => s.data && s.data <= entro);
    const avanti = aperte.filter((s) => !adesso.includes(s));
    const tutte = strumenti(piano, p.chi);
    const cose = (ruolo) => tutte.filter((s) => s.chi === ruolo);
    const n = giorno(piano.nascita);
    const quota = integrazione(piano);
    // Quanto entra: in Insieme le cose di tutti e due, prima chi guarda, ognuna sotto il nome.
    const ruoli = vista === "insieme" ? p.ordine.filter((r) => r !== "insieme") : [vista];
    const quanto = ruoli.flatMap((r) => [vista === "insieme" ? el("div.quanto__chi", {}, p.nomi[r]) : null, ...cose(r).map(rigaStrumento)]);
    if (vista === "insieme") quanto.push(el("div.quanto__chi", {}, "Tutti e due"), ...cose("insieme").filter((s) => s.sostegno).map(rigaStrumento));

    corpo.replaceChildren(...[
      adesso.length ? fascia("Adesso") : null,
      ...adesso.map((s) => rigaScadenza(s, p, fatte)),
      fascia("Il primo anno"),
      lineaAnno(piano, p.chi, vista),
      fascia("Quanto entra"),
      ...quanto,
      avanti.length ? fascia(adesso.length ? "Più avanti" : "Scadenze") : null,
      ...avanti.map((s) => rigaScadenza(s, p, fatte)),
      !aperte.length ? el("p.meta", { style: "padding:12px 0" }, "Scadenze: tutto fatto.") : null,
      chiuse.length ? fascia("Fatte") : null,
      ...chiuse.map((s) => rigaScadenza(s, p, fatte)),
      vista === "insieme" ? fascia("Per tutti e due") : null,
      ...(vista === "insieme" ? cose("insieme").filter((s) => !s.sostegno).map(rigaStrumento) : []),
      vista === "insieme" ? el("div.riga", { "data-id": "fonti", onclick: apriFonti },
        el("div.pallino", {}, icon("info")), el("div.testo", {}, el("b", {}, "Fonti"), el("span", {}, "schede INPS e pagine lette")),
        icon("freccia", "riga__freccia")) : null,
      vista === "insieme" ? fascia("Piano") : null,
      vista === "insieme" ? el("div.riga", { "data-id": "dati", onclick: () => apriDati(piano, casa) },
        el("div.pallino", {}, icon("impostazioni")),
        el("div.testo", {}, el("b", {}, "Dati del piano"),
          el("span", {}, [n ? `nascita ${dataLunga(n)}` : null, quota ? `integrazione ${String(quota).replace(".", ",")}%` : null,
            piano.parentaleMesi ? `parentale ${durataMesi(mesiParentale(piano))}` : null, fasciaIsee(piano) ? `ISEE ${piano.isee} 40.000 €` : null].filter(Boolean).join(" · "))),
        icon("freccia", "riga__freccia")) : null,
    ].filter(Boolean));
  }

  container.append(pillole, corpo, piu);
  getHousehold().then((h) => { casa = h; }).catch(() => {}).finally(() => { dati.arriva("casa"); render(); });
  const stop = watchVisible(COLL, {}, (docs) => { piano = docs[0] || null; dati.arriva("piano"); render(); });
  return () => { stop(); dati.ferma(); piu.remove(); };
}
