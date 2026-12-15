// Telegram (16/12, richiesta di Mattia): leggere, come account della persona, le risposte dei giocatori a cui ha
// scritto su Telegram. Qui cosa si chiede a Telegram, sopra il filo di cliente.js (`c`: { Api, invoca, codice,
// provaPassword, sessione, chiudi }): l'accesso in tre passi (codice mandato, codice scritto, password dei due
// passaggi se c'è), a chi corrisponde un giocatore (nome utente o numero) e i messaggi che ha mandato dopo un momento.
//
// **Solo letture, e solo quelle chat.** Qui non c'è, e non si aggiunge senza che Mattia lo chieda, niente che mandi
// messaggi, li segni come letti, li cancelli o legga l'elenco delle chat: `GetHistory` non segna i messaggi come letti.
// Nei registri niente testi, nomi né numeri.

export class TelegramError extends Error {
  /**
   * codice: "chiavi" (api_id / api_hash non validi) | "telefono" | "codice" (sbagliato o scaduto) | "password"
   * (serve, o è sbagliata) | "sessione" (non vale più: va ricollegato) | "attesa" (Telegram chiede di aspettare:
   * `secondi`) | "rete"
   */
  constructor(msg, codice, secondi = 0) { super(msg); this.codice = codice; this.secondi = secondi; }
}

const SESSIONE_FINITA = /AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED|AUTH_KEY_DUPLICATED/;

/** L'errore di Telegram (`errorMessage`: "PHONE_CODE_INVALID"…) in uno dei nostri. */
export function tradotto(err) {
  if (err instanceof TelegramError) return err;
  const m = String(err?.errorMessage || err?.message || err || "");
  const attesa = /FLOOD_(?:PREMIUM_)?WAIT_(\d+)/.exec(m) || (err?.seconds ? [null, err.seconds] : null);
  if (attesa) return new TelegramError("Telegram chiede di aspettare prima di riprovare", "attesa", Number(attesa[1]) || 60);
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD/.test(m)) return new TelegramError("Telegram non riconosce api_id e api_hash", "chiavi");
  if (/PHONE_NUMBER_INVALID|PHONE_NUMBER_BANNED|PHONE_NUMBER_UNOCCUPIED/.test(m)) return new TelegramError("Telegram non riconosce il numero", "telefono");
  if (/PHONE_CODE_(INVALID|EXPIRED|EMPTY)|PHONE_CODE_HASH_EMPTY/.test(m)) return new TelegramError("Codice sbagliato o scaduto", "codice");
  if (/SESSION_PASSWORD_NEEDED/.test(m)) return new TelegramError("Serve la password dei due passaggi", "password");
  if (/PASSWORD_HASH_INVALID|SRP_/.test(m)) return new TelegramError("Password sbagliata", "password");
  if (SESSIONE_FINITA.test(m)) return new TelegramError("La sessione di Telegram non vale più", "sessione");
  return new TelegramError(`Telegram non risponde (${m.replace(/[^A-Z_0-9 ]/gi, "").slice(0, 60)})`, "rete");
}

const prova = async (fn) => { try { return await fn(); } catch (e) { throw tradotto(e); } };

/** Il numero come lo vuole Telegram: solo cifre, col prefisso italiano se manca (come `numeroInternazionale` nell'app). */
export function numero(tel) {
  const n = String(tel || "").replace(/[^\d+]/g, "");
  if (!n) return "";
  if (n.startsWith("+")) return n.slice(1);
  if (n.startsWith("00")) return n.slice(2);
  return n.length === 10 && n.startsWith("3") ? `39${n}` : n;
}
/** Il nome utente ripulito («@luca», «t.me/luca» → «luca»); "" se non è un nome utente di Telegram. */
export function nomeUtente(s) {
  const m = /^(?:https?:\/\/)?(?:t\.me\/|telegram\.me\/)?@?([A-Za-z][A-Za-z0-9_]{3,31})\/?$/.exec(String(s || "").trim());
  return m ? m[1] : "";
}

const nomeDi = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim() || (u?.username ? `@${u.username}` : "");

/** Passo 1: Telegram manda il codice. → { hash } da rimandare col codice (la sessione di `c` va tenuta: la chiave è quella). */
export async function chiediCodice(c, telefono) {
  const n = numero(telefono);
  if (n.length < 8) throw new TelegramError("Numero di telefono non valido", "telefono");
  return prova(() => c.codice(`+${n}`));
}

