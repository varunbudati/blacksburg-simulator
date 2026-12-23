# Blacksburg Simulator

An open, community-built 3D simulator of Blacksburg, Virginia and the Virginia Tech campus that runs in the browser.
It starts with campus and grows to cover the whole town. Walk the Drillfield, head down Main Street, and add the Hokie traditions you care about.

> **Status:** early preview. You can walk around the core of campus at https://varunbudati.github.io/blacksburg-simulator/. Burruss Hall and the War Memorial are modelled by hand, the other buildings are generated from map data, and more is being added step by step. Ideas, issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

> Unofficial fan project. Not affiliated with or endorsed by Virginia Tech.

## Goals

- A walkable, recognizable VT campus and Blacksburg, built from open map and elevation data
- Campus first, then downtown, then the rest of town
- Hokie traditions and mini-games that students, alumni and visitors will enjoy
- Open to contributions: anyone can add a building, a landmark or a mini-game

## Planned stack

Based on how other open campus simulators are built (see [docs/RESEARCH.md](docs/RESEARCH.md)):

- [three.js](https://threejs.org/) + [Vite](https://vite.dev/), plain JavaScript
- Building footprints from [OpenStreetMap](https://www.openstreetmap.org/); terrain from USGS 3DEP elevation data
- Hosted on GitHub Pages; multiplayer later

## Ideas on the table

- Explore the Drillfield, Burruss, War Memorial Chapel, Lane Stadium, Torgersen, Newman Library and the dorms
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
