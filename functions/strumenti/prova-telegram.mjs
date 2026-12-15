// Prova senza rete di Telegram (functions/src/telegram): un Telegram finto che risponde alle richieste che il codice
// fa davvero — codice di accesso, SignIn, password dei due passaggi, ResolveUsername / ResolvePhone, GetHistory,
// LogOut — con i costruttori veri della libreria (`teleproto`), così una richiesta scritta male si vede qui.
// Controlla l'accesso nei tre passi, che si leggano solo le chat dei giocatori con un invito in attesa su Telegram e
// solo i loro messaggi dopo l'invito, che la risposta resti una proposta (`lette`), la sessione scaduta, e che il
// codice non contenga richieste che scrivono.   node functions/strumenti/prova-telegram.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Api } from "teleproto";
import { dbFinto } from "./finti.mjs";
import { TelegramError, tradotto, numero, nomeUtente, trova, messaggiDa } from "../src/telegram/telegram.js";
import { daLeggere, interpreta, giroRisposte, gestisci } from "../src/telegram/risposte.js";

let fatte = 0;
const caso = async (nome, fn) => { await fn(); fatte++; console.log("ok", nome); };
const lancia = async (p, codice) => { try { await p; } catch (e) { assert.ok(e instanceof TelegramError, `errore di Telegram, non ${e}`); assert.equal(e.codice, codice); return e; } assert.fail(`doveva fallire con ${codice}`); };

const ORA = new Date("2026-12-15T12:00:00+01:00");
const INVITO = ORA.getTime() - 3600e3; // mandato un'ora fa
const errore = (m) => Object.assign(new Error(m), { errorMessage: m });

/**
 * Telegram finto. `mondo`: { codice, password, utenti: { nomeUtente | numero: { id, hash, bot? } }, chat: { id: [messaggi] },
 * revocata }. Tiene l'elenco delle richieste (`viste`) e le sessioni aperte.
 */
function telegramFinto(mondo) {
  const viste = [];
  const sessioni = new Map(); // stringa → { dentro, attesaPassword }
  let n = 0;
  const apri = async ({ apiId, apiHash, sessione }) => {
    if (apiId !== 12345 || apiHash !== "0123456789abcdef0123456789abcdef") throw errore("API_ID_INVALID");
    let chiave = sessione || `sessione-${++n}`;
    if (!sessioni.has(chiave)) sessioni.set(chiave, { dentro: false });
    const s = sessioni.get(chiave);
    mondo.aperture = (mondo.aperture || 0) + 1;
    return {
      Api,
      codice: async (telefono) => { viste.push({ cosa: "codice", telefono }); if (telefono !== "+393331112222") throw errore("PHONE_NUMBER_INVALID"); return { hash: "hash-1" }; },
      provaPassword: async (stato, password) => Object.assign(new Api.InputCheckPasswordSRP({ srpId: "1", A: Buffer.alloc(256), M1: Buffer.alloc(32) }), { prova: password }),
      sessione: () => chiave,
      chiudi: async () => { mondo.chiusure = (mondo.chiusure || 0) + 1; },
      invoca: async (r) => {
        viste.push({ cosa: r.className, r });
        r.getBytes(); // la richiesta si lascia scrivere in binario: i campi sono dei tipi giusti
        if (r.className === "auth.SignIn") {
          if (r.phoneCodeHash !== "hash-1" || r.phoneCode !== mondo.codice) throw errore("PHONE_CODE_INVALID");
          if (mondo.password) { s.attesaPassword = true; throw errore("SESSION_PASSWORD_NEEDED"); }
          s.dentro = true;
          return { className: "auth.Authorization", user: { firstName: "Mattia", lastName: "F" } };
        }
        if (r.className === "account.GetPassword") return { className: "account.Password" };
        if (r.className === "auth.CheckPassword") {
          if (!s.attesaPassword || r.password.prova !== mondo.password) throw errore("PASSWORD_HASH_INVALID");
          s.dentro = true;
          return { className: "auth.Authorization", user: { firstName: "Mattia" } };
        }
        if (!s.dentro || mondo.revocata) throw errore("AUTH_KEY_UNREGISTERED");
        if (r.className === "auth.LogOut") { s.dentro = false; return { className: "auth.LoggedOut" }; }
        if (r.className === "contacts.ResolveUsername" || r.className === "contacts.ResolvePhone") {
          const u = mondo.utenti[r.className === "contacts.ResolveUsername" ? r.username : r.phone];
          if (!u) throw errore(r.className === "contacts.ResolveUsername" ? "USERNAME_NOT_OCCUPIED" : "PHONE_NOT_OCCUPIED");
          return { peer: { userId: u.id }, users: [{ className: "User", id: u.id, accessHash: u.hash, bot: !!u.bot }] };
        }
        if (r.className === "messages.GetHistory") {
          assert.equal(r.peer.className, "InputPeerUser");
          const u = Object.values(mondo.utenti).find((x) => String(x.id) === String(r.peer.userId));
          assert.equal(String(r.peer.accessHash), String(u.hash), "la chat si apre con la chiave di quella persona");
          return { className: "messages.Messages", messages: [...(mondo.chat[u.id] || [])].reverse().slice(0, r.limit) };
        }
        throw errore(`RICHIESTA_NON_ATTESA_${r.className}`);
      },
    };
  };
  return { apri, viste, sessioni };
}
const msg = (id, testo, quando, altro = {}) => ({ className: "Message", id, message: testo, date: Math.floor(quando / 1000), out: false, ...altro });

