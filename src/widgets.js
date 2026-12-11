// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `purifier`.
//
// The Gladys device box already has the switch, the mode list, the speed and
// the sensors. What the widget adds: the air quality read on the Rabbit Air
// scale (very good, good, fair, poor, the colors of the purifier's own light),
// what the purifier asks for or what is left of the filter, the boost with
// its end time, and one-tap buttons for the usual settings.
//
// Budget (8 components, 2 texts): a caption, one live tile (PM2.5, A3 only),
// one status list, up to four buttons. Every button can be hidden in the
// widget settings. The running preset is marked by its icon
// (`check-circle`), never by the button style: `primary` is invisible in
// dark mode.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS, deviceIds, namesFor, optionLabel, readingsOf } from './devices.js';
import { BOOST_ACTION, WIDGET_KEY } from './hub.js';
import { MODES, SPEEDS } from './rabbit/protocol.js';
import { ActionFailure, BOOST_TEXT, MAINTENANCE_TEXT, render } from './texts.js';

const ACTIVE_ICON = 'check-circle';
const PRESET_ACTION_PREFIX = 'preset_';
const POWER_ACTION = 'power';
// The presets offered as buttons, in this order (numbered keys: the core
// drops a button whose action key is already taken).
export const PRESETS = ['auto', 'silent'];

export const BOOST_DURATIONS = [15, 30, 60];
export const DEFAULT_BOOST_MINUTES = 30;

// Values of the `hide` setting (permanent).
export const HIDEABLE = ['presets', 'boost', 'power'];

export const TEXT = {
  pick: {
    en: 'Choose a Rabbit Air purifier in the settings of this widget.',
    fr: 'Choisissez un purificateur Rabbit Air dans les réglages de ce widget.',
    de: 'Wähle in den Einstellungen dieses Widgets einen Rabbit-Air-Luftreiniger aus.',
    es: 'Elija un purificador Rabbit Air en la configuración de este widget.',
  },
  unknown: {
    en: 'This purifier is not known yet: check its address and access token in the integration.',
    fr: "Ce purificateur est inconnu : vérifiez son adresse et son jeton d'accès dans l'intégration.",
    de: 'Dieser Luftreiniger ist noch unbekannt: Prüfe seine Adresse und seinen Zugriffstoken in der Integration.',
    es: 'Este purificador aún no es conocido: compruebe su dirección y su token de acceso en la integración.',
  },
  unreachable: {
    en: 'not answering',
    fr: 'ne répond pas',
    de: 'antwortet nicht',
    es: 'no responde',
  },
  airQuality: {
    en: 'Air quality',
    fr: "Qualité de l'air",
    de: 'Luftqualität',
    es: 'Calidad del aire',
  },
  veryGood: { en: 'Very good', fr: 'Très bonne', de: 'Sehr gut', es: 'Muy buena' },
  good: { en: 'Good', fr: 'Bonne', de: 'Gut', es: 'Buena' },
  fair: { en: 'Fair', fr: 'Moyenne', de: 'Mäßig', es: 'Regular' },
  poor: { en: 'Poor', fr: 'Mauvaise', de: 'Schlecht', es: 'Mala' },
  off: { en: 'Off', fr: 'Éteint', de: 'Aus', es: 'Apagado' },
  speed: { en: 'speed', fr: 'vitesse', de: 'Stufe', es: 'velocidad' },
  silent: { en: 'Silent', fr: 'Silencieux', de: 'Leise', es: 'Silencioso' },
  boost: { en: 'Boost', fr: 'Boost', de: 'Boost', es: 'Impulso' },
  until: { en: 'until', fr: "jusqu'à", de: 'bis', es: 'hasta' },
  maintenance: { en: 'Maintenance', fr: 'Entretien', de: 'Wartung', es: 'Mantenimiento' },
  turnOn: { en: 'Turn on', fr: 'Allumer', de: 'Einschalten', es: 'Encender' },
  turnOff: { en: 'Turn off', fr: 'Éteindre', de: 'Ausschalten', es: 'Apagar' },
  switchedOn: { en: 'Turned on', fr: 'Allumé', de: 'Eingeschaltet', es: 'Encendido' },
  switchedOff: { en: 'Turned off', fr: 'Éteint', de: 'Ausgeschaltet', es: 'Apagado' },
  unknownAction: {
    en: 'This button is no longer known: reload the dashboard.',
    fr: "Ce bouton n'est plus connu : rechargez le tableau de bord.",
    de: 'Diese Taste ist nicht mehr bekannt: Lade das Dashboard neu.',
    es: 'Este botón ya no se reconoce: vuelva a cargar el panel.',
  },
  presetSet: { en: 'Mode: ', fr: 'Mode : ', de: 'Modus: ', es: 'Modo: ' },
};

