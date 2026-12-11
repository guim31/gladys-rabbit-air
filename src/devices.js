// -----------------------------------------------------------------------------
// From a Rabbit Air state to a Gladys device, and back: discovery payload,
// feature values, and the protocol settings of each command.
//
// One Gladys device per purifier, keyed on the MAC address it reports (its IP
// address may change). Only what the state carries is published: the A3 adds
// PM2.5, PM10, the odor sensor, the pre-filter and the child lock.
//
// Feature keys are part of the external ids: permanent.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';
import { ERRORS, LIGHTS, MODELS, MODEL_IDS, MODES, SPEEDS } from './rabbit/protocol.js';

export const DEVICE_TYPE = 'purifier';

export const FEATURE_KEYS = {
  POWER: 'power',
  MODE: 'mode',
  SPEED: 'fan-speed',
  POLLUTION: 'pollution-level',
  PM25: 'pm25',
  PM10: 'pm10',
  ODOR: 'odor-level',
  LIGHT: 'room-lit',
  FILTER_LIFE: 'filter-life',
  FILTER_REPLACEMENT: 'filter-replacement',
  FILTER_CLEANING: 'pre-filter-cleaning',
  IONIZER: 'ionizer',
  CHILD_LOCK: 'child-lock',
  LIGHTS: 'indicator-lights',
};

// Feature names are frozen when the user creates the device: written in the
// language chosen in the configuration at that moment.
export const NAMES = {
  en: {
    [FEATURE_KEYS.POWER]: 'Power',
    [FEATURE_KEYS.MODE]: 'Mode',
    [FEATURE_KEYS.SPEED]: 'Fan speed (0-5)',
    [FEATURE_KEYS.POLLUTION]: 'Pollution level (1-4)',
    [FEATURE_KEYS.PM25]: 'PM2.5',
    [FEATURE_KEYS.PM10]: 'PM10',
    [FEATURE_KEYS.ODOR]: 'Odor level (1-4)',
    [FEATURE_KEYS.LIGHT]: 'Room lit',
    [FEATURE_KEYS.FILTER_LIFE]: 'Filter life',
    [FEATURE_KEYS.FILTER_REPLACEMENT]: 'Filter to replace',
    [FEATURE_KEYS.FILTER_CLEANING]: 'Pre-filter to clean',
    [FEATURE_KEYS.IONIZER]: 'Ionizer',
    [FEATURE_KEYS.CHILD_LOCK]: 'Child lock',
    [FEATURE_KEYS.LIGHTS]: 'Indicator lights',
  },
  fr: {
    [FEATURE_KEYS.POWER]: 'Marche / arrêt',
    [FEATURE_KEYS.MODE]: 'Mode',
    [FEATURE_KEYS.SPEED]: 'Vitesse du ventilateur (0-5)',
    [FEATURE_KEYS.POLLUTION]: 'Niveau de pollution (1-4)',
    [FEATURE_KEYS.PM25]: 'PM2.5',
    [FEATURE_KEYS.PM10]: 'PM10',
    [FEATURE_KEYS.ODOR]: "Niveau d'odeurs (1-4)",
    [FEATURE_KEYS.LIGHT]: 'Pièce éclairée',
    [FEATURE_KEYS.FILTER_LIFE]: 'Durée de vie du filtre',
    [FEATURE_KEYS.FILTER_REPLACEMENT]: 'Filtre à remplacer',
    [FEATURE_KEYS.FILTER_CLEANING]: 'Pré-filtre à nettoyer',
    [FEATURE_KEYS.IONIZER]: 'Ioniseur',
    [FEATURE_KEYS.CHILD_LOCK]: 'Sécurité enfant',
    [FEATURE_KEYS.LIGHTS]: 'Voyants',
  },
  de: {
    [FEATURE_KEYS.POWER]: 'Ein/Aus',
    [FEATURE_KEYS.MODE]: 'Modus',
    [FEATURE_KEYS.SPEED]: 'Lüfterstufe (0-5)',
    [FEATURE_KEYS.POLLUTION]: 'Verschmutzungsgrad (1-4)',
    [FEATURE_KEYS.PM25]: 'PM2.5',
    [FEATURE_KEYS.PM10]: 'PM10',
    [FEATURE_KEYS.ODOR]: 'Geruchsstufe (1-4)',
    [FEATURE_KEYS.LIGHT]: 'Raum hell',
    [FEATURE_KEYS.FILTER_LIFE]: 'Filterlebensdauer',
    [FEATURE_KEYS.FILTER_REPLACEMENT]: 'Filter wechseln',
    [FEATURE_KEYS.FILTER_CLEANING]: 'Vorfilter reinigen',
    [FEATURE_KEYS.IONIZER]: 'Ionisator',
    [FEATURE_KEYS.CHILD_LOCK]: 'Kindersicherung',
    [FEATURE_KEYS.LIGHTS]: 'Anzeigeleuchten',
  },
  es: {
    [FEATURE_KEYS.POWER]: 'Encendido',
    [FEATURE_KEYS.MODE]: 'Modo',
    [FEATURE_KEYS.SPEED]: 'Velocidad del ventilador (0-5)',
    [FEATURE_KEYS.POLLUTION]: 'Nivel de contaminación (1-4)',
    [FEATURE_KEYS.PM25]: 'PM2.5',
    [FEATURE_KEYS.PM10]: 'PM10',
    [FEATURE_KEYS.ODOR]: 'Nivel de olores (1-4)',
    [FEATURE_KEYS.LIGHT]: 'Habitación iluminada',
    [FEATURE_KEYS.FILTER_LIFE]: 'Vida útil del filtro',
    [FEATURE_KEYS.FILTER_REPLACEMENT]: 'Filtro por cambiar',
    [FEATURE_KEYS.FILTER_CLEANING]: 'Prefiltro por limpiar',
    [FEATURE_KEYS.IONIZER]: 'Ionizador',
    [FEATURE_KEYS.CHILD_LOCK]: 'Bloqueo infantil',
    [FEATURE_KEYS.LIGHTS]: 'Luces indicadoras',
  },
};

