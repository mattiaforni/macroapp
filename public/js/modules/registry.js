// Registro dei moduli. Per aggiungerne uno: creare modules/<id>/index.js che esporta
// { id, title, nav, icon, mount(container, ctx) } e aggiungerlo qui.
// Nella barra in basso le sezioni di tutti i giorni (nav: true), in quest'ordine, salvo scelta
// della persona (core/barra.js, pagina «Barra in basso»); le altre si aprono dal menu a sinistra
// (components/menu.js). L'app si apre sulla prima sezione della barra.
import * as lista from "./lista/index.js";
import * as spese from "./spese/index.js";
import * as diario from "./diario/index.js";
import * as task from "./task/index.js";
import * as progetto from "./progetto/index.js";
import * as manuale from "./manuale/index.js";
import * as proposte from "./proposte/index.js";
import * as banca from "./banca/index.js";
import * as notifiche from "./notifiche/index.js";
import * as modelli from "./modelli/index.js";
import * as impostazioni from "./impostazioni/index.js";
import * as calendario from "./calendario/index.js";
import * as google from "./google/index.js";
import * as scansioni from "./scansioni/index.js";
import * as barra from "./barra/index.js";
import * as chiedi from "./chiedi/index.js";
import * as cucina from "./cucina/index.js";
import * as congedo from "./congedo/index.js";
import * as tennis from "./tennis/index.js";

export const modules = [diario, lista, spese, task, progetto, manuale, proposte, banca, notifiche, modelli, impostazioni, calendario, google, scansioni, barra, chiedi, cucina, congedo, tennis];
export const navModules = modules.filter((m) => m.nav);
export const DEFAULT_ROUTE = "diario"; // se non c'è nessuna scelta (core/barra.js)
