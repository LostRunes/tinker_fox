# Publishing Tinker Fox on the Microsoft Store

Everything for the submission is in this folder:

| File / folder | What it is |
|---|---|
| `TinkerFox_0.1.0.0_x64.msix` | The app package to upload (x64, unsigned: the Store signs it). |
| `Rebuild with my identity.ps1` | Repacks the MSIX with your Partner Center identity (step 2). |
| `Store listing.md` | Description, features, keywords, category, release notes, system requirements. |
| `Privacy policy.md`, `privacy-policy-site\` | The privacy policy; the site is pushed to github.com/LostRunes/tinkerfox-priv-policy (GitHub Pages URL: https://lostrunes.github.io/tinkerfox-priv-policy/). |
| `Screenshots\` | 1920×1080 screenshots, in upload order. |
| `StoreListingLogos\` | 1:1 box art (1080 and 300), 2:3 poster art, 16:9 hero art. |
| `build\stage\` | The unpacked package contents (used by the rebuild script; not uploaded). |

The package is large (~670 MB to upload, ~2.3 GB installed) because it carries the compilers: arduino-cli with the AVR, RP2040 and MCUdude cores and the bundled Arduino libraries, Zig (WebAssembly boards), SDCC (8051/STM8) and the Python runtime. Users can compile and simulate offline.

## 1. Reserve the name

Partner Center → Apps and games → **New product → MSIX or PWA app** → reserve **Tinker Fox** (or your chosen name).

## 2. Put your identity into the package

Done: `TinkerFox_0.1.0.0_x64.msix` is built with your identity (AbinashMohanty.TinkerFox, CN=DEC1B337-0FF8-47BA-AE6D-51B563D43722, Abinash Mohanty). Repeat this step only for a new version or identity.

1. Partner Center → your app → **Product management → Product identity**. Copy:
   - `Package/Identity/Name` (e.g. `12345YourName.TinkerFox`)
   - `Package/Identity/Publisher` (e.g. `CN=ABCDEF12-…`)
   - `Package/Properties/PublisherDisplayName`
2. In PowerShell in this folder:
   ```powershell
   .\"Rebuild with my identity.ps1" -IdentityName "<Name>" -Publisher "<CN=…>" -PublisherDisplayName "<Display name>"
   ```
   It rewrites `AppxManifest.xml` and repacks `TinkerFox_0.1.0.0_x64.msix` (a few minutes). Needs the Windows SDK (already installed here) and the project folder at `C:\tinker_fox`.
   If PowerShell blocks the script: `Set-ExecutionPolicy -Scope Process Bypass` first.

For later versions, raise `-Version` (e.g. `0.1.1.0`; the last number must stay 0) and run `scripts\msix\package-msix.ps1` with the same identity values; without `-SkipBuild` it also rebuilds the app.

## 3. Create the submission

**Pricing and availability** — your choice (e.g. Free, all markets).

**Properties**
- Category: *Developer tools* (or *Education*).
- Privacy policy URL: https://lostrunes.github.io/tinkerfox-priv-policy/ (after enabling GitHub Pages on that repo: Settings → Pages → Deploy from branch `main`, folder `/ (root)`).
- Support contact: abinash.mohanty.contact@gmail.com
- System requirements → Minimum: Memory 4 GB, recommended 8 GB; disk ~4 GB; architecture x64.
- Product declarations: leave "This app has been tested to meet accessibility guidelines" unchecked unless you've done so.

**Age ratings** (IARC questionnaire) — the app has no violence, sexual content, gambling, user-to-user communication, user-generated content sharing, location sharing or purchases. Answer *No* to those; the result should be 3+/Everyone. When asked whether the app accesses the internet / is a browser: it is not a browser; network use is limited to the user's own simulated programs.

**Packages** — upload `TinkerFox_0.1.0.0_x64.msix` (after step 2). Device family: Desktop.

**Store listings** — paste from `Store listing.md`; upload `Screenshots\` and the logos.

**Submission options → Restricted capabilities** — the package declares `runFullTrust` (all packaged desktop apps do). Justification to paste:

> Tinker Fox is a desktop (Win32) application packaged as MSIX. To compile the user's circuit code it runs bundled toolchains (arduino-cli with GCC, Zig and SDCC) as child processes on the user's PC, and it hosts its UI in WebView2. This requires the full-trust desktop runtime; the app does not elevate, install drivers or services, or modify system settings.

**Notes for certification** (optional):

> No sign-in is needed. To test: Examples → "Arduino PWM through an RC filter" → Start simulation; the Serial Monitor shows values and the scope shows the waveform. The first compile of a board family takes 10–60 s; later ones are cached.

Then **Submit to the Store**. Certification usually takes 1–3 business days.

## Optional: install the package on this PC before submitting

The Store signs packages itself, but a local install needs a signature this PC trusts:

```powershell
.\..\..\scripts\msix\package-msix.ps1 -SkipBuild -SkipStage -OutDir . -TestSign -IdentityName "<Name>" -Publisher "<CN=…>" -PublisherDisplayName "<Display name>"
# Trust the test certificate (an administrator PowerShell):
Import-Certificate -FilePath .\build\TinkerFox-test.cer -CertStoreLocation Cert:\LocalMachine\TrustedPeople
Add-AppxPackage .\TinkerFox_0.1.0.0_x64_test-signed.msix
```

Remove it afterwards with `Get-AppxPackage *TinkerFox* | Remove-AppxPackage` before installing the Store version.

## What was checked

- The app finds its compilers next to its own executable and writes nothing there (its arduino-cli settings and build files go to the temp folder), as a Store install requires.
- An end-to-end run of the packaged files with the tools folder made read-only: an Uno sketch, an STM8 C program, a Raspberry Pi Pico sketch, an ESP32 web server reached from the PC, a Raspberry Pi Python program, and saving/opening a project.
- Every file path in the package is at most 175 characters, so the full install path (C:\Program Files\WindowsApps\<package>\…) stays under Windows' 260-character limit. Chip bootloader images, library examples and the unused RISC-V toolchain are left out for that reason.
