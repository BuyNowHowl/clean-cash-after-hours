# Clean Cash // After Hours

A complete, playable first-person money-cleaning game for the browser, inspired by *Cash Cleaner Simulator*.
You work the night shift in a dim backroom: open sealed cash bags, scan bundles under a UV lamp, wash off grime, sort clean notes into the right trays, strap the bundles and drop the exact contract mix into the delivery chute before the shift timer runs out.

Built with **TypeScript + Vite + Three.js**. There are **zero external runtime assets** — every banknote, label, sign, texture, material, sound and piece of UI is generated deterministically in code.

---

## Quick start

Requirements: Node.js 18+ (20 LTS recommended) and npm.

```bash
npm install
npm run dev
```

Open **http://127.0.0.1:5173** and click **CLOCK IN** (or press `Enter`).

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173` |
| `npm run build` | Type-checks (`tsc --noEmit`) and writes the production bundle to `dist/` |
| `npm run preview` | Serves the production build on `127.0.0.1:4173` |
| `npm run typecheck` | TypeScript check only |

`vite.config.ts` uses `base: './'`, so the `dist/` folder can be hosted from any sub-path or static file server.

---

## The shift loop

1. **Open bags** — sealed cash bags sit on the Supply Cart (back-left). Interacting with the cart opens the next bag and spills 1–2 bundles onto the Intake mat spots on the left side of the sorting table. When the cart is empty during an active contract, interacting with it calls in a resupply.
2. **Inspect** — turn on the UV lamp (`U`, middle mouse, or a quick right-click tap). While the lamp is on, every note on the table is scanned. Counterfeit ink and dye stains light up violet; clean and dirty notes are both flagged as inspected.
3. **Wash** — grimy bundles go to the **Wash Station** (back-left). A wash cycle cleans real notes; counterfeit or dye-stained notes are flagged and returned so you can destroy them.
4. **Sort** — clean, inspected notes go into their matching tray on the table: 9 trays cover **USD / EUR / PLN × 3 denominations** (USD & EUR: 20 / 50 / 100; PLN: 50 / 100 / 200). Trays hold up to 600 notes.
5. **Strap** — pick up a sorted tray stack and take it to the **Counter / Strapper** (back-right). It verifies the stack is clean and uniform, then bands it. Anything suspicious is rejected with a buzzer and returned.
6. **Deliver** — drop banded bundles into the **Delivery Chute** (right wall). The chute only accepts bundles that match the active contract's currency, denomination, condition and remaining count. Fill the contract to get paid.
7. **Get paid** — payout + speed bonus + reputation. A short result card appears, and after a brief pause the next contract rolls in with a fresh set of bags. Let a shift timer expire and you lose reputation instead.

**Shredder** (right side of the table): destroys fakes, dye-stained notes, dirty notes you don't want and stray rejects. Fed clean notes count as waste, so keep fakes out of the trays.

### Notes and hazards

- **Clean** — passes the strapper and chute.
- **Dirty / grimy** — must be washed before it can be sorted or strapped.
- **Counterfeit** — revealed by UV (or by washing); must be shredded.
- **Marked / dye-stained** — revealed by UV (or by washing); must be shredded.

---

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse (pointer lock) | Look around |
| Arrow keys | Look around when pointer lock is unavailable |
| `Shift` | Sprint |
| `Space` | Jump |
| `E` / Left mouse | Interact with the highlighted target |
| Right mouse **tap** | Toggle UV lamp |
| Middle mouse | Toggle UV lamp |
| Right mouse **hold** | Inspect held bundle: move the mouse to rotate, release to lower |
| `Q` | Split: peel notes from the held stack into the matching tray you're aiming at, or split a loose stack onto the Inspection Pad. With empty hands, cycles the peel step (1 / 5 / 10). Mouse wheel also changes the peel step while holding |
| `R` | Rotate the held bundle 90° |
| `G` | Set the held bundle down on the Inspection Pad |
| `U` | Toggle UV lamp |
| `F` | Toggle Station Focus camera on the station you're looking at (or the table); `F` / `Esc` steps back |
| `Tab` / `Esc` | Pause and open the contract board |
| `F3` | Toggle the debug overlay (FPS, draw calls, entity counts, contract state) |
| `H` | Pause / help |

On the title and pause screens mouse input is captured with the Pointer Lock API. If pointer lock is blocked by the browser or an embedding iframe, the game shows a short notice and falls back to arrow-key look automatically.

---

## Stations

| Station | Location | Purpose |
| --- | --- | --- |
| Supply Cart | Back-left | Opens sealed bags onto the Intake mat; resupplies when empty |
| Intake mat | Table left | 6 staging spots for freshly opened bundles |
| Inspection Pad | Table right | 6 spots for split loose stacks and staged bundles |
| Sorting trays | Table centre | 3×3 grid, one currency/denomination per tray |
| UV lamp | Above the table | Toggles violet light; reveals fakes, dye and grime |
| Wash Station | Back-left corner | Rinses dirty notes, flags fakes |
| Counter / Strapper | Back-right corner | Verifies and bands clean tray stacks / loose stacks |
| Shredder | Right of table | Destroys fakes, dye-stained notes and rejects |
| Delivery Chute | Right wall | Accepts the exact contract mix |
| Contract Board | Back wall / pause screen | Active contract, payout, speed bonus and upcoming offers |

---

## Contracts and economy

- Eight contract templates are chained in a fixed rotation: **Weekend Float** (Harbor Grill, USD 100 × 50), **Midnight Espresso** (Café Nord, EUR 50), **Vistula Handoff** (Praga Kiosk, PLN), **Cab Stand Roll**, **Exchange Window**, **Night Market Drop**, **Two-Currency Rush** and **Continental Cleanup**.
- After the eighth contract the cycle repeats with scaled quantities, timers and rewards, so the shift can go on indefinitely.
- Every contract supplies more than enough valid notes plus extra and deliberate hazards (counterfeit, dye-stained and grimy bundles).
- Payout = contract base + time bonus scaled by remaining time + reputation. Failing a contract costs reputation. Reputation maps to ranks (Rookie upward).

---

## Quality presets

Pick a preset on the title screen or in the pause menu. Settings persist in `localStorage` under `clean-cash-after-hours:settings:v1`.

| Preset | Target | DPR cap | Shadows | Note texture | UV overlay |
| --- | --- | --- | --- | --- | --- |
| Low | Integrated GPUs | 1.0 | Off | 512 × 256 | 384 × 192 |
| Medium (default) | MacBooks | 1.5 | 1024 soft | 768 × 384 | 512 × 256 |
| High | Apple Silicon / discrete GPUs | 2.0 | 2048 soft | 1024 × 512 | 640 × 320 |

DPR cap, shadow map size, anisotropy, environment resolution and antialias mode switch immediately. Banknote and overlay texture resolution is baked at startup, so a full reload applies that part (the UI notes this).

---

## Performance and compatibility

- **No per-note physics.** Notes live in compact data structures (`BanknoteBundle`, a capped `LooseBill` stack of 24, `CashBag`, `TraySlot`). The renderer uses shared procedural materials and a small number of reusable meshes per tray/bundle/stack, keeping draw calls in the low hundreds even when the table is full.
- **No heavy post-processing**, no float render targets and no platform-specific extensions. Only core WebGL2 features that Three.js supports on Safari, Chrome, Firefox and Edge.
- **macOS first:** Safari + Chrome/Brave on Apple Silicon and Intel are primary targets; Linux and Windows work identically through the same standards.
- **WebGL context loss** is handled: the shift pauses behind an overlay and the renderer rebuilds GPU resources when the context is restored.
- **Safari audio unlock:** WebAudio is resumed lazily on the first click / key gesture, so the procedural SFX work under Safari's autoplay policy.
- **Window resize and tab visibility** are handled; hiding the tab pauses an active shift.
- All procedural generation is seeded (`mulberry32` / `hashString`), so textures, bag contents and contract offers are deterministic run to run.

---

## Project structure

```
index.html                 Page shell (viewport, HUD, FX layers, menu layer, debug)
vite.config.ts             Vite config (relative base, ports, ES2020 target)
src/
  main.ts                  Boot, settings persistence, mode/pointer-lock flow, main loop, test handle
  styles.css               All HUD, menu, FX and overlay styling
  game/
    state.ts               Data model, constants, tray/spot layouts, helpers, event queue
    contracts.ts           Contract templates, deterministic bag generation, rollover, resupply
    economy.ts             Payouts, time bonus, reputation ranks
    stations.ts            Timed wash / strapper / shredder jobs and completion events
    actions.ts             Interaction, sorting, splitting, strapping, shredding, delivery logic
    controls.ts            First-person controller, pointer lock, collision, RMB tap/hold, focus aim
    textures.ts            Procedural canvases: banknotes, normal/roughness, UV overlays, grime, metal, rubber, concrete, tiles
    signs.ts               Canvas signs, contract board, machine displays, UI labels in 3D
    environment.ts         Room and station geometry, lighting, FOCUS_POSES camera poses
    renderer.ts            Three.js scene, instanced/merged batches, item meshes, camera, FX
    audio.ts               Procedural WebAudio sound engine
    ui.ts                  HUD, title/pause/result/context-lost screens, prompts, hints, toasts
