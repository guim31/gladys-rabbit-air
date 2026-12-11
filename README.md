# Rabbit Air for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for **Rabbit Air air purifiers** (MinusA2 second
generation, A3, BioGS 2.0), over their **local encrypted UDP protocol**: no cloud.

> **Developed without the hardware: feedback welcome.** Everything was built from the manufacturer's own
> open-source library and tested against a simulated purifier that speaks the same encrypted protocol
> (`test/helpers/fakeRabbit.js`). Please report what your purifier does in the
> [issues](https://github.com/guim31/gladys-rabbit-air/issues).
>
> Not affiliated with, endorsed by or connected to Rabbit Air. Rabbit Air, MinusA2 and A3 are trademarks of
> their owner.

## Features

One Gladys device per purifier (up to three), with only what its model reports:

- **Controls**: power, mode (auto, manual, pollen on the MinusA2), fan speed (1 silent to 5 turbo), ionizer,
  child lock (A3), indicator lights (off, on, auto).
- **Air quality**: pollution level (the air quality light, 1 to 4), PM2.5 and PM10 in µg/m³ (A3), odor level
  (A3), light sensor.
- **Maintenance**: filter life in %, filter to replace, pre-filter to clean (A3).
- **Scene trigger** _Purifier maintenance needed_: once per item (filter to replace, pre-filter to clean,
  fault), with a ready-made message, re-armed when done.
- **Scene action** _Boost the purifier_: turbo for N minutes, then back to the previous mode and speed (or
  off).
- **Dashboard widget**: air quality on the Rabbit Air scale, mode and speed, filter, boost, one-tap Auto and
  Silent; each button can be hidden.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys Assistant **5.1.0** or later.
- A Wi-Fi Rabbit Air purifier set up in the Rabbit Air app, on the same network as Gladys, with a fixed IP
  address, and its **access token** (in the app: open the purifier, tap _Edit_, then tap _Serial Number_
  several times). The first-generation MinusA2 is not supported.

## Installation

In Gladys: **Integrations → Install from GitHub**, `https://github.com/guim31/gladys-rabbit-air` (or install it
from the store once listed). Then, in its **Configuration** tab, enter the IP address and the access token of
each purifier, save, and add the devices from the **Discovery** tab. Full guide: [English](docs/en.md),
[Français](docs/fr.md), [Deutsch](docs/de.md), [Español](docs/es.md).

## How it works

- `src/rabbit/protocol.js`: one JSON message per UDP datagram, AES-128-CBC with the access token as key and a
  random IV appended, as in python-rabbitair; checked byte for byte against datagrams produced by the library.
- `src/rabbit/client.js`: one request at a time, 2 s timeout, three tries; the device clock is asked once
  (command 9) and every request carries its timestamp.
- `src/devices.js`: from a state to Gladys features, and from a Gladys command to protocol settings.
- `src/hub.js`: reading timer, Gladys states (deduplicated, heartbeat), unreachable detection, maintenance
  trigger, boost.

The Gladys sandbox runs integrations on a Docker bridge: no broadcast or mDNS, but unicast UDP to a LAN
address goes through. Hence the IP addresses in the configuration. Gladys never polls the devices
(`should_poll: false`, see GladysAssistant/Gladys#3198): the container reads them itself. The purifier does
not push its changes; one small request per purifier and per read (30 s by default) stays on the LAN.

## Checked, and what was not

Checked here: the unit and end-to-end tests (`npm test`) against the SDK's fake Gladys and a fake purifier;
the encryption against python-rabbitair's own code; the Docker image, locked down like the Gladys sandbox,
reading `tools/fake-rabbit.mjs` over real UDP.

Not checked: a real purifier and a real Gladys instance. How a real purifier reacts to a wrong token (silence
or an answer) is not documented: both cases are handled.

## Limitations

- Local only, three purifiers at most; no automatic discovery (mDNS does not reach the sandbox).
- Not exposed: sensitivity, mood light, timers and schedules, buzzer.
- A change made on the purifier shows up at the next read.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
node tools/fake-rabbit.mjs a3 9009   # a fake purifier on UDP 9009 (token 0123456789abcdef…)
```

Releases go through **Actions → Release** (see `CLAUDE.md`).

## Credits

- [python-rabbitair](https://github.com/rabbit-air/python-rabbitair) by Rabbit Air (Apache-2.0): the protocol,
  and the sample answers used as fixtures.
- The Home Assistant [`rabbitair`](https://www.home-assistant.io/integrations/rabbitair/) integration
  (Apache-2.0), which uses it.
- Cover: the Rabbit Air logo, from [rabbitair.com](https://www.rabbitair.com/), used to identify the
  supported devices.

## License

[Apache-2.0](LICENSE)
