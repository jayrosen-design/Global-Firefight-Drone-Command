# Global Firefight - Drone Command

**🚧 Work in Progress - NDIA Hackathon Project 🚧**

[![Gameplay trailer preview, click to watch: a fire front, drones launching, a drop, a night swarm and a fire going out](web/docs/trailer/teaser.webp)](web/docs/trailer/global-firefight-trailer.mp4)

**▶ [Watch the trailer (1:02)](web/docs/trailer/global-firefight-trailer.mp4)** · **[Play it in your browser](https://globalfirefight.vercel.app)** · [How to play (27 seconds)](web/public/media/howto-desktop.mp4) · [Screenshots](#screenshots)

Dual-mode RTS and third-person tactical firefighting simulation driven by live NASA fire data. This repository holds two builds:

- **[Web prototype](#web-prototype-god-eye-fork)** in [`web/`](web/) — Next.js 14 + Three.js / React Three Fiber, playable in the browser (documented below, with screenshots and architecture diagrams).
- **[Unity project](#unity-project-original-hackathon-build)** in [`Assets/`](Assets/) — the original Cesium for Unity hackathon build.

## Web Prototype (God Eye fork)

Dual-mode RTS / third-person tactical firefighting simulation on a live NASA fire globe.
Built with Next.js 14 (App Router), TypeScript, Tailwind, Zustand, Three.js r170 and React Three Fiber.

Three ways to play: the **campaign** (command carriers and drones from the globe, take the stick when you like),
**[Drone Blitz](#drone-blitz)** (one drone, one clock, put out every fire in the area) and
**[Firefighter Blitz](#firefighter-blitz)** (the same rush on foot, with a hose).

The trailer above is scripted play, recorded shot by shot from the running game: `web/scripts/trailer/capture.mjs` flies the drone
through real key presses and steps the game on a virtual clock, so slow software rendering still records smooth 24 fps footage.

### Screenshots

![A retardant drop on the Currowan megafire front](web/docs/screenshots/05-tactical-drop.webp)

| Landing page | Pick a nation and a campaign |
| --- | --- |
| ![Landing page with the trailer and PLAY DEMO button](web/docs/screenshots/20-landing-page.webp) | ![Country select with the drone, carrier, crew and campaigns](web/docs/screenshots/01-campaign-menu.webp) |

| Mission briefing, with that fire's front page | Free play: fire hotspots worldwide |
| --- | --- |
| ![Briefing beside an in-game newspaper about the Camp Fire](web/docs/screenshots/19-mission-briefing.webp) | ![Globe with fires across Africa and Europe](web/docs/screenshots/02-global-rts-freeplay.webp) |

| Sending drones: Black Summer | Split view: globe, drone cam, thermal and carrier feeds |
| --- | --- |
| ![Four sorties leaving a carrier for the New South Wales fires](web/docs/screenshots/03-rts-dispatch.webp) | ![Globe beside three live feeds](web/docs/screenshots/09-split-view-feeds.webp) |

| Flying it yourself: run-in on the Camp Fire | Night swarm over Chongqing |
| --- | --- |
| ![Drone approaching a fire front](web/docs/screenshots/04-tactical-standard.webp) | ![Three drones over burning hills at night](web/docs/screenshots/10-night-swarm.webp) |

| Refilling from the river | Mission debrief |
| --- | --- |
| ![A drone skimming a river to fill its tank](web/docs/screenshots/11-river-scoop.webp) | ![Debrief with an S grade and the money saved](web/docs/screenshots/08-mission-debrief.webp) |

| Thermal (white-hot) | LIDAR point cloud |
| --- | --- |
| ![Thermal view](web/docs/screenshots/06-tactical-ir-white-hot.webp) | ![LIDAR view](web/docs/screenshots/07-tactical-lidar.webp) |

| Drone Blitz: pick a drone and a fire | Drone Blitz: every fire out before the clock |
| --- | --- |
| ![Drone Blitz select screen with a 3D drone on a lit pad](web/docs/screenshots/15-blitz-select.webp) | ![Drone Blitz in flight with a countdown clock](web/docs/screenshots/16-blitz-flight.webp) |

| Firefighter Blitz: pick a firefighter and a fire | Firefighter Blitz: save the house |
| --- | --- |
| ![Firefighter Blitz select screen with a 3D firefighter on a lit pad](web/docs/screenshots/21-firefighter-select.webp) | ![A firefighter hosing a burning wooden house with a porch](web/docs/screenshots/22-firefighter-blitz.webp) |

| Firefighter Blitz: too late, the roof is going | Firefighter Blitz at night |
| --- | --- |
| ![The same house burnt down to its rafters and wall studs, flames all through it](web/docs/screenshots/25-house-collapse.webp) | ![A firefighter in red hosing a burning timber house at night](web/docs/screenshots/24-firefighter-night.webp) |

On a phone, upright or sideways:

| Globe | Drone view | Drone Blitz | Firefighter Blitz |
| --- | --- | --- | --- |
| <img src="web/docs/screenshots/12-phone-globe.webp" alt="Globe on a phone with a fire selected" width="200"> | <img src="web/docs/screenshots/13-phone-drone.webp" alt="Flying on a phone with an on-screen stick and DROP button" width="200"> | <img src="web/docs/screenshots/17-phone-blitz.webp" alt="Picking a drone for Drone Blitz on a phone" width="200"> | <img src="web/docs/screenshots/23-phone-firefighter.webp" alt="Hosing a burning house on a phone with a running stick and a SPRAY button" width="200"> |

<img src="web/docs/screenshots/14-phone-drone-sideways.webp" alt="Flying on a phone held sideways" width="560">

Captured by the same script, on **HIGH** graphics, with the bundled fire dataset (no FIRMS key) and 3D tiles off, so the globe
shows the bundled NASA Blue Marble rather than streamed imagery.

### Run

```bash
cd web
npm install
cp .env.example .env.local   # optional — see below
npm run dev                  # http://localhost:3000 (landing page) · /play (game) · /blitz (Drone Blitz) · /blitz/firefighter
```

Without a FIRMS key the app uses a bundled fallback fire dataset so it always runs. For live data set
`FIRMS_MAP_KEY` (free key: https://firms.modaps.eosdis.nasa.gov/api/map_key/). EONET needs no key.

### Landing page

`/` is a marketing landing page laid out like a game manual. It opens with the trailer above the fold and has **PLAY DEMO**
(→ `/play`), **DRONE BLITZ** (→ `/blitz`), **FIREFIGHTER BLITZ** (→ `/blitz/firefighter`) and **WISHLIST ON STEAM** buttons. The body introduces both Blitz modes, then walks through six manual chapters (nation select, the globe,
dispatch, split view, piloting, debrief), each with a short looping gameplay clip or screenshot. It closes with every
nation's fleet and every campaign (rendered from the same config as the game), a controls reference and a final call to
action. Media lives in `web/public/media/`, each clip as WebM (VP9) plus an MP4 fallback.

Set `NEXT_PUBLIC_STEAM_URL` to the game's Steam store page. Until it is set, the wishlist buttons open a Steam store
search for the title, and the closing section says "Steam page coming soon".

### Real-world 3D map (God Eye map stack)

The globe and the tactical arena are real-world 3D tiles streamed with [`3d-tiles-renderer`](https://github.com/NASA-AMMOS/3DTilesRendererJS).
The map route is chosen the same way as [gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view) (`src/maps/google3d.js`):

| Credential in `web/.env.local` | Route | What you see |
| --- | --- | --- |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | **google-direct** | Google Photorealistic 3D Tiles (Map Tiles API) — buildings, trees, terrain |
| `NEXT_PUBLIC_CESIUM_ION_TOKEN` | **google-ion** | The same Google tiles served via Cesium ion asset `2275207` |
| *(neither)* | **keyless** | Globe: Re:Earth / Mapterhorn quantized-mesh terrain (CC BY 4.0) draped with Esri World Imagery. Drone view: procedural 3D terrain |
| `NEXT_PUBLIC_DISABLE_3D_TILES=1` | **off** | NASA Blue Marble globe (bundled) + procedural tactical terrain |

Both credentials are client-exposed by design (they are used in the browser) — restrict them by HTTP referrer and API scope
in the provider console. On Vercel add them as project environment variables and redeploy; `NEXT_PUBLIC_*` values are
inlined at build time.

If the tile source cannot be reached (root tileset error, or nothing within 20 s) the app falls back the way God Eye does:
the globe shows the bundled Blue Marble and the tactical view uses procedural terrain, with a `MAP UNAVAILABLE` notice in the HUD.

Photorealistic tiles in the tactical drone view require a Google or ion credential; without one the drone view keeps the
procedural heightmap terrain so it is always playable.

In the global view the tiles are scaled into the WGS84 unit-globe frame under the HUD; in the tactical view the tileset is
re-oriented so the target fire sits at the origin with +Y up, and fires, protected structures and survivors are projected from
their real coordinates and settled onto the streamed surface by raycasting the tiles. The sortie holds until there is ground to
fly over. Burn scars, wet ground and retardant are painted onto the streamed imagery, and thermal and LIDAR are post passes, so
they work on any map. There is no simulated river on real maps: refill by hovering over your carrier.

### Pitch-deck art on the country select screen

The country select screen uses artwork extracted from `Assets/Research/Global Firefight Drone Command Pitch.pdf`:
the embedded transparent cut-outs were pulled straight from the PDF (not screenshots), trimmed and saved as WebP under
`web/public/teams/<CODE>/`.

| Asset | Deck source |
| --- | --- |
| `drone.webp`, `carrier.webp`, `insignia.webp` | Equipment slides 17–22 (USA, CAN, BRA, DEU, CHN, AUS) |
| `crew/1…6.webp` | Team slides 32–37, figures left to right |

Crew entries in `web/lib/config/fleets.ts` follow the figure order. The deck names no one, so crew names are
placeholders and each role is inferred from the figure's equipment (VR headset → drone pilot, respirator and hose →
suppression, tablet → comms). The screen offers a **CONCEPT ART / 3D MODEL** toggle for the armory.

### Campaign flow and briefings

Setup is three labelled steps: **① Nation** (flag rail) → **② Campaign** (an always-visible bar of large campaign
cards along the bottom, each with a **VIEW BRIEFING** button, plus Global Free Play) → **③ Briefing** → deploy.
`Enter` opens the first campaign's briefing; in the briefing `Enter` begins the mission and `Esc` goes back.

Each briefing pairs an in-game newspaper front page for the historic fire (dated the day after it broke out) with
the mission brief: the situation, **what history recorded** (the real toll), objectives with the win/lose rules,
conditions, and your force. Text lives in `web/lib/config/campaignStories.ts`.

- The masthead (*The Fireline Herald*) is fictional and every page is labelled as an in-game recreation; events and
  figures are summarised from public reports.
- The front-page photos are halftone illustrations generated in code, not press photography:
  `web/scripts/press/scenes.js` draws each scene on a canvas and screens it into newsprint dots;
  `node web/scripts/press/render.mjs` (needs `playwright-core` and Chromium) writes `web/public/campaigns/<id>.png`.

### How-to-play video

**▶ [Watch how to play (27 seconds)](web/public/media/howto-desktop.mp4)** · [phone version](web/public/media/howto-phone.mp4)

![How-to-play video: the goal, sending drones, flying one and refilling](web/docs/screenshots/18-how-to-play.webp)

A short silent video with captions covers the whole loop: the goal, click a fire, click it again until it is out, take over a
drone, drop, refill. It opens by itself over a player's first mission, with the game paused behind it, and never again after that
(remembered as `gf-howto` in the browser). **▶ HOW TO PLAY** brings it back: beside the campaigns on the select screen, in the
mission panel on the globe, and in the **☰** menu on a phone. The Blitz modes don't show it.

There are three cuts, so the controls on screen are the player's own: mouse and keys, phone upright and phone sideways. `HowToPlay`
in `web/components/hud` picks one and downloads nothing until it opens. `web/scripts/trailer/howto.mjs` records them in the
Camp Ridge Complex mission with real clicks, taps and key presses; `howto.sh`, beside it, encodes them. The wording is in `howto.mjs`, and again as text for
screen readers in `HowToPlay.tsx`: change both together.

### Controls

| Global RTS | Tactical drone |
| --- | --- |
| Drag to orbit, wheel to zoom; hover a fire whose label is tucked away to read it | `W/S` throttle, `A/D` turn, `Q/E` down / up, `SHIFT` boost |
| Click a fire = send drones (selected carrier if it can reach, else the nearest that can); click again to send more | `SPACE` drop: the ring shows where it will land and turns gold over flames |
| Click a live FIRMS hotspot to engage it (`FIRMS LAYER` toggle; hidden by default in campaigns) | Fly low over the river to refill (over your carrier on real-world maps) |
| `MOVE` then click globe relocates a carrier | `R` (hold, < 30 m up, within 40 m) lift a survivor out |
| Fleet panel → click a nation, then the globe, to deploy a forward carrier | `N` next fire, once this one is out |
| `SPACE` pause · `1` `2` `3` time speed · `ESC` clear selection | `V` standard / thermal / LIDAR · `C` chase / cinema / nose camera |
| | `P` pause · `M` sound · `H` show or hide the controls · `ESC` back to the globe |

A game controller works in the drone view too (`web/lib/gamepad.ts`): left stick throttle and turn, right stick up / down,
`A` or `RT` drop, `X` (hold) lift out, `LT` boost, `Y` sensor, `B` camera, `RB` next fire, `Start` pause, `Back` globe. It
rumbles on release and again when the load lands on fire.

Drone Blitz flies with the same controls; `P` or `ESC` pauses, and there is nothing to hold and no need to stop for a refill. On its
select screen `←/→` or `1`–`6` picks the drone, `↑/↓` the mission and `Enter` flies. After a round `R` or `Enter` goes again, `N` is the
next mission and `ESC` changes drone.

Firefighter Blitz uses the same menus. On foot, `W/A/S/D` runs, `SHIFT` sprints, the mouse aims (push it to an edge to turn) and holding its button
sprays. Without a mouse, `←/→` or `A/D` turns, `SPACE` sprays and the hose finds the nearest flames ahead by itself. On a controller the right stick turns.

#### On a phone or tablet

The game plays upright or sideways, and can be turned mid-flight. On a small screen the panels fold away and the view fills it
(pictures under [Screenshots](#screenshots)):

| Globe | Drone view |
| --- | --- |
| Drag to turn, pinch to zoom, tap a fire to send drones | Left thumb: a stick appears where it lands. Push for throttle and turn, past the rim to boost |
| The status chip (fires out, property standing) opens objectives, score and budget | Right thumb: **DROP** (hold to keep dropping), **▲ ▼** climb and descend |
| A tapped fire, truck or drone gets a small card with what you can do; **FLEET**, **LOG** and **☰** open sheets | **LIFT** appears over a survivor; hold it |
| **LIVE VIEW** on a card opens a feed: below the globe held upright, beside it held sideways, one at a time | **STD** changes sensor; **❚❚** pauses and holds camera, graphics, sound and the way out |

In Firefighter Blitz the left thumb runs and the right holds **SPRAY**. Slide that thumb, or drag anywhere on the right half, to turn; the hose
picks the nearest flames ahead.

`compact` and `touch` in `web/lib/breakpoints.ts` decide who gets this: phones both ways, tablets, and narrow desktop windows get
the folded HUD; any touch screen gets the flying controls. Phones draw every graphics tier at 1.6× the resolution in the table below,
since their picture has far fewer pixels. **☰ → FULL SCREEN** hides the browser's own bars; the button is left out where the browser
doesn't offer that.

`short`, in the same file, is for low desktop windows such as a small laptop's: the **NEXT** hint and **▶ HOW TO PLAY** move to the top of
the mission panel, and the shortcut line and ability tags are left out, so the panels don't cover them.

#### Flying a sortie

- **The front is simulated.** Fire spreads cell by cell with the wind, up slopes and through fuel, and stops at the river, wet
  ground and retardant. Drops put out the cells they land on, so aim for the flames, not the middle of the burn.
- **Accuracy pays.** Each hit is graded by how much of the load lands on flame. Consecutive solid hits build a **streak** that
  makes each drop up to 40% stronger; a miss or a glancing hit resets it. A swarm's drop is one hit, judged on the lead's aim.
- **The drone has weight.** It leans to accelerate, slides through turns, jumps when the load leaves, and gets thrown about in
  the hot column over a fire.
- **When a fire goes out** the view slows down for a moment, then `N` takes the sortie straight to the nearest fire still burning,
  with a full tank, for the battery that distance costs. The HUD warns below 5%; at zero the drone flies itself home and you
  are back on the globe.

#### Drone Blitz

The quick way in: `/blitz`, or the orange button on the country select screen. Pick a drone from the 3D line-up and one of the seven
campaign fires, count to three and put out every fire in the area before the clock runs out. No briefing, fleet, budget or battery.

- **One small area.** The campaign's 5 to 7 fires are drawn in to within 720 m, keeping their shape and at least 400 m apart, clear of
  towns and the river. The clock is 75 to 100 seconds. Untouched fires grow by a quarter to a half over a round.
- **Built for speed.** Drones fly 30% above their rated top speed and lean harder, and a drop lands in about half the time. The tank
  refills itself in 14 seconds, and at once when a fire goes out. There is no slow motion until the last one.
- **Six different drones.** Speed and turning come from `fleets.ts`; drop power and tank size are set for the mode in `blitz.ts`. A swarm drops together.
- **Score.** Megawatts knocked down × combo (up to ×5 for hits in a row), 1,000 a fire, 500 a survivor and 100 for each second left. Flying
  through a survivor's green smoke picks them up and adds 5 seconds. Any win is bronze; 15% of the clock left is silver and 35% gold.
- **Another go is instant.** The world stays loaded and only the forest is reset. Best score and medal per mission are kept in the browser.
- The rules and all the numbers are in `web/lib/engine/blitz.ts`. The clocks were tuned with a scripted pilot that flies by keyboard events:
  a slow one runs out of time with one fire left on four of the seven missions, a sharp one wins them all, mostly with silver.

#### Firefighter Blitz

The same rush from the ground: `/blitz/firefighter`, or **FIREFIGHTER** on the Blitz select screen. Pick one of six firefighters and one of the
seven fires, and put out every fire in a patch of land about 100 m across in 45 to 85 seconds.

- **Water has pressure.** A full line sprays for 8 seconds and builds up again in 3 once you let go. Run it dry and it cuts out for a moment.
  Putting a fire out fills it at once.
- **Heat pushes back.** The jet carries about 28 m and lands tighter up close, but standing in the flames fills the heat bar. When it is full you
  stumble back and lose 5 seconds.
- **Six different firefighters.** Speed, water, reach and heat suit differ per nation: Brazil runs fastest, the USA sprays the most, China reaches
  furthest, Germany stands the most heat. Canada and Brazil spray foam.
- **Houses burn down.** Each round opens with one alight, and a wildfire close by sets others off. Flames work through the cladding, blow the
  windows out and eat the roof until it caves in, about 20 seconds after it catches; the walls follow within another 20 and leave a smoking
  heap. Put a house out before the roof goes for 1,000 points and full pressure. Stand under a falling wall and it knocks you down. The row of
  house icons under the clock shows how each one is doing. Losing them costs no more than the points.
- **Fires spread freely** with the wind and fuel, so where you start matters.
- **Score.** Points for water on flame, 1,000 a fire × combo (the next fire within 10 seconds, up to ×5), 500 a survivor and 100 for each second
  left. Two survivors wait by green smoke; run up to one for 5 more seconds. Medals work as in Drone Blitz, and bests are kept apart from it.
- The rules and all the numbers are in `web/lib/engine/firefighter.ts`, and for burning houses `HOME` in `web/lib/sim/structure.ts`. The clocks were tuned with a scripted player that uses keyboard events: a
  slow one scrapes through the first four missions at best and runs out of time on the last three, a sharp one wins them all, mostly with silver or gold.
- A house is 500 to 1,100 separate parts (studs, cladding, rafters, roofing, windows), drawn in one call and moved by a small rigid-body solver,
  so the house you see standing is the one that falls down. Each mission has its own style: half-timber in Saxony, weatherboard in Paradise,
  brick with an iron roof for Black Summer, and so on.
- The ground is always the built-in terrain: streamed map tiles are too coarse to stand on.

#### Graphics and sound

The HUD's graphics switch offers **AUTO, LOW, MED, HIGH, ULTRA** and remembers the choice. AUTO picks a tier from the GPU, then
lowers internal resolution (to 70% at most) and after that the tier itself whenever frames take longer than about 21 ms.

| | LOW | MED | HIGH | ULTRA |
| --- | --- | --- | --- | --- |
| Resolution cap (device pixels) | 0.8× | 1× | 1.25× | 1.75× |
| Anti-aliasing | – | 2× | 4× | 4× |
| Smoke: resolution, samples per ray | ¼, 18 | ⅓, 26 | ½, 36 | ½, 56 |
| Trees | 6,000 | 14,000 | 26,000 | 42,000 |
| Particles | 1,600 | 3,200 | 6,000 | 9,000 |
| Grass tufts, on foot only | 2,200 | 8,000 | 16,000 | 26,000 |
| Light shafts | – | ✓ | ✓ | ✓ |

Rotors, wind, fire and cues are synthesised in the browser with Web Audio (`lib/audio.ts`); there are no sound files. `M` mutes.

#### How a mission plays

- **Goal:** put out every campaign fire. The mission ends by itself: **MISSION ACCOMPLISHED** when the last fire is
  out, **MISSION FAILED** if less than 25% of the property at risk is still standing or the budget runs out with fires
  burning. `END MISSION` still ends early.
- **Mission panel** (top left) tracks fires out, property standing (with the 25% fail line), each objective's live
  status with a one-line "how", and a **NEXT** hint that says what to do right now. **▶ HOW TO PLAY** there replays the video.
- **Any drop holds a fire** from spreading for a while, so keeping drones on it pays off. Retardant (USA, AUS) also
  contains it for good. A fire counts as out below 8% of its starting size.
- Drones only launch at fires within range (the round trip must fit the battery). If none can reach, the comms log says
  why and how far. Chongqing stages a second carrier at Liangshan for its far fire cluster.
- Balance (`BALANCE` in `web/lib/engine/fire.ts`) was tuned with a headless bot across all seven campaigns: clicking the
  nearest fire puts the first one out within ~10 s and wins in about 1–5 min; doing nothing loses in about 6 min.

#### Split view: live feeds

Click any point on the globe (bare ground, a FIRMS hotspot, a campaign fire or an EONET beacon) to open a **live
feed** window on the right. The globe shrinks to the larger left pane, recentred beside the mission panel, and keeps running the game; feeds are read-only
spectator views of the same simulation.

- Up to **4 feeds** at once; opening a 5th closes the oldest. Clicking within 12 km of an open feed re-focuses it.
- Each feed renders that location in 3D (real-world tiles with a Google / ion key, procedural terrain otherwise) with
  its fires, protected structures and carriers, drones flying in on their real great-circle path, orbiting on station
  and dropping suppressant. Drag to orbit, scroll to zoom.
- Each feed has its own sensor (**STD / IR / LIDAR**) and camera (**AREA** orbit, **DRONE CAM** wingman view of a
  drone working the fire, **CARRIER** close-up of a truck with its ready drones on the roof and swarms lifting off).
  Clicking a carrier on the globe opens a carrier feed directly.
- Window controls: **◎** centres the globe on the feed, **✕** closes it, **PILOT** takes manual control of a drone
  working that area (tactical view), **CLOSE ALL** clears the column. Numbered markers on the globe match the windows.
- Dragging the globe never opens a feed (clicks that move more than 5 px, or 14 px with a finger, are treated as orbit drags).
- On a phone a tap on the globe does not open a feed by itself; use **LIVE VIEW** on the card of a fire or carrier.

### Software architecture

#### 1. Layered system architecture

```mermaid
flowchart TB
  subgraph EXT["External services"]
    FIRMS["NASA FIRMS<br/>area CSV API<br/><i>latitude, longitude, frp, confidence</i>"]
    EONET["NASA EONET v3<br/>events GeoJSON<br/><i>title, geometry, link</i>"]
    TILES["3D tiles: Google, Cesium ion or Re:Earth + Esri<br/>optional {z}/{x}/{y} raster map"]
  end

  subgraph SRV["Server — Next.js 14 App Router · Node runtime"]
    RF["app/api/firms/route.ts<br/>injects FIRMS_MAP_KEY · revalidate 900 s · returns CSV"]
    RE["app/api/eonet/route.ts<br/>category=wildfires&status=open · revalidate 3600 s"]
    LAYOUT["app/layout.tsx · page.tsx · play · blitz · blitz/firefighter<br/>static shell, globals.css (Tailwind)"]
  end

  subgraph CLIENT["Browser — React 18 client"]
    direction TB

    subgraph SHELL["Application shell"]
      CC["components/CommandCenter.tsx<br/>mode router · loadFeed() on mount<br/>dynamic() imports of both canvases (ssr:false)"]
    end

    subgraph DATA["Data access — lib/data"]
      PF["nasa-firms.ts<br/>parseFirmsCsv · frpToIntensity · hotspotToVector3"]
      PE["nasa-eonet.ts<br/>parseEonet (Point / Polygon centroid)"]
      FB["fallback-fires.ts<br/>seeded offline dataset (1.3k hotspots + 7 events)"]
      TY["types.ts<br/>FirmsHotspot · EonetEvent · FireFeed"]
    end

    subgraph STATE["State — Zustand"]
      GS["store/gameStore.ts<br/>mode · feed · scenario · fires[] · carriers[] · drones[]<br/>selection · ledger · simTime · timeScale · visionMode · cameraRequest<br/><b>tick(dt)</b> (+ victory / defeat check) · dispatchTo · dispatch · deploySuppressant · tacticalDrop · rescueCivilian · endMission"]
      TS["store/telemetryStore.ts<br/>altitude · speed · aim · last hit · streak · refill bearing<br/>(15 Hz, isolated from the game store)"]
    end

    subgraph DOMAIN["Domain engine — lib/engine · lib/geo · lib/config"]
      FIRE["engine/fire.ts<br/>Fire · createScenarioFires · fireFromHotspot<br/>stepFire (growth, damage) · applyDrop"]
      BZ["engine/blitz.ts<br/>Blitz: arena layout · drone tuning<br/>clock · score · medals · saved bests"]
      FFE["engine/firefighter.ts<br/>Firefighter Blitz: missions · six firefighters<br/>site layout · jet aim"]
      DU["engine/DroneUnit.ts<br/>DroneUnit · createDrone · progressRate · batteryDrainPerSec"]
      CV["engine/CarrierVehicle.ts<br/>CarrierVehicle · createCarrier · stepCarrier (rearm, MOVE)"]
      EC["engine/economics.ts<br/>Ledger · livesSavedBonus · totalSuppressionCost · finalScore · fmtUSD"]
      WGS["geo/wgs84.ts<br/>latLonToVector3 · vector3ToLatLon · haversineKm<br/>greatCirclePoint · surfaceFrame"]
      TRJ["geo/trajectory.ts<br/>TrajectoryManager · apexForDistance · sample(t)"]
      FLC["config/fleets.ts<br/>FLEETS[6] · DroneSpec · CarrierSpec · costs · abilities"]
      SCC["config/scenarios.ts<br/>SCENARIOS[7] · objectives · fires · wind · budget"]
      TAC["tactical/local.ts · tactical/noise.ts<br/>toLocal (tangent plane, 0.12 compression) · terrainHeight (fBm) · river"]
      SIM["sim/wildfire.ts · sim/flight.ts · sim/particles.ts · sim/structure.ts<br/>fire-spread automaton · multirotor flight · drop ballistics<br/>burning, collapsing houses<br/>pure TypeScript, no three.js"]
    end

    subgraph RENDER["Rendering — Three.js r170 via React Three Fiber"]
      subgraph GL["Global RTS canvas — components/globe"]
        SC["Scene.tsx<br/>Canvas · Simulation (useFrame → tick)"]
        GB["Globe.tsx<br/>Blue Marble ellipsoid · air glow · daylight sun<br/>click → place / MOVE / open feed"]
        TB["TileBasemap.tsx · components/tiles<br/>streamed raster or 3D tiles"]
        FLR["FireLayer.tsx<br/>InstancedMesh + GLSL billboard shader<br/>size/colour/pulse ∝ log(FRP), far-side cull"]
        FE["FireEntities.tsx<br/>engaged fires: flame plume · ring · label"]
        EBc["EonetBeacons.tsx"]
        CR["Carriers.tsx · Drones.tsx<br/>surface frame orientation · orbit · swarm offsets"]
        TR["Trajectories.tsx<br/>glowing ribbon arc per sortie"]
        LD["LabelDeclutter.tsx<br/>hides the lower-ranked of any two labels that collide"]
        CAMR["CameraRig.tsx<br/>OrbitControls · flyTo lerp"]
        GP["render/GlobePipeline.tsx<br/>HDR target · bloom · tone curve"]
      end
      subgraph TL["Tactical canvas — components/tactical · components/world"]
        TSC["TacticalScene.tsx · TacticalWorld.tsx<br/>terrain provider: real tiles or procedural"]
        FFS["components/firefighter<br/>FirefighterScene · FirefighterController · Hose<br/>the same world at eye level, procedural terrain"]
        WLD["World.tsx<br/>owns wildfire, wind, ground heights, particles<br/>and the uniforms every shader reads"]
        ENV["Environment.tsx<br/>Sky · Ground · Water · Forest · Settlement<br/>Flames · Smoke (raymarched) · Particles<br/>on foot: Homes (breakable houses) · Grass"]
        DCT["DroneController.tsx<br/>flight · cameras · aim ring · drops · refill · rescue<br/>radar · fire marker · slow motion · sound"]
        PIPE["render/Pipeline.tsx<br/>HDR pipeline + quality governor"]
      end
      MD["components/models · lib/render/vehicles.ts · firefighter.ts<br/>six drones, their 6x6 carriers and hose firefighters<br/>from the concept art"]
    end

    subgraph HUD["HUD overlay — components/hud (DOM, Tailwind glassmorphism)"]
      TOP["TopBar<br/>net score · property · lives · cost · budget · clock · speed"]
      BOT["BottomBar<br/>selection panel · MOVE / SEND DRONES / DROP NOW<br/>fleet deployment · TACTICAL DRONE VIEW"]
      MP["MissionPanel<br/>fires out · property standing · live objectives<br/>NEXT hint · hotkeys"]
      TST["Toasts<br/>FIRE OUT / mission result banners"]
      LOG["MissionLog"]
      MENU["CountrySelect → MissionBriefing<br/>nation · campaign bar · newspaper front page + brief"]
      HOW["HowToPlay<br/>video over the first mission, or from a button<br/>one cut each for mouse, phone upright, phone sideways"]
      THUD["TacticalHUD<br/>gauges · hit readout · radar · prompts<br/>sensor, graphics and sound switches"]
      CHUD["CompactHud · Sheet<br/>phones: status chip, unit card, pull-up sheets<br/>instead of TopBar, BottomBar, panel and log"]
      TCH["TouchControls<br/>stick · DROP · climb · LIFT<br/>on foot: stick · SPRAY · slide to turn"]
      BLZ["components/blitz<br/>BlitzSelect + Hangar (3D drone or firefighter) · BlitzHUD<br/>clock · fires left · score · result card"]
      DEB["Debrief<br/>outcome · itemised ledger · objectives · grade"]
      FP["FeedPanel · FeedView<br/>≤4 live 3D feeds of clicked globe points<br/>(the same world and pipeline as the drone view)"]
    end
  end

  FIRMS --> RF
  EONET --> RE
  RF -- "text/csv" --> PF
  RE -- "GeoJSON" --> PE
  PF --> GS
  PE --> GS
  FB -. "on 5xx / no key" .-> GS
  TILES -. "3d-tiles-renderer" .-> TB
  TILES -. "Google / ion key" .-> TSC
  LAYOUT --> CC
  CC --> GS
  CC --> GL
  CC --> TL
  CC --> HUD
  FLC --> GS
  SCC --> GS
  FIRE --> GS
  DU --> GS
  BZ --> GS
  FFE --> BZ
  CV --> GS
  EC --> GS
  EC --> TOP
  EC --> DEB
  WGS --> TRJ --> CR
  WGS --> TRJ --> TR
  WGS --> FLR
  WGS --> FE
  WGS --> CR
  TAC --> TSC --> WLD
  FFS --> TSC
  FFE --> FFS
  SIM --> WLD --> ENV --> PIPE
  SIM --> DCT
  WLD --> DCT
  GS --> GL
  GS --> TL
  GS --> HUD
  TS --> BLZ
  GB -- "click → openFeed" --> GS
  GS -- "feeds[]" --> FP
  DCT --> TS --> THUD
  TCH -- "touchStick · key events" --> DCT
  DCT -- "tacticalDrop · rescueCivilian" --> GS
  MD --> CR
  MD --> DCT
```

#### 2. Domain model

```mermaid
classDiagram
  direction LR

  class FirmsHotspot {
    +string id
    +number latitude
    +number longitude
    +number frp
    +number confidence
    +string acqDate
    +string acqTime
  }
  class EonetEvent {
    +string id
    +string title
    +string link
    +number latitude
    +number longitude
  }
  class FireFeed {
    +source: live | fallback
    +number fetchedAt
    +FirmsHotspot[] hotspots
    +EonetEvent[] events
  }
  FireFeed o-- FirmsHotspot
  FireFeed o-- EonetEvent

  class Fire {
    +string id
    +number lat
    +number lon
    +number frp
    +number initialFrp
    +number propertyRemainingUSD
    +number populationRemaining
    +boolean extinguished
    +boolean contained
    +number burnTime
    +source: scenario | live
  }
  class DroneUnit {
    +string id
    +string callSign
    +CountryCode country
    +string carrierId
    +string targetFireId
    +DroneState state
    +LatLon origin
    +LatLon destination
    +number t
    +number distanceKm
    +number battery
    +number payloadLitres
    +number flightTimeSec
    +number orbit
    +number swarmIndex
  }
  class CarrierVehicle {
    +string id
    +CountryCode country
    +number lat
    +number lon
    +number dronesReady
    +number[] rearmQueue
    +LatLon moveTarget
  }
  class Trajectory {
    +LatLon from
    +LatLon to
    +number distanceKm
    +number apexKm
    +Vector3[] points
  }
  class Ledger {
    +number propertySavedUSD
    +number civiliansRescued
    +number populationProtected
    +number deploymentCostUSD
    +number flightTimeCostUSD
    +number payloadCostUSD
    +number sorties
    +number drops
    +number firesExtinguished
  }
  class FleetConfig {
    +CountryCode code
    +string country
    +DroneSpec drone
    +CarrierSpec carrier
    +LatLon base
    +Costs costs
  }
  class DroneSpec {
    +string model
    +number payloadLitres
    +SuppressantType suppressant
    +number cruiseKmh
    +number enduranceMin
    +number swarmSize
    +Livery livery
    +Ability[] abilities
  }
  class Scenario {
    +string id
    +CountryCode country
    +string title
    +LatLon center
    +string[] constraints
    +Objective[] objectives
    +ScenarioFire[] fires
    +Wind wind
    +number budgetUSD
    +number propertyAtRiskUSD
    +number populationAtRisk
  }
  class GameState {
    +GameMode mode
    +FireFeed feed
    +Scenario scenario
    +Fire[] fires
    +CarrierVehicle[] carriers
    +DroneUnit[] drones
    +Ledger ledger
    +number simTime
    +number timeScale
    +VisionMode visionMode
    +MissionOutcome outcome
    +BlitzRun blitz
    +tick(dt)
    +dispatchTo(fireId)
    +dispatch(carrierId, fireId)
    +tacticalDrop(fireId, litres, effect)
    +nextFire()
    +endMission()
  }

  FirmsHotspot ..> Fire : fireFromHotspot()
  Scenario ..> Fire : createScenarioFires()
  Scenario ..> CarrierVehicle : stages
  FleetConfig *-- DroneSpec
  FleetConfig ..> DroneUnit : specs
  FleetConfig ..> CarrierVehicle : capacity, rearm
  CarrierVehicle "1" --> "0..*" DroneUnit : launches
  DroneUnit --> Fire : targets
  DroneUnit ..> Trajectory : TrajectoryManager.build()
  GameState *-- Fire
  GameState *-- CarrierVehicle
  GameState *-- DroneUnit
  GameState *-- Ledger
  GameState o-- FireFeed
  GameState o-- Scenario
```

#### 3. Application mode state machine

```mermaid
stateDiagram-v2
  [*] --> menu : CommandCenter mounts · loadFeed()
  menu --> rts : BEGIN MISSION → startScenario(id) / startFreePlay()<br/>(CountrySelect · nation → campaign card → MissionBriefing)
  rts --> tactical : enterTactical(droneId)  [drone airborne]
  tactical --> rts : exitTactical() · ESC · battery flat
  tactical --> tactical : N → nextFire()
  tactical --> debrief : last fire out (after a 4 s hold)
  rts --> debrief : endMission() · all fires out (victory)<br/>property < 25% or budget spent (defeat)
  debrief --> rts : REPLAY
  debrief --> menu : CAMPAIGN SELECT
  rts --> menu : MENU
  [*] --> blitz : /blitz · /blitz/firefighter → openBlitz(role)
  menu --> blitz : DRONE BLITZ · FIREFIGHTER BLITZ
  blitz --> blitz : DRONE / FIREFIGHTER switch
  blitz --> menu : CAMPAIGN
  blitz --> round : FLY / GO → startBlitz()
  round --> blitz : CHANGE DRONE / CREW
  round --> round : FLY / GO AGAIN · NEXT MISSION

  state rts {
    [*] --> idle
    idle --> carrierSelected : click carrier
    carrierSelected --> idle : click empty globe
    carrierSelected --> moveArmed : MOVE
    moveArmed --> idle : click globe → moveCarrier()
    carrierSelected --> carrierSelected : click fire → dispatchTo() (this carrier first)
    idle --> fireSelected : click fire / hotspot → dispatchTo() (nearest carrier in range)
    fireSelected --> fireSelected : click again / SEND DRONES → dispatchTo()
    idle --> placingCarrier : fleet panel click
    placingCarrier --> carrierSelected : click globe → placeCarrierAt()
  }

  state "tactical, with a blitz run" as round {
    [*] --> ready
    ready --> live : 3 · 2 · 1 · GO
    live --> won : last fire out
    live --> lost : clock at zero
  }

  state tactical {
    [*] --> standard
    standard --> ir : V / toggle
    ir --> lidar : V / toggle
    lidar --> standard : V / toggle
  }
```

#### 4. Drone sortie state machine

```mermaid
stateDiagram-v2
  [*] --> enroute : dispatch() · createDrone()<br/>ledger.deploymentCost += cost × swarm
  enroute --> onstation : t ≥ 1 (great-circle progress)
  onstation --> suppressing : dropCooldown ≤ 0 · payload > 0<br/>applyDrop(fire, payload/3, effectiveness)
  suppressing --> onstation : cooldown 12 s
  onstation --> returning : fire extinguished
  suppressing --> returning : payload = 0 · battery < 20 %
  returning --> landed : t ≤ 0 (back at carrier)
  landed --> [*] : removed · carrier.rearmQueue.push(rearmSeconds × 20)

  note right of enroute
    every tick: flightTimeSec += dt
    ledger.flightTimeCost += perMinute/60 × dt
    battery −= drain(state) × dt
  end note
  note right of suppressing
    ledger.payloadCost += litres × perLitre
    fire.frp −= litres × 0.6 × effectiveness
    retardant ⇒ fire.contained = true
    frp < 8 % ⇒ extinguished ⇒ creditExtinguish()
  end note
```

#### 5. Sequence — data load and RTS dispatch

```mermaid
sequenceDiagram
  autonumber
  participant U as Player
  participant CC as CommandCenter
  participant GS as gameStore
  participant API as /api/firms · /api/eonet
  participant NASA as NASA FIRMS / EONET
  participant SC as Globe Scene (R3F)
  participant TM as TrajectoryManager

  CC->>GS: loadFeed()
  GS->>API: fetch /api/firms, /api/eonet
  API->>NASA: GET area CSV (MAP_KEY) · GET events?category=wildfires
  NASA-->>API: CSV / GeoJSON
  API-->>GS: text/csv · JSON
  GS->>GS: parseFirmsCsv · parseEonet
  alt proxy 5xx or no key
    GS->>GS: buildFallbackFeed()
  end
  GS-->>SC: feed.hotspots → FireLayer (InstancedMesh), feed.events → EonetBeacons

  U->>CC: select scenario
  CC->>GS: startScenario(id)
  GS->>GS: createScenarioFires · createCarrier · cameraRequest
  GS-->>SC: fires[], carriers[] · CameraRig lerps to centre

  U->>SC: click fire
  SC->>GS: dispatchTo(fireId)
  GS->>GS: pick selected / nearest carrier in range · dispatch(carrierId, fireId)
  GS->>GS: range + budget check · createDrone × swarmSize · ledger.deploymentCost
  loop every frame (useFrame → tick(dt × timeScale))
    GS->>GS: stepFire · stepCarrier · advance drones · costs
    SC->>TM: build(id, origin, destination)
    TM-->>SC: Trajectory (96 pts, apexKm)
    SC->>SC: sample(t) → position, heading · arc progress uniform
  end
  GS-->>CC: log entries · ledger → TopBar / MissionLog
```

#### 6. Sequence — tactical drop

```mermaid
sequenceDiagram
  autonumber
  participant U as Player
  participant DC as DroneController
  participant W as World (WildfireSim · ParticlePool)
  participant GS as gameStore
  participant HUD as TacticalHUD

  U->>GS: enterTactical(droneId)
  GS-->>DC: mode = tactical · timeScale = 6 · arena centred on the target fire
  DC->>DC: run in on the biggest front, sun behind it, 118 m up
  loop every frame
    GS-->>W: FRP per fire → how much front it sustains
    W->>W: spread with wind, slope, fuel and moisture (10 Hz) · advance particles
    U->>DC: W/A/S/D · Q/E · SHIFT
    DC->>DC: stepFlight(wind, column heat, load) · chase camera
    DC->>W: predictImpact() → burning mass inside the ring
    DC-->>HUD: telemetry at 15 Hz
  end
  U->>DC: SPACE
  DC->>GS: debit the tank at release
  DC->>W: releaseSalvo() · hundreds of drops, each ballistic
  W->>W: every drop that lands wets, coats and cools its own cell
  W-->>DC: salvo settled: where it landed, how much of it on flame
  alt on the fire
    DC->>GS: tacticalDrop(fireId, litres, quality × streak)
    GS->>GS: applyDrop · ledger · extinguished below 8%
    DC-->>HUD: "−N MW" · DIRECT HIT · streak
  else miss
    DC-->>HUD: "MISSED THE FIRE" · streak = 0
  end
  opt fire out
    DC->>DC: slow motion · steam · circling camera
    HUD->>GS: N → nextFire()
  end
  U->>DC: hold R near a survivor (< 30 m up)
  DC->>GS: rescueCivilian() → ledger.civiliansRescued++
```

#### 7. Rendering pipeline per frame

```mermaid
flowchart LR
  RAF["requestAnimationFrame<br/>(R3F render loop)"] --> SIM["Simulation.useFrame<br/>gameStore.tick(dt)"]
  SIM --> F1["stepFire × fires<br/>growth · damage"]
  SIM --> F2["stepCarrier × carriers<br/>rearm · MOVE"]
  SIM --> F3["advance drones<br/>enroute / orbit / return · auto-drops"]
  F1 & F2 & F3 --> SET["set({fires, carriers, drones, ledger, simTime})"]
  SET --> SUB["Zustand subscribers<br/>(HUD re-render, entity lists)"]
  RAF --> UF["per-entity useFrame (no React re-render)"]
  UF --> D1["Drones: TrajectoryManager.sample → position/quaternion"]
  UF --> D2["Carriers/Fires/Beacons: surface frame · camera-distance scale · far-side label fade"]
  UF --> D3["FireLayer: uTime, uCamDist uniforms"]
  UF --> D4["Trajectories: uProgress, uTime uniforms"]
  UF --> D5["CameraRig: flyTo lerp · OrbitControls.update"]
  D1 & D2 & D3 & D4 & D5 --> GPU["WebGL2 draw<br/>InstancedMesh fires · ShaderMaterial arcs · Html labels"]
```

#### 8. Tactical image, pass by pass

```mermaid
flowchart LR
  SCENE["Scene<br/>half-float HDR + depth<br/>MSAA"] --> COMP["Composite<br/>depth-aware smoke<br/>heat shimmer"]
  SMOKE["Smoke volumes<br/>raymarched at ¼–½ res<br/>then smoothed"] --> COMP
  COMP --> RAYS["Light shafts<br/>¼ res"]
  COMP --> BLOOM["Bloom<br/>4–6 levels"]
  COMP --> FINAL
  RAYS --> FINAL["Final<br/>ACES tone curve · grade · vignette<br/>or thermal / LIDAR"]
  BLOOM --> FINAL
  FINAL --> RING["Aim ring<br/>drawn over the smoke"]
```

The burn grid is also a texture. Ground, trees, buildings and streamed map tiles all sample it, so one simulation drives the
flames, the glowing edge, the ash behind it and the light it casts. There are no point lights: the grid's blurred mip levels
stand in for them, which keeps the cost flat however much is burning.

#### Runtime notes

* **Simulation clock** — the RTS runs at 60× (1 real second = 1 simulated minute, with 1×/3×/8× multipliers), the tactical view at 6×, both Blitz modes at 15×. A 40 km sortie takes about a minute of real time while property loss stays gradual.
* **Coordinate systems** — globe space is a unit sphere (1 unit = 6371 km); the tactical arena is a local tangent plane in metres with 0.12× geographic compression so a 15 km fire complex fits a ±3 km flyable area.
* **Data fallback** — when either proxy fails (no key, network policy, upstream error) the store seeds a deterministic offline dataset and the HUD reports `FEED FALLBACK`.
* **Economic model** — `FinalScore = (PropertyValueSaved + LivesSavedBonus) − TotalSuppressionCost`, where lives bonus = civilians × $10M VSL + residents protected × $12.5K, and cost = deployment + flight time + payload per nation.

### Code layout

```
app/                      Next.js App Router shell + API proxies; / (landing), /play, /blitz and /blitz/firefighter
  api/firms/route.ts      FIRMS area-CSV proxy (server-side MAP_KEY, 15-min revalidate)
  api/eonet/route.ts      EONET v3 open wildfire events proxy
lib/geo/wgs84.ts          lat/lon ⇄ globe Cartesian, haversine, great-circle interpolation
lib/geo/trajectory.ts     TrajectoryManager — great-circle arcs with parabolic altitude
lib/config/tiles.ts       Map route selection (google-direct / google-ion / keyless / off)
lib/tiles/                DRACO + BVH setup, globe surface sampler
components/tiles/         WorldTiles — 3d-tiles-renderer wrapper for both views (auth, terrain, imagery, attribution)
components/tactical/TacticalWorld.tsx  Terrain provider: reoriented tiles or procedural fallback
components/tactical/useLocalPlacements.ts  Projects nearby fires/structures into a local arena (tactical view + feeds)
components/feeds/         Split-view live feeds: FeedPanel (≤4 windows), FeedView (3D spectator scene)
components/globe/FeedMarkers.tsx  Numbered globe markers for open feeds
components/globe/LabelDeclutter.tsx  Keeps globe labels from overlapping
lib/data/nasa-firms.ts    CSV parser, FRP → intensity, hotspot → Vector3
lib/data/nasa-eonet.ts    GeoJSON parser (title / geometry / link)
lib/data/fallback-fires.ts Offline dataset
lib/config/fleets.ts      Six national fleets: drones, carriers, liveries, abilities, costs
lib/config/scenarios.ts   Seven pitch-deck campaign presets
lib/config/campaignStories.ts  Briefing front pages + mission stories per campaign
scripts/press/            Halftone press-illustration generator for the briefings
lib/engine/               Fire model, DroneUnit, CarrierVehicle, economics (ledger + FinalScore)
store/gameStore.ts        Zustand store: simulation tick, dispatch, suppression, scoring
components/globe/         God Eye globe adapter: Globe, TileBasemap, instanced FireLayer shader,
                          EonetBeacons, Carriers, Drones, Trajectories, CameraRig
lib/sim/                  Wildfire automaton, flight model, particle pool and drop ballistics, cached ground heights;
                          structure.ts burns a house down and lets it fall apart
lib/render/               Quality tiers, shared passes and GLSL, atmospheres per campaign, trees, vehicle models;
                          house.ts builds the seven house styles, houseShader.ts paints and chars them
lib/audio.ts              Synthesised rotor, wind, fire and cue sounds
lib/gamepad.ts            Game controller sticks, buttons and rumble
lib/breakpoints.ts        Which screens get the phone layout, the touch controls and the low-window layout
lib/device.ts             The same two questions for components, and tips reworded for touch
lib/touchStick.ts         On-screen stick position, written by the HUD and read by the flight loop
components/world/         The burning world: ground, forest, water, sky, town, flames, smoke, particles; on foot also Homes and Grass
components/render/        HDR pipelines for the drone view and the globe, and the quality governor
components/tactical/      Drone view: scene, terrain provider, survivors, player DroneController
components/models/        Drone & 6x6 carrier meshes per nation
scripts/trailer/          Trailer, clip and screenshot capture (capture.mjs, encode.sh); how-to-play video (howto.mjs, howto.sh)
components/blitz/         Both Blitz modes: select screen with the 3D hangar, HUD and result card
components/firefighter/   Firefighter Blitz in 3D: scene, on-foot controller (running, aiming, water, heat, camera), hose
lib/engine/blitz.ts       Blitz rules: arena, drone tuning, clocks, scoring, medals, saved bests
lib/engine/firefighter.ts Firefighter Blitz rules: missions, the six firefighters, site layout, jet aim
components/hud/           TopBar, BottomBar, MissionLog, MissionPanel, Toasts, CountrySelect + ArmoryViewer + MissionBriefing, TacticalHUD, Debrief;
                          CompactHud + Sheet (phones), TouchControls, HowToPlay (video)
```

#### Economic model

`FinalScore = (PropertyValueSaved + LivesSavedBonus) − TotalSuppressionCost`

* Property saved is credited when a fire is extinguished (what is still standing at that moment).
* Lives Saved Bonus = civilians rescued × $10M (value of a statistical life) + residents protected × $12.5K.
* Suppression cost = deployment (per sortie) + flight time (per minute) + payload (per litre), per nation.

#### Vision modes

* **Thermal** — white-hot picture graded from heat, not colour: flames, embers, hot ash and people glow, and smoke thins out.
  Survivors are tagged `PERSONNEL`.
* **LIDAR** — the depth buffer resolved into an elevation-coloured point cloud, with smoke gone and the fire front in orange.

#### God Eye adaptation

[gods-eye-view](https://github.com/bilawalsidhu/gods-eye-view) is a CesiumJS console; this project's spec is Three.js / React Three Fiber, so the
same map stack (Google Photorealistic 3D Tiles directly or via Cesium ion, keyless Re:Earth terrain + Esri imagery) is streamed
through `3d-tiles-renderer` instead of Cesium. Credential names and route precedence follow God Eye's `google3d.js`; no God Eye
source is vendored.

### Scripts

`npm run dev` · `npm run build` · `npm run start` · `npm run lint` · `npm run typecheck`

`node scripts/trailer/capture.mjs` and `bash scripts/trailer/encode.sh` re-record the trailer, clips and screenshots (see the header of `capture.mjs`).
`node scripts/trailer/howto.mjs` and `bash scripts/trailer/howto.sh` do the same for the how-to-play video.

`node scripts/press/render.mjs` regenerates the campaign briefing press illustrations (see *Campaign flow and briefings*).

---

# Unity Project (original hackathon build)

## Project Overview

Global Firefight - Drone Command is an innovative real-time strategy and simulation game developed for the NDIA (National Defense Industrial Association) Hackathon. The project combines real-world wildfire data with strategic drone fleet management to create an immersive firefighting command experience.

## Project Vision

This game transforms players into incident commanders managing international drone fleets to combat global wildfires using real-time NASA satellite data. Players switch between a strategic global view for fleet deployment and a tactical drone pilot view for precision firefighting operations.

### Key Features (In Development)

- **Real-Time Data Integration**: Live wildfire data from NASA FIRMS and EONET APIs
- **Dual-Mode Gameplay**: 
  - Strategic RTS view on a 3D globe for fleet management
  - Tactical third-person drone control for precision operations
- **Authentic Drone Fleet**: Based on real international firefighting aircraft and systems
- **Economic Impact Scoring**: Players scored on property and lives saved vs. operational costs
- **Photorealistic 3D Environment**: Powered by Google's Photorealistic 3D Tiles via Cesium for Unity

## Current Development Status

### ✅ Completed Components
- Core game architecture and state management
- NASA FIRMS API integration for real-time fire data
- Fire positioning and visualization on Cesium 3D globe
- Interactive fire selection system
- Camera transitions from global to drone view
- Basic drone deployment system
- Geospatial coordinate conversion system

### 🔄 In Progress
- Fire suppression mechanics and visual effects
- Complete drone fleet management system
- Economic scoring system implementation
- UI/UX for both strategic and tactical views
- Google Maps 3D tiles integration for tactical view

### 📋 Planned Features
- Multi-national drone specifications and capabilities
- Advanced fire spread simulation
- Resource management and logistics
- Post-mission analytics and scoring
- Performance optimization for WebGL deployment

## Technical Stack

- **Engine**: Unity 2023.x with Universal Render Pipeline (URP)
- **Geospatial**: Cesium for Unity (3D globe and coordinate systems)
- **Data Sources**: 
  - NASA FIRMS (Fire Information for Resource Management System)
  - NASA EONET (Earth Observatory Natural Event Tracker)
  - Google Maps Platform (Photorealistic 3D Tiles)
- **Platform Targets**: PC (Primary), WebGL (Secondary)

## Project Structure

```
web/               # Web prototype (Next.js + Three.js) — see above
Assets/
├── Scripts/           # Core game logic and systems
│   ├── Core/         # Game managers and state systems
│   ├── Data/         # Data models and structures
│   ├── API/          # External API integrations
│   ├── Geospatial/   # Location and coordinate systems
│   ├── Fire/         # Fire simulation and effects
│   ├── Drones/       # Drone fleet management
│   ├── Systems/      # Scoring, camera, and other systems
│   └── UI/           # User interface components
├── Research/         # Technical documentation and requirements
└── README.md         # This file
```

## Development Team

This project is being developed as part of the NDIA Hackathon, focusing on innovative applications of real-time data for emergency response and strategic planning.

## Getting Started

### Prerequisites
- Unity 2023.x or later
- NASA Earthdata API key (for FIRMS data)
- Google Cloud API key (for Maps Platform)
- Cesium for Unity plugin

### Current Build Status
The project currently compiles successfully with all core systems functional. The basic fire interaction and camera transition systems are operational for demonstration purposes.

## License

This project is developed for the NDIA Hackathon and is currently proprietary. Licensing terms will be determined based on hackathon outcomes and further development decisions.

---

**Note**: This is an active development project. Features and implementation details are subject to change as development progresses toward the hackathon deadline.
