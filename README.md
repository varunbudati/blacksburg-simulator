# Blacksburg Simulator

An open, community-built 3D simulator of Blacksburg, Virginia and the Virginia Tech campus that runs in the browser.
It starts with campus and grows to cover the whole town. Walk the Drillfield, head down Main Street, and add the Hokie traditions you care about.

> **Status:** Phase 1, the core of campus, is playable at https://varunbudati.github.io/blacksburg-simulator/ on a computer or a phone. Burruss Hall and the War Memorial are modelled by hand, and the other buildings are generated from map data, most of them with their real height and roof shape from a public laser scan. The start screen also offers a Realistic look, with an afternoon sun that casts shadows, textured ground, leafy trees, a clouded sky, materials, windows, doors and porches on the generated buildings, and Burruss Hall and the War Memorial in stone, wood and glass with more detail. The details of the generated buildings are chosen by rule rather than surveyed, and the wooded hills on the horizon are invented scenery; Classic stays the default. The blocks of downtown next to campus are already there as generated buildings and roads; the rest of downtown and of the town come later. Ideas, issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

> Unofficial fan project. Not affiliated with or endorsed by Virginia Tech.

## Goals

- A walkable, recognizable VT campus and Blacksburg, built from open map and elevation data
- Campus first, then downtown, then the rest of town
- Hokie traditions and mini-games that students, alumni and visitors will enjoy
- Open to contributions: anyone can add a building, a landmark or a mini-game

## How it is built

Based on how other open campus simulators are built (see [docs/RESEARCH.md](docs/RESEARCH.md)):

- [three.js](https://threejs.org/) + [Vite](https://vite.dev/), plain JavaScript
- Building footprints from [OpenStreetMap](https://www.openstreetmap.org/), roof shapes from a USGS laser scan and terrain from USGS 3DEP elevation data, prepared ahead of time by scripts in `tools/`
- The Realistic look's wall, ground and leaf pictures are made by scripts in `tools/materials/` from CC0 photographs and our own drawing (see [Building materials, ground and leaves](CONTRIBUTING.md#building-materials-ground-and-leaves))
- Hosted on GitHub Pages
- Multiplayer is an idea for later

To run and test it on your own computer, see [Run it yourself](CONTRIBUTING.md#run-it-yourself).

## Ideas on the table

- Hand-built models of more buildings, such as Lane Stadium, Torgersen Hall, Newman Library and the dorms
- Gobbler Night, the Lane Stadium "Enter Sandman" jump, the Corps of Cadets on the Upper Quad
- Ut Prosim service quests, Blacksburg Transit routes, downtown Main Street and College Avenue

Have a better idea? [Open an issue](../../issues/new/choose).

## Related projects

- [Hokie Simulator](https://hokiesimulator.com/), an existing VT campus simulator by Nikhil Jivan
- [Campus Simulators](https://stanfordsimulator.com/world/), a globe of campus simulators from schools around the world

## AI use

AI tools helped with research and project setup. All contributions are reviewed by people before they're merged.

## License

Code is released under the [MIT License](LICENSE). Map data © OpenStreetMap contributors, available under the
[Open Database License](https://www.openstreetmap.org/copyright). The baked map files in `public/data/` are a database derived from OpenStreetMap and are also available under the ODbL. Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). Virginia Tech names, logos and marks belong to
Virginia Tech and are not covered by this license.