/** Passo 2: il codice. → { nome } di chi è entrato. Con i due passaggi attivi lancia `password`: si continua con `entraConPassword`. */
export async function entra(c, { telefono, hash, codice }) {
  const pulito = String(codice || "").replace(/\D/g, "");
  if (!pulito) throw new TelegramError("Scrivi il codice", "codice");
  const r = await prova(() => c.invoca(new c.Api.auth.SignIn({ phoneNumber: `+${numero(telefono)}`, phoneCodeHash: String(hash || ""), phoneCode: pulito })));
  // Un numero senza account: qui non se ne creano.
  if (r?.className === "auth.AuthorizationSignUpRequired") throw new TelegramError("Con questo numero non c'è un account di Telegram", "telefono");
  return { nome: nomeDi(r?.user) };
}

/** Passo 3, solo con i due passaggi attivi: la password (verificata con SRP: a Telegram va la prova, non la password). */
export async function entraConPassword(c, password) {
  if (!password) throw new TelegramError("Scrivi la password", "password");
  return prova(async () => {
    const stato = await c.invoca(new c.Api.account.GetPassword());
    const r = await c.invoca(new c.Api.auth.CheckPassword({ password: await c.provaPassword(stato, String(password)) }));
    return { nome: nomeDi(r?.user) };
  });
}

/** Chiude la sessione su Telegram (sparisce dai «Dispositivi»). Non lancia: se non va, la sessione si toglie da lì. */
export async function esci(c) {
  try { await c.invoca(new c.Api.auth.LogOut()); return true; } catch (e) { return false; }
}

/**
 * A chi corrisponde un giocatore: dal nome utente, se no dal numero (funziona se è tra i contatti di Telegram della
 * persona o se si lascia trovare col numero). → { id, hash } (stringhe, da tenere) o null se Telegram non lo trova.
 */
export async function trova(c, { utente = "", telefono = "" } = {}) {
  const u = nomeUtente(utente);
  const n = numero(telefono);
  if (!u && !n) return null;
  let r;
  try {
    r = u ? await c.invoca(new c.Api.contacts.ResolveUsername({ username: u })) : await c.invoca(new c.Api.contacts.ResolvePhone({ phone: n }));
  } catch (e) {
    if (/USERNAME_(NOT_OCCUPIED|INVALID)|PHONE_NOT_OCCUPIED/.test(String(e?.errorMessage || e?.message || ""))) return null;
    throw tradotto(e);
  }
  const persona = (r?.users || []).find((x) => x.className === "User" && !x.bot && String(x.id) === String(r?.peer?.userId ?? x.id));
  return persona && persona.accessHash != null ? { id: String(persona.id), hash: String(persona.accessHash) } : null;
}

/**
 * I messaggi che quella persona ha mandato dopo `dopo` (ms), dal più vecchio: [{ id, testo, quando (ms) }]. Solo i
 * suoi (non quelli della persona collegata) e solo gli ultimi `limite` della chat; un messaggio senza testo (vocale,
 * foto, adesivo) dice cos'è tra parentesi quadre, perché una risposta c'è stata.
 */
export async function messaggiDa(c, chi, { dopo = 0, limite = 20 } = {}) {
  const r = await prova(() => c.invoca(new c.Api.messages.GetHistory({
    peer: new c.Api.InputPeerUser({ userId: chi.id, accessHash: chi.hash }), limit: limite, offsetId: 0, offsetDate: 0, addOffset: 0, maxId: 0, minId: 0, hash: 0,
  })));
  const cosa = (m) => {
    const t = String(m.message || "").trim();
    if (t) return t.slice(0, 600);
    const tipo = m.media?.className || "";
    if (!tipo) return "";
    if (m.media?.voice || m.media?.document?.attributes?.some?.((a) => a.voice)) return "[messaggio vocale]";
    return /Photo/.test(tipo) ? "[foto]" : "[allegato]";
  };
  return (r?.messages || [])
    .filter((m) => m.className === "Message" && !m.out && Number(m.date) * 1000 > dopo)
    .map((m) => ({ id: Number(m.id), testo: cosa(m), quando: Number(m.date) * 1000 }))
    .filter((m) => m.testo)
    .sort((a, b) => a.id - b.id);
}
