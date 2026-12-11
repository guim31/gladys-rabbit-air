// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, the "Check the purifiers" report, the maintenance
// trigger, the boost and the action failures. Four languages, the four of the Gladys
// interface; German says "du", Spanish "usted". test/i18n.test.js checks them.
// -----------------------------------------------------------------------------

export const LANGS = ['en', 'fr', 'de', 'es'];

/**
 * A failure shown in red by Gladys: the message is the multi-language object
 * (Gladys shows in green what a handler returns, in red what it throws).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** Apply `args` to every function of a multi-language table. */
export const render = (text, ...args) =>
  Object.fromEntries(
    Object.entries(text).map(([lang, value]) => [
      lang,
      typeof value === 'function' ? value(...args) : value,
    ]),
  );

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noPurifier: {
    en: 'Enter the IP address and the access token of your Rabbit Air purifier in the configuration.',
    fr: "Saisissez l'adresse IP et le jeton d'accès de votre purificateur Rabbit Air dans la configuration.",
    de: 'Gib die IP-Adresse und den Zugriffstoken deines Rabbit-Air-Luftreinigers in der Konfiguration ein.',
    es: 'Introduzca la dirección IP y el token de acceso de su purificador Rabbit Air en la configuración.',
  },
  noAnswer: {
    en: 'No Rabbit Air purifier answers. Check its IP address, its access token and that it is on.',
    fr: "Aucun purificateur Rabbit Air ne répond. Vérifiez son adresse IP, son jeton d'accès et qu'il est branché.",
    de: 'Kein Rabbit-Air-Luftreiniger antwortet. Prüfe seine IP-Adresse, seinen Zugriffstoken und ob er eingesteckt ist.',
    es: 'Ningún purificador Rabbit Air responde. Compruebe su dirección IP, su token de acceso y que está enchufado.',
  },
};

// Why a purifier does not answer (check report, widget, action failures).
export const PROBLEM_TEXT = {
  en: {
    host: 'invalid IP address',
    token: 'the access token must be 32 hexadecimal characters',
    TIMEOUT: 'no answer (address, power or access token)',
    TOKEN: 'answers, but the access token does not match',
    PROTOCOL: 'refused the request',
    unknown: 'not answering',
  },
  fr: {
    host: 'adresse IP invalide',
    token: "le jeton d'accès doit faire 32 caractères hexadécimaux",
    TIMEOUT: "pas de réponse (adresse, alimentation ou jeton d'accès)",
    TOKEN: "répond, mais le jeton d'accès ne correspond pas",
    PROTOCOL: 'a refusé la demande',
    unknown: 'ne répond pas',
  },
  de: {
    host: 'ungültige IP-Adresse',
    token: 'der Zugriffstoken muss 32 Hexadezimalzeichen lang sein',
    TIMEOUT: 'keine Antwort (Adresse, Strom oder Zugriffstoken)',
    TOKEN: 'antwortet, aber der Zugriffstoken passt nicht',
    PROTOCOL: 'hat die Anfrage abgelehnt',
    unknown: 'antwortet nicht',
  },
  es: {
    host: 'dirección IP no válida',
    token: 'el token de acceso debe tener 32 caracteres hexadecimales',
    TIMEOUT: 'sin respuesta (dirección, alimentación o token de acceso)',
    TOKEN: 'responde, pero el token de acceso no coincide',
    PROTOCOL: 'ha rechazado la solicitud',
    unknown: 'no responde',
  },
};

export const problemText = (code, lang) =>
  (PROBLEM_TEXT[lang] ?? PROBLEM_TEXT.en)[code] ?? (PROBLEM_TEXT[lang] ?? PROBLEM_TEXT.en).unknown;

export const CHECK_TEXT = {
  en: {
    slot: (slot) => `Purifier ${slot}`,
    summary: (count, ok) => `${count} purifier(s) configured, ${ok} answering.`,
  },
  fr: {
    slot: (slot) => `Purificateur ${slot}`,
    summary: (count, ok) => `${count} purificateur(s) configuré(s), ${ok} qui répond(ent).`,
  },
  de: {
    slot: (slot) => `Luftreiniger ${slot}`,
    summary: (count, ok) => `${count} Luftreiniger eingerichtet, ${ok} antwortet/antworten.`,
  },
  es: {
    slot: (slot) => `Purificador ${slot}`,
    summary: (count, ok) => `${count} purificador(es) configurado(s), ${ok} responde(n).`,
  },
};

export const ACTION_TEXT = {
  noPurifier: CONNECTION_TEXT.noPurifier,
  unknownDevice: {
    en: 'This purifier is not known: check its address and access token in the integration.',
    fr: "Ce purificateur est inconnu : vérifiez son adresse et son jeton d'accès dans l'intégration.",
    de: 'Dieser Luftreiniger ist unbekannt: Prüfe seine Adresse und seinen Zugriffstoken in der Integration.',
    es: 'Este purificador es desconocido: compruebe su dirección y su token de acceso en la integración.',
  },
  refused: {
    en: 'The purifier refused the command.',
    fr: 'Le purificateur a refusé la commande.',
    de: 'Der Luftreiniger hat den Befehl abgelehnt.',
    es: 'El purificador ha rechazado la orden.',
  },
  unsupported: {
    en: 'This purifier does not take this setting.',
    fr: 'Ce purificateur ne prend pas ce réglage.',
    de: 'Dieser Luftreiniger unterstützt diese Einstellung nicht.',
    es: 'Este purificador no admite este ajuste.',
  },
  unreachable: {
    en: 'The purifier does not answer: ',
    fr: 'Le purificateur ne répond pas : ',
    de: 'Der Luftreiniger antwortet nicht: ',
    es: 'El purificador no responde: ',
  },
};