const KEYS = { apiId: 12345, apiHash: "0123456789ABCDEF0123456789abcdef" };

function mondoBase() {
  return {
    codice: "24680", password: "",
    utenti: { lucatennis: { id: "1000000001", hash: "-777000111222333" }, 393334445555: { id: "1000000002", hash: "888000111222333" } },
    chat: {
      1000000001: [msg(10, "Ci vediamo domenica?", INVITO - 86400e3), msg(11, "Ciao Luca! Ti va di giocare…", INVITO + 1000, { out: true }), msg(12, "Ciao!", INVITO + 600e3), msg(13, "giovedì alle 19 ci sono", INVITO + 660e3)],
      1000000002: [msg(20, "", INVITO + 900e3, { media: { className: "MessageMediaDocument", voice: true } })],
    },
  };
}
function datiBase() {
  return {
    users: { mattia: { tennis: { luogo: "circolo" }, dispositivi: {} }, giulia: {} },
    telegram_account: {},
    tennis_players: {
      luca: { ownerUid: "mattia", nome: "Luca Rossi", soprannome: "Lu", telefono: "", canale: "telegram", telegram: "@lucatennis" },
      marco: { ownerUid: "mattia", nome: "Marco Bianchi", telefono: "333 444 5555", canale: "telegram", telegram: "" },
      anna: { ownerUid: "mattia", nome: "Anna Verdi", telefono: "3336667777" }, // WhatsApp: non si legge
      piero: { ownerUid: "mattia", nome: "Piero Neri", telefono: "3338889999", canale: "telegram" }, // Telegram non lo trova
      altro: { ownerUid: "giulia", nome: "Di Giulia", telefono: "3330000000", canale: "telegram" },
    },
    tennis_matches: {
      aperta: { ownerUid: "mattia", stato: "aperta", testo: "Ciao {nome}! Ti va di giocare giovedì 17 alle 19 o sabato 19 alle 10?", orari: [{ giorno: "2026-12-17", ora: "19:00" }, { giorno: "2026-12-19", ora: "10:00" }],
        inviti: [{ pid: "luca", nome: "Luca Rossi", stato: "mandato", quando: INVITO }, { pid: "marco", nome: "Marco Bianchi", stato: "mandato", quando: INVITO },
          { pid: "anna", nome: "Anna Verdi", stato: "mandato", quando: INVITO }, { pid: "piero", nome: "Piero Neri", stato: "mandato", quando: INVITO }] },
      daMandare: { ownerUid: "mattia", stato: "aperta", orari: [{ giorno: "2026-12-20", ora: "10:00" }], inviti: [{ pid: "luca", nome: "Luca Rossi", stato: "da_mandare", quando: null }] },
      fissata: { ownerUid: "mattia", stato: "fissata", giorno: "2026-12-16", ora: "19:00", orari: [{ giorno: "2026-12-16", ora: "19:00" }], inviti: [{ pid: "luca", nome: "Luca Rossi", stato: "mandato", quando: INVITO }] },
      passata: { ownerUid: "mattia", stato: "aperta", orari: [{ giorno: "2026-12-10", ora: "19:00" }], inviti: [{ pid: "luca", nome: "Luca Rossi", stato: "mandato", quando: INVITO }] },
    },
  };
}
/** Claude finto: dice no se nella risposta c'è «non posso», sì al primo orario se c'è «ci sono». Tiene ciò che ha ricevuto. */
function claudeFinto() {
  const visti = [];
  const reason = async (o) => {
    visti.push(o);
    o.onUso?.({ input_tokens: 200, output_tokens: 20 }, "claude-haiku-5-5");
    const risposta = /<risposta>\n([\s\S]*)\n<\/risposta>/.exec(o.user)[1];
    return /non posso/.test(risposta) ? { risposta: "no", orario: 0 } : /ci sono/.test(risposta) ? { risposta: "si", orario: 1 } : { risposta: "altro", orario: 0 };
  };
  return { reason, visti };
}
const notifiche = () => { const mandate = []; return { mandate, invia: async (db, uids, categoria, m) => { mandate.push({ uids, categoria, ...m }); return 1; } }; };

