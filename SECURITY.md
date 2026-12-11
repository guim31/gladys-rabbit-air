# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Network**: it talks to the purifiers at the IP addresses entered in the configuration, over UDP port 9009,
  on the local network only. It opens no listening port reachable from outside the container and calls no
  cloud service.
- **Secrets**: the access token of each purifier is a `secret` field of the Gladys configuration. It is the
  AES key of the protocol: it never leaves the container, is never written to `/data` and never logged.
- **Stored in `/data`** (`rabbit-air-state.json`): for each purifier, its IP address, its firmware version,
  its last state, the maintenance alerts already fired and the running boosts. No token.
- **Logs**: no token and no decrypted message, at any level.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)), the Rabbit Air firmware and the
Rabbit Air cloud services.