// Labels of the mode and indicator light lists.
export const OPTION_LABELS = {
  en: { auto: 'Auto', manual: 'Manual', pollen: 'Pollen', off: 'Off', on: 'On' },
  fr: { auto: 'Auto', manual: 'Manuel', pollen: 'Pollen', off: 'Éteint', on: 'Allumé' },
  de: { auto: 'Automatik', manual: 'Manuell', pollen: 'Pollen', off: 'Aus', on: 'An' },
  es: { auto: 'Automático', manual: 'Manual', pollen: 'Polen', off: 'Apagado', on: 'Encendido' },
};

export const namesFor = (language) => NAMES[language] ?? NAMES.en;
export const optionLabel = (key, language) => (OPTION_LABELS[language] ?? OPTION_LABELS.en)[key];

/** External ids of the Gladys device of a purifier. */
export const deviceIds = (gladys, deviceId) => gladys.externalIds(DEVICE_TYPE, deviceId);

/**
 * The permanent id of a purifier: its MAC address (12 hexadecimal digits), or
 * the device id of the app ("abcdef1234_123...") when the MAC is missing.
 * @param {object} info answer to command 255
 */
export function deviceIdOf(info) {
  const mac = String(info?.mac ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  if (mac.length === 12) {
    return mac;
  }
  const name = String(info?.name ?? '')
    .toLowerCase()
    .replace(/[^0-9a-z_]/g, '');
  return name.length >= 6 ? name : null;
}

export const modelName = (state) => MODELS[state?.model] ?? 'Rabbit Air';

/** "Rabbit Air A3". */
export const deviceName = (state) =>
  MODELS[state?.model] ? `Rabbit Air ${MODELS[state.model]}` : 'Rabbit Air';

/** The modes a model takes: the pollen mode is a MinusA2 one (as in Home Assistant). */
export function modesOf(state) {
  return state?.model === MODEL_IDS.MINUS_A2 ? ['auto', 'manual', 'pollen'] : ['auto', 'manual'];
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const MODE_NAMES = Object.fromEntries(Object.entries(MODES).map(([name, value]) => [value, name]));
const LIGHT_NAMES = Object.fromEntries(
  Object.entries(LIGHTS).map(([name, value]) => [value, name]),
);

/**
 * The readings of a state, in Gladys terms. Only what the state carries.
 * @param {object} state answer to command 4
 */
export function readingsOf(state) {
  const readings = {};
  if (typeof state.power === 'boolean') {
    readings.power = state.power;
  }
  if (MODE_NAMES[state.mode]) {
    readings.mode = MODE_NAMES[state.mode];
  }
  if (isNumber(state.speed) && state.speed >= 0 && state.speed <= 5) {
    readings.speed = state.speed;
  }
  if (isNumber(state.quality)) {
    // The library shifts the BioGS scale by one. Rabbit Air's quality runs
    // from 1 (poor, red light) to 4 (very good, blue light); published the
    // other way round, as a pollution level, so that "above 2" means bad air.
    const quality = state.model === MODEL_IDS.BIOGS ? state.quality - 1 : state.quality;
    readings.pollution = Math.min(4, Math.max(1, 5 - quality));
  }
  // The A3 reports three particle sizes, PM1.0, PM2.5 and PM10, in µg/m³.
  if (Array.isArray(state.pm_sensor) && state.pm_sensor.length >= 3) {
    if (isNumber(state.pm_sensor[1])) {
      readings.pm25 = state.pm_sensor[1];
    }
    if (isNumber(state.pm_sensor[2])) {
      readings.pm10 = state.pm_sensor[2];
    }
  }
  // 0 is the preheating of the gas sensor: no reading yet.
  if (isNumber(state.gas) && state.gas >= 1 && state.gas <= 4) {
    readings.odor = state.gas;
  }
  if (typeof state.light_sensor === 'boolean') {
    readings.light = state.light_sensor;
  }
  if (isNumber(state.filter_life) && isNumber(state.filter_timer)) {
    // One is the nominal life, the other the time left, both in minutes (the
    // library's descriptions and its sample answers disagree on which is
    // which): the time left is the smaller one.
    const longest = Math.max(state.filter_life, state.filter_timer);
    const left = Math.max(0, Math.min(state.filter_life, state.filter_timer));
    readings.filterPercent = longest > 0 ? Math.round((left / longest) * 100) : 0;
  }
  for (const [key, name] of [
    ['filter_replacement', 'filterReplacement'],
    ['filter_cleaning', 'filterCleaning'],
    ['ionizer', 'ionizer'],
    ['lock', 'childLock'],
  ]) {
    if (typeof state[key] === 'boolean') {
      readings[name] = state[key];
    }
  }
  if (LIGHT_NAMES[state.all_light_off]) {
    readings.lights = LIGHT_NAMES[state.all_light_off];
  }
  if (isNumber(state.error)) {
    readings.fault = state.error === 0 ? null : (ERRORS[state.error] ?? `error-${state.error}`);
  }
  return readings;
}

const withOrder = (options) => options.map((option, index) => ({ ...option, sort_order: index }));
const binary = (key, category, type, extra = {}) => ({
  key,
  category,
  type,
  min: 0,
  max: 1,
  history: true,
  ...extra,
});

/**
 * Feature specs of a purifier, in publication order.
 * @param {object} state the last state (command 4)
 * @param {string} language
 */
export function featureSpecs(state, language) {
  const names = namesFor(language);
  const readings = readingsOf(state);
  const has = (name) => readings[name] !== undefined;
  const specs = [binary(FEATURE_KEYS.POWER, CATEGORIES.SWITCH, TYPES.SWITCH.BINARY)];
  specs.push({
    key: FEATURE_KEYS.MODE,
    category: CATEGORIES.TEXT,
    type: TYPES.TEXT.SELECT,
    min: 0,
    max: 0,
    history: false,
    supported_options: withOrder(
      modesOf(state).map((mode) => ({ value: mode, label: optionLabel(mode, language) })),
    ),
  });
  if (has('speed')) {
    specs.push({
      key: FEATURE_KEYS.SPEED,
      category: CATEGORIES.FAN,
      type: TYPES.FAN.SPEED,
      min: SPEEDS.SUPER_SILENT,
      max: SPEEDS.TURBO,
      history: true,
    });
  }
  if (has('pollution')) {
    // A 1-4 level: the air quality category would color it on the 0-500 AQI
    // scale (always green).
    specs.push({
      key: FEATURE_KEYS.POLLUTION,
      category: CATEGORIES.COUNTER_SENSOR,
      type: TYPES.SENSOR.INTEGER,
      min: 1,
      max: 4,
      read_only: true,
      history: true,
    });
  }
  for (const [name, key, category] of [
    ['pm25', FEATURE_KEYS.PM25, CATEGORIES.PM25_SENSOR],
    ['pm10', FEATURE_KEYS.PM10, CATEGORIES.PM10_SENSOR],
  ]) {
    if (has(name)) {
      specs.push({
        key,
        category,
        type: TYPES.SENSOR.DECIMAL,
        unit: UNITS.MICROGRAM_PER_CUBIC_METER,
        min: 0,
        max: 1000,
        read_only: true,
        history: true,
      });
    }
  }
  // The A3 reports 0 while its gas sensor preheats: the feature exists anyway.
  if (has('odor') || typeof state.gas === 'number') {
    specs.push({
      key: FEATURE_KEYS.ODOR,
      category: CATEGORIES.COUNTER_SENSOR,
      type: TYPES.SENSOR.INTEGER,
      min: 1,
      max: 4,
      read_only: true,
      history: true,
    });
  }
  if (has('light')) {
    // light-sensor/binary has no label in the Gladys front: input/binary.
    specs.push(
      binary(FEATURE_KEYS.LIGHT, CATEGORIES.INPUT, TYPES.INPUT.BINARY, { read_only: true }),
    );
  }
  if (has('filterPercent')) {
    specs.push({
      key: FEATURE_KEYS.FILTER_LIFE,
      category: CATEGORIES.HEPA_FILTER_MONITORING,
      type: TYPES.FILTER_MONITORING.FILTER_LIFE_REMAINING,
      unit: UNITS.PERCENT,
      min: 0,
      max: 100,
      read_only: true,
      history: true,
    });
  }
  if (has('filterReplacement')) {
    specs.push(
      binary(FEATURE_KEYS.FILTER_REPLACEMENT, CATEGORIES.INPUT, TYPES.INPUT.BINARY, {
        read_only: true,
      }),
    );
  }
  if (has('filterCleaning')) {
    specs.push(
      binary(FEATURE_KEYS.FILTER_CLEANING, CATEGORIES.INPUT, TYPES.INPUT.BINARY, {
        read_only: true,
      }),
    );
  }
  if (has('ionizer')) {
    specs.push(binary(FEATURE_KEYS.IONIZER, CATEGORIES.SWITCH, TYPES.SWITCH.BINARY));
  }
  if (has('childLock')) {
    specs.push(binary(FEATURE_KEYS.CHILD_LOCK, CATEGORIES.CHILD_LOCK, TYPES.CHILD_LOCK.BINARY));
  }
  if (has('lights')) {
    specs.push({
      key: FEATURE_KEYS.LIGHTS,
      category: CATEGORIES.TEXT,
      type: TYPES.TEXT.SELECT,
      min: 0,
      max: 0,
      history: false,
      supported_options: withOrder(
        Object.keys(LIGHTS).map((value) => ({ value, label: optionLabel(value, language) })),
      ),
    });
  }
  return specs.map((spec) => ({ ...spec, name: names[spec.key] }));
}

/** Discovery payload of one purifier. */
export function buildDevice(gladys, record, language) {
  const ids = deviceIds(gladys, record.deviceId);
  const params = [{ name: 'IP_ADDRESS', value: record.host }];
  if (record.firmware) {
    params.push({ name: 'FIRMWARE', value: record.firmware });
  }
  return {
    name: deviceName(record.state),
    external_id: ids.device,
    model: modelName(record.state),
    // The container reads every purifier itself: the Gladys scheduler does
    // not poll external devices reliably (Gladys#3198).
    should_poll: false,
    params,
    features: featureSpecs(record.state, language).map((spec) => {
      const feature = {
        name: spec.name,
        external_id: ids.feature(spec.key),
        category: spec.category,
        type: spec.type,
        min: spec.min,
        max: spec.max,
        read_only: spec.read_only === true,
        has_feedback: true,
        keep_history: spec.history,
      };
      if (spec.unit) {
        feature.unit = spec.unit;
      }
      if (spec.supported_options) {
        feature.supported_options = spec.supported_options;
      }
      return feature;
    }),
  };
}

/**
 * Feature values of a purifier, by feature key: numbers, or `{ text }` for the
 * lists. Only what the last state told.
 */
export function deviceValues(state) {
  const readings = readingsOf(state);
  const bit = (value) => (value ? 1 : 0);
  const values = {};
  const set = (key, value) => {
    if (value !== undefined) {
      values[key] = value;
    }
  };
  set(FEATURE_KEYS.POWER, readings.power === undefined ? undefined : bit(readings.power));
  set(FEATURE_KEYS.MODE, readings.mode ? { text: readings.mode } : undefined);
  set(FEATURE_KEYS.SPEED, readings.speed);
  set(FEATURE_KEYS.POLLUTION, readings.pollution);
  set(FEATURE_KEYS.PM25, readings.pm25);
  set(FEATURE_KEYS.PM10, readings.pm10);
  set(FEATURE_KEYS.ODOR, readings.odor);
  set(FEATURE_KEYS.FILTER_LIFE, readings.filterPercent);
  for (const [key, name] of [
    [FEATURE_KEYS.LIGHT, 'light'],
    [FEATURE_KEYS.FILTER_REPLACEMENT, 'filterReplacement'],
    [FEATURE_KEYS.FILTER_CLEANING, 'filterCleaning'],
    [FEATURE_KEYS.IONIZER, 'ionizer'],
    [FEATURE_KEYS.CHILD_LOCK, 'childLock'],
  ]) {
    set(key, readings[name] === undefined ? undefined : bit(readings[name]));
  }
  set(FEATURE_KEYS.LIGHTS, readings.lights ? { text: readings.lights } : undefined);
  return values;
}

export class UnsupportedError extends Error {}

/**
 * The settings to send for a Gladys command (command 4 `data`).
 * @param {object} state the last state of the purifier
 * @param {string} key feature key
 * @param {number|string} value
 * @throws {UnsupportedError} for a feature or a value the purifier does not take
 */
export function commandFor(state, key, value) {
  const on = Number(value) > 0;
  switch (key) {
    case FEATURE_KEYS.POWER:
      return { power: on };
    case FEATURE_KEYS.MODE: {
      const mode = String(value);
      if (!modesOf(state).includes(mode)) {
        throw new UnsupportedError(`Mode "${mode}" is not one of this purifier`);
      }
      return { power: true, mode: MODES[mode] };
    }
    case FEATURE_KEYS.SPEED: {
      const number = Math.round(Number(value));
      if (!Number.isFinite(number)) {
        throw new UnsupportedError(`Fan speed "${value}" is not a number`);
      }
      // A fixed speed is the manual mode; 0 (super silent) belongs to the auto
      // mode and cannot be set: the closest one is silent.
      const speed = Math.min(SPEEDS.TURBO, Math.max(SPEEDS.SILENT, number));
      return { power: true, mode: MODES.manual, speed };
    }
    case FEATURE_KEYS.IONIZER:
      return { ionizer: on };
    case FEATURE_KEYS.CHILD_LOCK:
      return { lock: on };
    case FEATURE_KEYS.LIGHTS: {
      const lights = String(value);
      if (!(lights in LIGHTS)) {
        throw new UnsupportedError(`Indicator lights "${lights}" is not off, on or auto`);
      }
      return { all_light_off: LIGHTS[lights] };
    }
    default:
      throw new UnsupportedError(`Feature "${key}" cannot be set`);
  }
}

/** The state after a command, until the next read tells better. */
export function applyCommand(state, data) {
  return { ...state, ...data };
}