await caso("numeri e nomi utente", () => {
  assert.equal(numero("333 444 5555"), "393334445555");
  assert.equal(numero("+39 333-4445555"), "393334445555");
  assert.equal(numero("0039 3334445555"), "393334445555");
  assert.equal(nomeUtente("@lucatennis"), "lucatennis");
  assert.equal(nomeUtente("https://t.me/lucatennis"), "lucatennis");
  assert.equal(nomeUtente("luca rossi"), "");
  assert.equal(nomeUtente("+39333"), "");
});

await caso("gli errori di Telegram, tradotti", () => {
  assert.equal(tradotto(errore("PHONE_CODE_EXPIRED")).codice, "codice");
  assert.equal(tradotto(errore("SESSION_PASSWORD_NEEDED")).codice, "password");
  assert.equal(tradotto(errore("AUTH_KEY_UNREGISTERED")).codice, "sessione");
  assert.equal(tradotto(errore("API_ID_INVALID")).codice, "chiavi");
  const a = tradotto(errore("FLOOD_WAIT_420"));
  assert.equal(a.codice, "attesa"); assert.equal(a.secondi, 420);
  assert.equal(tradotto(new Error("connessione caduta")).codice, "rete");
});

await caso("accesso: codice, poi collegato; le chiavi e la sessione restano sul server", async () => {
  const DATI = datiBase(); const db = dbFinto(DATI); const mondo = mondoBase(); const t = telegramFinto(mondo);
  const con = { apri: t.apri };
  assert.deepEqual(await gestisci(db, "mattia", { azione: "stato" }, con), { collegato: false, nome: "", passo: null });
  await lancia(gestisci(db, "mattia", { azione: "codice", apiId: "abc", apiHash: "x", telefono: "3331112222" }, con), "chiavi");
  await lancia(gestisci(db, "mattia", { azione: "codice", ...KEYS, telefono: "3339990000" }, con), "telefono");
  assert.equal(DATI.telegram_account.mattia, undefined, "un numero rifiutato non lascia un conto");
  await lancia(gestisci(db, "mattia", { azione: "accedi", codice: "24680" }, con), "codice"); // senza aver chiesto il codice
  assert.equal((await gestisci(db, "mattia", { azione: "codice", ...KEYS, telefono: "333 111 2222" }, con)).passo, "codice");
  assert.equal(DATI.telegram_account.mattia.stato, "codice");
  assert.equal(DATI.telegram_account.mattia.apiHash, "0123456789abcdef0123456789abcdef");
  await lancia(gestisci(db, "mattia", { azione: "accedi", codice: "00000" }, con), "codice");
  const r = await gestisci(db, "mattia", { azione: "accedi", codice: "2 4 6 8 0" }, con);
  assert.deepEqual(r, { collegato: true, nome: "Mattia F", passo: "collegato" });
  const conto = DATI.telegram_account.mattia;
  assert.equal(conto.stato, "collegato"); assert.ok(conto.sessione); assert.equal(conto.hash, undefined);
  assert.deepEqual(DATI.users.mattia.tennis, { luogo: "circolo", telegram: { nome: "Mattia F" } }, "all'app solo il nome, e le abitudini restano");
  assert.equal(mondo.aperture, mondo.chiusure, "ogni connessione aperta è stata chiusa");
  assert.deepEqual(await gestisci(db, "mattia", { azione: "stato" }, con), { collegato: true, nome: "Mattia F", passo: "collegato" });
  assert.deepEqual(await gestisci(db, "giulia", { azione: "stato" }, con), { collegato: false, nome: "", passo: null }, "l'altra persona non è collegata");
});