```

### Architecture notes

- **`state.ts` is decoupled from rendering and input.** Contracts, actions and stations mutate plain state and push typed events (`sfx`, `toast`, `fx`, `contract-complete`, `contract-failed`). `main.ts` drains those events and routes them to audio, UI and the renderer.
- **`renderer.ts` only reads state** and owns the camera (first-person orbit + smooth focus transitions + inspect FOV/rotation), hover highlighting, held-item spring, UV light blending and utilises pooled particles for dust, water splashes, jets and paper shreds.
- **`controls.ts` is engine-agnostic**: it exposes position, yaw/pitch, focus aim and a per-frame action callback; the main loop converts that into a `FrameCamera`.
- **`window.__cleanCash`** is exposed for debugging and automated smoke tests (`state`, `mode`, `renderer`, `controls`, `ui`, `audio`, `start()`, `pause()`, `resume()`, `restart()`, `focus(target)`, `exitFocus()`).

---

## Troubleshooting

- **Mouse look doesn't work / cursor is visible:** the page could not acquire pointer lock (common in embedded previews). Use the arrow keys to look around and press `Esc` to pause.
- **No sound:** audio starts after the first click or key press by design (browser autoplay rules). Check the `SOUND` control on the title screen or the pause menu.
- **Low frame rate:** switch to the Low quality preset on the title screen or pause menu. Medium is tuned for MacBook-class GPUs.
- **Port 5173 already in use:** stop the other process or run `npm run preview` against a fresh `npm run build`.