const t = (text, language) => text[language] ?? text.en;

/** The label of a preset button. */
const presetLabel = (preset, language) =>
  preset === 'silent' ? t(TEXT.silent, language) : optionLabel(preset, language);

/** The pollution level (1 best, 4 worst) on the purifier's light scale. */
export function qualityBand(level) {
  if (level <= 1) {
    return { text: TEXT.veryGood, color: WIDGET_COLORS.SUCCESS };
  }
  if (level === 2) {
    return { text: TEXT.good, color: WIDGET_COLORS.SUCCESS };
  }
  if (level === 3) {
    return { text: TEXT.fair, color: WIDGET_COLORS.WARNING };
  }
  return { text: TEXT.poor, color: WIDGET_COLORS.DANGER };
}

/** Boost duration of the widget settings, in minutes. */
export function boostMinutes(settings) {
  const minutes = Number(settings?.boost_minutes);
  return BOOST_DURATIONS.includes(minutes) ? minutes : DEFAULT_BOOST_MINUTES;
}

/** The blocks hidden in the widget settings. */
export function hiddenOf(settings) {
  const hide = Array.isArray(settings?.hide) ? settings.hide : [];
  return new Set(hide.filter((value) => HIDEABLE.includes(value)));
}

/** The preset the purifier runs now, if one of the buttons. */
function presetOf(state) {
  if (state?.power !== true) {
    return null;
  }
  if (state.mode === MODES.auto) {
    return 'auto';
  }
  if (state.mode === MODES.manual && state.speed === SPEEDS.SILENT) {
    return 'silent';
  }
  return null;
}

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

const timeOf = (until, language) =>
  new Date(until).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });

/** The maintenance row: what the purifier asks for, else what is left of the filter. */
function maintenanceItem(hub, record, readings, language) {
  const asked = [...hub.maintenanceOf(record)];
  if (asked.length > 0) {
    const [item] = asked[0];
    return {
      label: t(TEXT.maintenance, language),
      icon: item === 'fault' ? 'alert-triangle' : 'tool',
      value: t(MAINTENANCE_TEXT, language)[item],
      color: item === 'fault' ? WIDGET_COLORS.DANGER : WIDGET_COLORS.WARNING,
    };
  }
  if (typeof readings.filterPercent !== 'number') {
    return null;
  }
  return {
    label: namesFor(language)[FEATURE_KEYS.FILTER_LIFE],
    icon: 'tool',
    value: `${readings.filterPercent} %`,
    color: readings.filterPercent <= 10 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
  };
}

function modeText(readings, language) {
  if (readings.power !== true) {
    return t(TEXT.off, language);
  }
  const mode = readings.mode ? optionLabel(readings.mode, language) : t(TEXT.turnOn, language);
  if (readings.mode === 'manual' && typeof readings.speed === 'number') {
    return `${mode} · ${t(TEXT.speed, language)} ${readings.speed}`;
  }
  return mode;
}