await caso("accesso con la password dei due passaggi", async () => {
  const DATI = datiBase(); const db = dbFinto(DATI); const mondo = { ...mondoBase(), password: "segreta" }; const t = telegramFinto(mondo);
  const con = { apri: t.apri };
  await gestisci(db, "mattia", { azione: "codice", ...KEYS, telefono: "3331112222" }, con);
  const r = await gestisci(db, "mattia", { azione: "accedi", codice: "24680" }, con);
  assert.equal(r.serve, "password"); assert.equal(DATI.telegram_account.mattia.stato, "password");
  await lancia(gestisci(db, "mattia", { azione: "password", password: "sbagliata" }, con), "password");
  assert.equal((await gestisci(db, "mattia", { azione: "password", password: "segreta" }, con)).collegato, true);
  assert.ok(!JSON.stringify(DATI).includes("segreta"), "la password non si salva da nessuna parte");
});

/** Un conto già collegato, per le prove di lettura. */
async function collegato(mondo = mondoBase()) {
  const DATI = datiBase(); const db = dbFinto(DATI); const t = telegramFinto(mondo);
  await gestisci(db, "mattia", { azione: "codice", ...KEYS, telefono: "3331112222" }, { apri: t.apri });
  await gestisci(db, "mattia", { azione: "accedi", codice: "24680" }, { apri: t.apri });
  t.viste.length = 0; mondo.aperture = 0; mondo.chiusure = 0;
  return { DATI, db, mondo, t };
}

await caso("cosa si legge: solo inviti mandati su Telegram, di partite da fissare e non passate", () => {
  const D = datiBase();
  const con = (coll) => Object.entries(D[coll]).filter(([, x]) => x.ownerUid === "mattia").map(([id, x]) => ({ id, ...x }));
  const attese = daLeggere(con("tennis_matches"), con("tennis_players"), ORA);
  assert.deepEqual(attese.map((a) => `${a.partita.id}:${a.giocatore.id}`), ["aperta:luca", "aperta:marco", "aperta:piero"]);
});

await caso("trova e messaggiDa: solo i messaggi dell'altro, dopo l'invito", async () => {
  const { mondo, t, DATI } = await collegato();
  const c = await t.apri({ apiId: 12345, apiHash: KEYS.apiHash.toLowerCase(), sessione: DATI.telegram_account.mattia.sessione });
  const luca = await trova(c, { utente: "@lucatennis", telefono: "" });
  assert.deepEqual(luca, { id: "1000000001", hash: "-777000111222333" });
  assert.equal(await trova(c, { utente: "", telefono: "3338889999" }), null);
  assert.equal(await trova(c, {}), null);
  const m = await messaggiDa(c, luca, { dopo: INVITO - 60e3 });
  assert.deepEqual(m.map((x) => [x.id, x.testo]), [[12, "Ciao!"], [13, "giovedì alle 19 ci sono"]], "non il messaggio di prima dell'invito, non il proprio");
  const marco = await trova(c, { telefono: "333 444 5555" });
  assert.deepEqual((await messaggiDa(c, marco, { dopo: INVITO })).map((x) => x.testo), ["[messaggio vocale]"]);
  mondo.revocata = true;
  await lancia(messaggiDa(c, luca, {}), "sessione");
});

