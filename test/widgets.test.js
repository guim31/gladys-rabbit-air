// -----------------------------------------------------------------------------
// The dashboard widget: content valid for the core (budget, vocabulary), its
// live tile bound to a feature the device really has, its buttons, the
// settings that hide them.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from '../src/hub.js';
import { qualityBand } from '../src/widgets.js';
import { A2, A3, FakeRabbit, createAll, createWorld, deviceExternalId } from './helpers/world.js';

async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.app.stop());
  await createAll(world);
  return world;
}

const content = async (world, settings, language = 'en') => {
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  return ack.data.content;
};
const statusOf = (body) => body.components.find((component) => component.type === 'status');
const buttonsOf = (body) => body.components.filter((component) => component.type === 'button');

test('widget: valid for every model and language, tiles bound to real features', async (t) => {
  const world = await createdWorld(t, {
    devices: [new FakeRabbit(A2, '192.0.2.10'), new FakeRabbit(A3, '192.0.2.11')],
  });
  for (const purifier of world.fake.discoveredDevices) {
    const features = new Set(purifier.features.map((feature) => feature.external_id));
    for (const language of ['en', 'fr', 'de', 'es']) {
      const body = await content(world, { device: purifier.external_id }, language);
      assert.deepEqual(validateWidgetContent(body), [], `${purifier.name} ${language}`);
      for (const component of body.components.filter((c) => c.device_feature)) {
        assert.ok(features.has(component.device_feature), component.device_feature);
      }
      const keys = body.components.filter((c) => c.action).map((c) => c.action.key);
      assert.equal(new Set(keys).size, keys.length, 'action keys are unique');
      for (const item of statusOf(body).items) {
        assert.ok(String(item.value).length <= 40, item.value);
      }
    }
  }
});

test('widget: without a device, or an unknown one, says what to do', async (t) => {
  const world = await createdWorld(t);
  const empty = await content(world, {}, 'fr');
  assert.match(empty.components[0].text, /Choisissez un purificateur/);
  const unknown = await content(world, { device: 'ext:test-integration:purifier:ffff0000' });
  assert.match(unknown.components[0].text, /not known yet/);
});

test('widget: mode, air quality on the Rabbit Air scale, filter', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  a3.state.quality = 1;
  a3.state.filter_timer = 52_560;
  const world = await createdWorld(t, { devices: [a3] });
  const body = await content(world, { device: deviceExternalId(world.gladys, a3) });
  assert.deepEqual(
    statusOf(body).items.map((item) => [item.label, item.value, item.color]),
    [
      ['Mode', 'Manual · speed 4', 'success'],
      ['Air quality', 'Poor', 'danger'],
      ['Filter life', '10 %', 'warning'],
    ],
  );
  assert.equal(qualityBand(1).color, 'success');
  assert.equal(qualityBand(3).color, 'warning');
});

test('widget: what the purifier asks for replaces the filter row', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  a3.state.filter_cleaning = true;
  const world = await createdWorld(t, { devices: [a3] });
  const body = await content(world, { device: deviceExternalId(world.gladys, a3) }, 'fr');
  assert.deepEqual(statusOf(body).items.at(-1).value, 'Pré-filtre à nettoyer');
});

test('widget: preset, boost and power buttons act on the purifier', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const settings = { device: deviceExternalId(world.gladys, a3), boost_minutes: '15' };
  const body = await content(world, settings);
  assert.deepEqual(
    buttonsOf(body).map((button) => button.label),
    ['Auto', 'Silent', 'Boost 15 min', 'Turn off'],
  );

  let ack = await world.fake.widgetAction(
    WIDGET_KEY,
    'preset_2',
    { preset: 'silent' },
    { settings },
  );
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 2, speed: 1 });
  await world.hub.idle();
  const after = await content(world, settings);
  assert.equal(buttonsOf(after).find((c) => c.label === 'Silent').icon, 'check-circle');
  assert.equal(buttonsOf(after).find((c) => c.label === 'Auto').icon, 'play');

  ack = await world.fake.widgetAction(WIDGET_KEY, 'preset_1', { preset: 'auto' }, { settings });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 0 });

  ack = await world.fake.widgetAction(WIDGET_KEY, 'boost', {}, { settings });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(ack.data.message.fr, /Turbo pendant 15 min/);
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 2, speed: 5 });
  const boosting = await content(world, settings);
  assert.ok(statusOf(boosting).items.some((item) => item.label === 'Boost'));

  ack = await world.fake.widgetAction(WIDGET_KEY, 'power', {}, { settings });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(a3.writes.at(-1), { power: false });
  assert.equal(world.hub.boosts.size, 0, 'the user took over: no boost to end');
});

test('widget: every button can be hidden', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const device = deviceExternalId(world.gladys, a3);
  const body = await content(world, { device, hide: ['presets', 'power'] });
  assert.deepEqual(
    buttonsOf(body).map((button) => button.action.key),
    ['boost'],
  );
  const none = await content(world, { device, hide: ['presets', 'boost', 'power'] });
  assert.equal(buttonsOf(none).length, 0);
});

test('widget: a failed action is red, in four languages', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  let ack = await world.fake.widgetAction(WIDGET_KEY, 'power', {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Choisissez/);
  a3.online = false;
  ack = await world.fake.widgetAction(
    WIDGET_KEY,
    'power',
    {},
    { settings: { device: deviceExternalId(world.gladys, a3) } },
  );
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /no responde/);
});

test('widget: the name given in Gladys, refreshed when the device is renamed', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const device = world.gladys.devices[0];
  const refreshes = world.fake.widgetRefreshes.length;
  await world.fake.deviceUpdated({ ...device, name: 'Bedroom' });
  await world.hub.idle();
  assert.ok(world.fake.widgetRefreshes.length > refreshes);
  const body = await content(world, { device: device.external_id });
  assert.match(body.components[0].text, /^Bedroom · 192\.0\.2\.10$/);
});