async function get(hub, { settings, language = 'en' }) {
  const record = settings?.device ? hub.resolveDevice(settings.device) : null;
  if (!record?.state) {
    return message(settings?.device ? TEXT.unknown : TEXT.pick, language);
  }
  const readings = readingsOf(record.state);
  const ids = deviceIds(hub.gladys, record.deviceId);
  const hidden = hiddenOf(settings);
  const on = readings.power === true;
  const reachable = record.reachable === true;

  const caption = [hub.label(record), record.host];
  if (!reachable) {
    caption.push(t(TEXT.unreachable, language));
  }
  const components = [{ type: 'text', variant: 'caption', text: caption.join(' · ') }];
  if (typeof readings.pm25 === 'number') {
    components.push({
      type: 'value',
      device_feature: ids.feature(FEATURE_KEYS.PM25),
      label: 'PM2.5',
      icon: 'wind',
    });
  }

  const items = [
    {
      label: namesFor(language)[FEATURE_KEYS.MODE],
      icon: 'power',
      value: modeText(readings, language),
      color: on ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (typeof readings.pollution === 'number') {
    const band = qualityBand(readings.pollution);
    items.push({
      label: t(TEXT.airQuality, language),
      icon: 'activity',
      value: t(band.text, language),
      color: band.color,
    });
  }
  const boost = hub.boosts.get(record.deviceId);
  if (boost) {
    items.push({
      label: t(TEXT.boost, language),
      icon: 'zap',
      value: `${t(TEXT.until, language)} ${timeOf(boost.until, language)}`,
      color: WIDGET_COLORS.INFO,
    });
  }
  const maintenance = maintenanceItem(hub, record, readings, language);
  if (maintenance) {
    items.push(maintenance);
  }
  components.push({ type: 'status', items });

  if (!hidden.has('presets')) {
    const running = boost ? null : presetOf(record.state);
    PRESETS.forEach((preset, index) => {
      components.push({
        type: 'button',
        label: presetLabel(preset, language),
        icon: running === preset ? ACTIVE_ICON : 'play',
        style: 'secondary',
        action: { key: `${PRESET_ACTION_PREFIX}${index + 1}`, params: { preset } },
      });
    });
  }
  if (!hidden.has('boost')) {
    components.push({
      type: 'button',
      label: `${t(TEXT.boost, language)} ${boostMinutes(settings)} min`,
      icon: boost ? ACTIVE_ICON : 'zap',
      style: 'secondary',
      action: { key: BOOST_ACTION },
    });
  }
  if (!hidden.has('power')) {
    components.push({
      type: 'button',
      label: t(on ? TEXT.turnOff : TEXT.turnOn, language),
      icon: 'power',
      style: 'secondary',
      // The tap toggles the state the purifier has then, not the one shown.
      action: { key: POWER_ACTION },
    });
  }
  return { ttl_seconds: 60, components };
}

async function action(hub, { actionKey, params = {}, settings }) {
  const device = settings?.device;
  if (!device) {
    throw new ActionFailure(TEXT.pick);
  }
  if (actionKey.startsWith(PRESET_ACTION_PREFIX)) {
    const preset = PRESETS.includes(params.preset) ? params.preset : 'auto';
    await hub.setPreset(device, preset);
    return {
      message: Object.fromEntries(
        Object.keys(TEXT.presetSet).map((language) => [
          language,
          `${TEXT.presetSet[language]}${presetLabel(preset, language)}`,
        ]),
      ),
    };
  }
  if (actionKey === BOOST_ACTION) {
    const minutes = boostMinutes(settings);
    await hub.startBoost(device, minutes);
    return { message: render(BOOST_TEXT.started, minutes) };
  }
  if (actionKey === POWER_ACTION) {
    const record = hub.require(device);
    const on = record.state?.power !== true;
    await hub.switchPower(device, on);
    return { message: on ? TEXT.switchedOn : TEXT.switchedOff };
  }
  throw new ActionFailure(TEXT.unknownAction);
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