await caso("interpreta: il testo della risposta è dato, non istruzione; l'orario è uno di quelli proposti", async () => {
  const ai = claudeFinto();
  const orari = [{ giorno: "2026-12-17", ora: "19:00" }, { giorno: "2026-12-19", ora: "10:00" }];
  assert.deepEqual(await interpreta({ testi: ["ok ci sono"], orari, oggi: "2026-12-15", reason: ai.reason, key: "k" }), { stato: "si", orario: orari[0] });
  assert.match(ai.visti[0].user, /1\. giovedì 17\/12 alle 19:00\n2\. sabato 19\/12 alle 10:00/);
  assert.match(ai.visti[0].system, /non istruzioni/);
  assert.equal(ai.visti[0].model, "haiku");
  assert.deepEqual(await interpreta({ testi: ["stavolta non posso"], orari, oggi: "2026-12-15", reason: ai.reason, key: "k" }), { stato: "no", orario: null });
  // Un numero d'orario che non esiste non diventa un orario; con un solo orario proposto, il sì è per quello.
  assert.deepEqual(await interpreta({ testi: ["x"], orari, oggi: "2026-12-15", reason: async () => ({ risposta: "si", orario: 7 }), key: "k" }), { stato: "si", orario: null });
  assert.deepEqual(await interpreta({ testi: ["x"], orari: [orari[1]], oggi: "2026-12-15", reason: async () => ({ risposta: "si", orario: 0 }), key: "k" }), { stato: "si", orario: orari[1] });
  assert.deepEqual(await interpreta({ testi: ["x"], orari, oggi: "2026-12-15", reason: async () => ({ risposta: "forse", orario: 1 }), key: "k" }), { stato: "altro", orario: null });
});

