// Telegram (16/12): il collegamento vero con i server di Telegram, come account della persona (API MTProto, quella
// delle app di Telegram), con la libreria `teleproto` (il seguito mantenuto di GramJS). Qui c'è solo il filo: aprire
// una connessione con le chiavi dell'app della persona (api_id e api_hash, da my.telegram.org) e con la sua sessione,
// mandare una richiesta, chiudere. Cosa si chiede e cosa se ne fa sta in telegram.js, che riceve questo oggetto (nelle
// prove uno finto, strumenti/prova-telegram.mjs).
//
// La sessione è una stringa (chiave di autorizzazione e centro dati): vale quanto l'account, sta solo in
// telegram_account/{uid}, che l'app non legge. Ogni chiamata apre, chiede e chiude: nessuna connessione resta viva
// tra una funzione e l'altra, e non si ascoltano gli aggiornamenti (i messaggi si leggono quando serve).

/**
 * Apre la connessione. → { Api (i costruttori delle richieste), invoca(richiesta), codice(telefono) → { hash },
 * sessione() (la stringa da tenere), chiudi() }.
 */
export async function apri({ apiId, apiHash, sessione = "" }) {
  const { TelegramClient, Api, sessions } = await import("teleproto");
  const { computeCheck } = await import("teleproto/Password.js");
  const client = new TelegramClient(new sessions.StringSession(sessione || ""), Number(apiId), String(apiHash), {
    connectionRetries: 2, requestRetries: 2, autoReconnect: false, timeout: 15,
    deviceModel: "Debiti e Doveri", appVersion: "1", systemVersion: "server", langCode: "it", systemLangCode: "it",
  });
  client.setLogLevel("none"); // nei registri niente della libreria: possono finire nel flusso Diagnosi
  await client.connect();
  return {
    Api,
    invoca: (richiesta) => client.invoke(richiesta),
    /** Chiede a Telegram di mandare il codice di accesso (arriva nell'app di Telegram, o per SMS). */
    codice: async (telefono) => ({ hash: (await client.sendCode({ apiId: Number(apiId), apiHash: String(apiHash) }, telefono)).phoneCodeHash }),
    /** La prova della password dei due passaggi (SRP): la password non viaggia. */
    provaPassword: (stato, password) => computeCheck(stato, password),
    sessione: () => client.session.save(),
    chiudi: async () => { try { await client.destroy(); } catch (e) { /* già chiusa */ } },
  };
}