/**
 * The report of the "Check the purifiers" action, one line per purifier.
 * @param {{ slots: Array<{ slot: number, host?: string, label?: string, problem?: string }> }} result
 */
export function checkMessage(result) {
  const ok = result.slots.filter((entry) => !entry.problem).length;
  return Object.fromEntries(
    LANGS.map((lang) => {
      const table = CHECK_TEXT[lang];
      const lines = result.slots.map((entry) => {
        const who = [table.slot(entry.slot), entry.host].filter(Boolean).join(' · ');
        return `${who}: ${entry.problem ? problemText(entry.problem, lang) : entry.label}`;
      });
      return [lang, [table.summary(result.slots.length, ok), ...lines].join('\n')];
    }),
  );
}

/** The message of a failed action on one purifier, from its error code. */
export function unreachableMessage(code) {
  return Object.fromEntries(
    LANGS.map((lang) => [lang, `${ACTION_TEXT.unreachable[lang]}${problemText(code, lang)}.`]),
  );
}

// The maintenance items of the trigger (values are permanent).
export const MAINTENANCE_ITEMS = ['filter-replacement', 'pre-filter-cleaning', 'fault'];

export const MAINTENANCE_TEXT = {
  en: {
    'filter-replacement': 'Filter to replace',
    'pre-filter-cleaning': 'Pre-filter to clean',
    fault: 'Fault reported by the purifier',
  },
  fr: {
    'filter-replacement': 'Filtre à remplacer',
    'pre-filter-cleaning': 'Pré-filtre à nettoyer',
    fault: 'Panne signalée par le purificateur',
  },
  de: {
    'filter-replacement': 'Filter wechseln',
    'pre-filter-cleaning': 'Vorfilter reinigen',
    fault: 'Vom Luftreiniger gemeldete Störung',
  },
  es: {
    'filter-replacement': 'Filtro por cambiar',
    'pre-filter-cleaning': 'Prefiltro por limpiar',
    fault: 'Avería indicada por el purificador',
  },
};

// The faults of the `error` field, in the trigger message.
export const FAULT_TEXT = {
  en: {
    'dust-sensor': 'dust sensor',
    'gas-sensor': 'odor sensor',
    'gas-and-dust-sensors': 'dust and odor sensors',
    'fan-low': 'fan too slow',
    nfc: 'filter tag reader',
    'hall-sensor': 'front panel sensor',
    other: 'code',
  },
  fr: {
    'dust-sensor': 'capteur de poussière',
    'gas-sensor': "capteur d'odeurs",
    'gas-and-dust-sensors': "capteurs de poussière et d'odeurs",
    'fan-low': 'ventilateur trop lent',
    nfc: 'lecteur de la puce du filtre',
    'hall-sensor': 'capteur du panneau avant',
    other: 'code',
  },
  de: {
    'dust-sensor': 'Staubsensor',
    'gas-sensor': 'Geruchssensor',
    'gas-and-dust-sensors': 'Staub- und Geruchssensor',
    'fan-low': 'Lüfter zu langsam',
    nfc: 'Lesegerät des Filterchips',
    'hall-sensor': 'Sensor der Frontblende',
    other: 'Code',
  },
  es: {
    'dust-sensor': 'sensor de polvo',
    'gas-sensor': 'sensor de olores',
    'gas-and-dust-sensors': 'sensores de polvo y olores',
    'fan-low': 'ventilador demasiado lento',
    nfc: 'lector del chip del filtro',
    'hall-sensor': 'sensor del panel frontal',
    other: 'código',
  },
};

/** "Rabbit Air A3: Filter to replace", "...: Fault reported by the purifier (dust sensor)". */
export function maintenanceMessage(label, item, fault, lang) {
  const table = MAINTENANCE_TEXT[lang] ?? MAINTENANCE_TEXT.en;
  let text = `${label}: ${table[item]}`;
  if (item === 'fault' && fault) {
    const faults = FAULT_TEXT[lang] ?? FAULT_TEXT.en;
    text += ` (${faults[fault] ?? `${faults.other} ${fault.replace(/^error-/, '')}`})`;
  }
  return text;
}

export const BOOST_TEXT = {
  started: {
    en: (minutes) => `Turbo for ${minutes} min, then back as before.`,
    fr: (minutes) => `Turbo pendant ${minutes} min, puis retour comme avant.`,
    de: (minutes) => `Turbo für ${minutes} Min., danach zurück wie vorher.`,
    es: (minutes) => `Turbo durante ${minutes} min, después vuelve como antes.`,
  },
};
