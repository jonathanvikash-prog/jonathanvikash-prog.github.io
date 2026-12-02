# jonathanvikash-prog.github.io

Jonathan Bernard – Mechatronics Engineering Portfolio

Live site: https://jonathanvikash-prog.github.io/

## Concept: two zones, one HUD

The page has two zones that share one design language (blueprint grid,
`SYS.xx` / `SEC.xx` kickers, corner brackets, chamfered panels, mono
telemetry). Only the accent changes: amber for hardware, green for
cyberspace. The header accent follows whichever zone is on screen, and
animated "context switch" bands mark the way in and out.

**Mechatronics zone (amber)**

| Section | Built as |
| --- | --- |
| Hero | A live 3D secured factory cell: conveyor, vision gantry and a 4-axis arm sort humanoid robots, quad drones and ordnance into three bays. Around the cell is an OT network in Purdue zones (L1 PLC cabinets, L2 HMI + SCADA + network sensor, L3 historian/core switch + OT firewall) with live cable traffic, internet attacks blocked at the firewall and HMI→PLC anomalies flagged and contained (simulated) |
| About | A blueprint datasheet, with a "target lock" on the portrait |
| Education | A linear axis: the carriage moves from HND toward BEng as you scroll |
| Projects | An inspection line: on wide screens the projects ride a conveyor sideways |
| Skills | Three IC chips on a schematic, one pin per skill |
| Contact | A push-button control panel under a hazard band |

**Cyberspace zone (green)**

| Section | Built as |
| --- | --- |
| Network map | A dot-matrix world map (sticky on desktop) linking Innovar to Fortinet, Nozomi Networks, MathWorks and LJMU, with simulated threat pings and an event log |
| Experience | A terminal session |
| Certifications | Access badges. Hovering one lights up its issuer on the map |

## Files

| File | What it holds |
| --- | --- |
| `index.html` | All page content |
| `style.css` | Design tokens at the top (colours, type, spacing), then one block per section |
| `script.js` | Interactions: navigation, reveals, conveyor, lightbox, cursor, copy email |
| `scene.js` | The 3D hero: a small canvas renderer, arm inverse kinematics and the sorting simulation |
| `fonts/` | Self-hosted Archivo variable font (SIL Open Font License, see `fonts/OFL.txt`) |
| `images/thumbs/` | Small 320px copies of the project photos, used for the filmstrips |
| `images/`, `CV.pdf`, `Final transcript.pdf` | Photos, certificates and documents |

No libraries and no build step: GitHub Pages serves the files as they are.

## Editing

**Add a project.** Copy one `<article class="project">` block in `index.html`, then:

1. Give it unique ids: the article `id`, the `aria-labelledby` value with its heading `id`, and the `aria-controls` value with its matching `id="more-…"`.
2. Set the first photo on `.frame-img`, plus the `1 / N` count and the size in `.frame-meta`.
3. Add one `<li>` with a `.thumb` button per photo. `data-src`, `data-alt`, `data-w` and `data-h` describe the full photo; the `<img>` inside points at a small copy in `images/thumbs/` (any image about 320px wide works).
4. Add a button for it to `.line-index` (the station list under the conveyor).

**Add a certification.** Copy one `<li class="cert badge">` block, then update the image, `data-caption`, text and `badge-id`. Set `data-node` to the issuer's map node.

**Change the network map.** Nodes live in `MAP_NODES` in `script.js` (longitude/latitude, label, tone: `home`, `org` or `edu`). Arcs are drawn automatically. Any element with a matching `data-node` lights up its node on hover or focus. Add a matching button to `.netmap-legend` for keyboard users.

**Change the hero cell.** In `scene.js`, `BAYS` sets the staging bays (position, slots, colour) and `KINDS` the products and which bay each goes to. The OT network lives under "OT network": `ZONES` (floor zones), `TAGS` (device labels), `LINKS` (cable runs), and `net.threatIn` / `net.anomalyIn` in the simulation set how often attacks and anomalies happen.

**Change colours.** Edit the tokens at the top of `style.css`. `--signal` is the hardware amber, `--cyber` the cyberspace green and `--vision` the camera cyan. `--humanoid`, `--drone` and `--weapon` colour the bays and the hero HUD.

**Motion and accessibility.** Visitors who ask their device for reduced motion get a still version: a static scene, no conveyor pinning and no reveals. All content stays in normal reading order for keyboards and screen readers.
