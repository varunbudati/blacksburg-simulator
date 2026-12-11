# Research notes

Background gathered in December 2026 while planning this project.

## Campus simulators elsewhere

- **Campus Simulators** (https://stanfordsimulator.com/world/) collects browser campus simulators from schools
  around the world on one globe. It started with stanfordsimulator.com.
  - The project publishes a skill for coding agents (Claude Code, Codex, Cursor), starter code and a landmarks skill,
    all linked from the globe page.
  - Finished simulators can be submitted to the globe. One school can have several versions.
  - Community Discord: https://discord.gg/WpCB4fKug
- **Georgia Tech** students built a full-campus simulator with flying, driving and mini-games
  (announced by @georgiatech on Instagram, December 2026).
- **Hokie Simulator** (https://hokiesimulator.com/) is an existing VT simulator by Nikhil Jivan. It uses
  OpenStreetMap and USGS 3DEP elevation data. Its source code is not public.

## Open-source reference projects

| Project | License | Notes |
|---|---|---|
| [jz0204/am_simulator](https://github.com/jz0204/am_simulator) (Texas A&M) | MIT | Walk, scooter, fly; buses; "run to class" mode; multiplayer races with PeerJS and a WebSocket fallback |
| [MuhammMud/rutgers-simulator](https://github.com/MuhammMud/rutgers-simulator) (Rutgers) | Custom attribution license | Walk and bike, map teleport, Playwright tests |
| [Phytonking/dawg-daze](https://github.com/Phytonking/dawg-daze) (UW) | No license: read only, don't copy | PS2 style, 1:1 OSM world, DEM terrain, NPCs |
| [yuyanghu06/nyu-simulator](https://github.com/yuyanghu06/nyu-simulator) (NYU) | No license: read only, don't copy | Bike docks, timed route, sun position, Supabase realtime multiplayer |

## Common stack

- three.js + Vite, plain JavaScript, Playwright for tests
- OpenStreetMap building footprints; USGS/DEM terrain
- Multiplayer through PeerJS, WebSockets or Supabase Realtime
- Hosting on Vercel, Netlify or GitHub Pages

## Data sources

- OpenStreetMap (ODbL, attribution required): https://www.openstreetmap.org/copyright
- USGS 3DEP elevation data (public domain): https://www.usgs.gov/3d-elevation-program