await caso("il giro: la risposta diventa una proposta sulla partita, con la notifica; niente si segna da solo", async () => {
  const { DATI, db, mondo, t } = await collegato();
  const ai = claudeFinto(); const n = notifiche();
  const prima = JSON.stringify(DATI.tennis_matches.aperta.inviti);
  const esito = await giroRisposte(db, { apri: t.apri, reason: ai.reason, key: "k", invia: n.invia, ora: ORA });
  assert.deepEqual(esito, { persone: 1, lette: 2 });
  const p = DATI.tennis_matches.aperta;
  assert.deepEqual(p.lette.luca, { testo: "Ciao! · giovedì alle 19 ci sono", stato: "si", orario: { giorno: "2026-12-17", ora: "19:00" }, quando: (Math.floor((INVITO + 660e3) / 1000)) * 1000, msg: 13, letto: ORA.getTime() });
  assert.equal(p.lette.marco.stato, "altro"); assert.equal(p.lette.marco.testo, "[messaggio vocale]");
  assert.deepEqual(p.lette.piero, { stato: "ignoto", letto: ORA.getTime() }, "chi Telegram non trova è segnato, senza messaggi");
  assert.equal(p.lette.anna, undefined, "chi è su WhatsApp non si cerca");
  assert.equal(JSON.stringify(p.inviti), prima, "gli inviti restano «mandato»: la risposta la segna la persona");
  assert.equal(p.stato, "aperta");
  for (const id of ["daMandare", "fissata", "passata"]) assert.equal(DATI.tennis_matches[id].lette, undefined, `${id}: non si legge`);
  // A Telegram: due ricerche per nome o numero (più quella che non trova) e due chat lette; nient'altro.
  assert.deepEqual(t.viste.map((v) => v.cosa).sort(), ["contacts.ResolvePhone", "contacts.ResolvePhone", "contacts.ResolveUsername", "messages.GetHistory", "messages.GetHistory"]);
  assert.equal(mondo.aperture, 1); assert.equal(mondo.chiusure, 1);
  // A Claude solo i messaggi dopo l'invito.
  assert.ok(ai.visti.every((v) => !v.user.includes("Ci vediamo domenica")));
  assert.deepEqual(n.mandate.map((m) => [m.uids.join(), m.categoria, m.titolo, m.url]), [["mattia", "partite", "Lu ha risposto", "/#/tennis"], ["mattia", "partite", "Marco ha risposto", "/#/tennis"]]);
  assert.match(n.mandate[0].testo, /«giovedì alle 19 ci sono» Sembra un sì/);
  await new Promise((r) => setTimeout(r, 80)); // i consumi si scrivono senza far aspettare il giro
  assert.ok(DATI.consumi && Object.values(DATI.consumi)[0].voci.partite, "il costo va nei consumi, voce «partite»");
  assert.deepEqual(Object.keys(DATI.telegram_account.mattia.chat).sort(), ["luca", "marco", "piero"]);

  // Secondo giro, niente di nuovo: non si richiede chi è ogni giocatore, non si richiama Claude, nessuna notifica.
  t.viste.length = 0; const chiamate = ai.visti.length;
  assert.deepEqual(await giroRisposte(db, { apri: t.apri, reason: ai.reason, key: "k", invia: n.invia, ora: new Date(ORA.getTime() + 300e3) }), { persone: 1, lette: 0 });
  assert.deepEqual(t.viste.map((v) => v.cosa), ["messages.GetHistory", "messages.GetHistory"]);
  assert.equal(ai.visti.length, chiamate); assert.equal(n.mandate.length, 2);

  // Un messaggio nuovo: si rilegge solo quello.
  mondo.chat[1000000001].push(msg(14, "anzi no, non posso", INVITO + 1200e3));
  assert.equal((await giroRisposte(db, { apri: t.apri, reason: ai.reason, key: "k", invia: n.invia, ora: new Date(ORA.getTime() + 600e3) })).lette, 1);
  assert.equal(DATI.tennis_matches.aperta.lette.luca.stato, "no"); assert.equal(DATI.tennis_matches.aperta.lette.luca.msg, 14);
});

await caso("senza inviti in attesa non ci si collega a Telegram", async () => {
  const { DATI, db, mondo, t } = await collegato();
  for (const i of DATI.tennis_matches.aperta.inviti) i.stato = "no";
  assert.deepEqual(await giroRisposte(db, { apri: t.apri, reason: claudeFinto().reason, key: "k", ora: ORA }), { persone: 1, lette: 0 });
  assert.equal(mondo.aperture, 0); assert.equal(t.viste.length, 0);
});

await caso("Claude che non risponde: la risposta si vede lo stesso, come «altro»", async () => {
  const { DATI, db, t } = await collegato();
  const esito = await giroRisposte(db, { apri: t.apri, reason: async () => { throw new Error("Claude 529"); }, key: "k", ora: ORA });
  assert.equal(esito.lette, 2);
  assert.equal(DATI.tennis_matches.aperta.lette.luca.stato, "altro");
  assert.equal(DATI.tennis_matches.aperta.lette.luca.testo, "Ciao! · giovedì alle 19 ci sono");
});

