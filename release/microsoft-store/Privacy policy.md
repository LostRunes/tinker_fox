# Tinker Fox Privacy Policy

_Last updated: 22 October 2026_

Tinker Fox is an electronics simulator that runs on your computer. This policy explains what happens to information when you use it.

## Information we collect

None. Tinker Fox has no accounts, no analytics, no advertising and no crash reporting. It does not collect, store or send any personal information to us or to anyone else.

## Your projects

Circuits and code stay on your computer. They are saved only where you choose to save them, and compiled on your computer by the toolchains included with the app.

## Network connections

Tinker Fox connects to the internet only when you ask it to:

- **Simulated boards with Wi-Fi** (for example an ESP32 or a Raspberry Pi Pico W) open the connections your own program makes, such as fetching a web page, talking to an MQTT broker or getting the time from an NTP server. These go directly from your computer to the servers your program names. A web server running on a simulated board can be opened from your own computer at a local address (127.0.0.1).
- **Optional Python packages.** When a Raspberry Pi program imports a package that isn't built in (such as numpy), Tinker Fox downloads it once from the Pyodide package repository (cdn.jsdelivr.net). That service receives an ordinary web request, as for any download.

Tinker Fox does not send your code, circuits or any other content to us.

## Children

Tinker Fox does not collect information from anyone, including children.

## Changes

If this policy changes, the new version will be published at the same address with a new date.

## Contact

Questions about this policy: abinash.mohanty.contact@gmail.com