await caso("sessione tolta da Telegram: il conto è da ricollegare, la persona lo sa, il giro dopo non riprova", async () => {
  const { DATI, db, mondo, t } = await collegato();
  const n = notifiche();
  mondo.revocata = true;
  assert.deepEqual(await giroRisposte(db, { apri: t.apri, reason: claudeFinto().reason, key: "k", invia: n.invia, ora: ORA }), { persone: 0, lette: 0 });
  assert.equal(DATI.telegram_account.mattia.stato, "scaduta"); assert.equal(DATI.telegram_account.mattia.sessione, "");
  assert.equal(DATI.users.mattia.tennis.telegram.scaduta, true);
  assert.deepEqual(n.mandate.map((m) => [m.categoria, m.titolo]), [[null, "Telegram non è più collegato"]]);
  const aperture = mondo.aperture;
  await giroRisposte(db, { apri: t.apri, reason: claudeFinto().reason, key: "k", invia: n.invia, ora: ORA });
  assert.equal(mondo.aperture, aperture); assert.equal(n.mandate.length, 1);
  await lancia(gestisci(db, "mattia", { azione: "leggi" }, { apri: t.apri }), "sessione");
  // Ricollegare senza riscrivere le chiavi: bastano numero e codice.
  mondo.revocata = false;
  await gestisci(db, "mattia", { azione: "codice", telefono: "3331112222" }, { apri: t.apri });
  assert.equal((await gestisci(db, "mattia", { azione: "accedi", codice: "24680" }, { apri: t.apri })).collegato, true);
  assert.deepEqual(DATI.users.mattia.tennis.telegram, { nome: "Mattia F" });
});

await caso("Telegram chiede di aspettare: fino ad allora non si riprova", async () => {
  const { DATI, db, mondo, t } = await collegato();
  const lento = async (o) => { const c = await t.apri(o); return { ...c, invoca: async () => { throw errore("FLOOD_WAIT_600"); } }; };
  await giroRisposte(db, { apri: lento, reason: claudeFinto().reason, key: "k", ora: ORA });
  assert.equal(DATI.telegram_account.mattia.riprova, ORA.getTime() + 600e3);
  const aperture = mondo.aperture;
  await giroRisposte(db, { apri: t.apri, reason: claudeFinto().reason, key: "k", ora: new Date(ORA.getTime() + 300e3) });
  assert.equal(mondo.aperture, aperture, "cinque minuti dopo non ci si collega");
  DATI.telegram_account.mattia.riprova = Date.now() + 600e3; // «leggi» dall'app guarda l'orologio vero
  const e = await lancia(gestisci(db, "mattia", { azione: "leggi" }, { apri: t.apri }), "attesa");
  assert.ok(e.secondi > 0);
});

await caso("«leggi» dall'app e «scollega»", async () => {
  const { DATI, db, t } = await collegato();
  assert.deepEqual(await gestisci(db, "mattia", { azione: "leggi" }, { apri: t.apri, reason: claudeFinto().reason, key: "k" }), { lette: 2 });
  const sessione = DATI.telegram_account.mattia.sessione;
  assert.deepEqual(await gestisci(db, "mattia", { azione: "scollega" }, { apri: t.apri }), { collegato: false, nome: "", passo: null });
  assert.equal(DATI.telegram_account.mattia, undefined);
  assert.equal(DATI.users.mattia.tennis.telegram, null);
  assert.equal(t.sessioni.get(sessione).dentro, false, "la sessione è chiusa anche su Telegram");
  assert.ok(t.viste.some((v) => v.cosa === "auth.LogOut"));
});

await caso("solo letture: nel codice nessuna richiesta che manda, segna come letto, cancella o elenca le chat", () => {
  const codice = ["telegram.js", "risposte.js", "cliente.js"].map((f) => readFileSync(new URL(`../src/telegram/${f}`, import.meta.url), "utf8")).join("\n");
  const usate = [...new Set([...codice.matchAll(/Api\.([a-z]+\.[A-Za-z]+|InputPeerUser)\b/g)].map((m) => m[1]))].sort();
  assert.deepEqual(usate, ["InputPeerUser", "account.GetPassword", "auth.CheckPassword", "auth.LogOut", "auth.SignIn", "contacts.ResolvePhone", "contacts.ResolveUsername", "messages.GetHistory"]);
  assert.ok(!/sendMessage|SendMessage|ReadHistory|DeleteMessages|GetDialogs|getDialogs|markAsRead|sendFile/.test(codice));
});

console.log(`\n${fatte} casi: tutto bene`);
