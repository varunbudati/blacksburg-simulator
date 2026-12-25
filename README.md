# Blacksburg Simulator

An open, community-built 3D simulator of Blacksburg, Virginia and the Virginia Tech campus that runs in the browser.
It starts with campus and grows to cover the whole town. Walk the Drillfield, head down Main Street, and add the Hokie traditions you care about.

> **Status:** All of Blacksburg can be walked, and its roads driven, at https://varunbudati.github.io/blacksburg-simulator/ on a computer or a phone: every street, hill and building inside the town limits and 300 m past them. Burruss Hall, the War Memorial, Lane Stadium, Torgersen Bridge, Newman Library and Squires Student Center are modelled by hand; the other buildings are generated from map data, with heights and roof shapes from a public laser scan and the Town of Blacksburg's building list. The streets have lanes, junctions, road markings and bridges, and kerbed sidewalks beside many of them. 
>
> There are two looks. Realistic has an afternoon sun that casts shadows, textured ground, leafy trees, a clouded sky, materials, windows, doors and porches on the generated buildings, shop fronts along College Avenue and Main Street downtown, and more detail on the hand-built places. Classic is plainer and lighter to run. A computer or phone that can run Realistic starts in it; others start in Classic, and so does one where Realistic has crashed or was slow. The start screen switches between the two and remembers your choice. In Realistic the details of the generated buildings are chosen by rule rather than surveyed (the downtown fronts are drawn by hand, mostly from older photographs), and the wooded hills on the horizon are invented scenery.
>
> Ideas, issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

> Unofficial fan project. Not affiliated with or endorsed by Virginia Tech.

## Places to eat and shops

The map screen lists the town's places to eat and drink under Food, and its local shops, cinemas and theaters under Shops and theaters, by area, in both looks. Chains are left out of the shops. Open an area to see its names on the picture and in a list, and choose one to stand outside it: before its name where a front carries it, else at a door downtown where the building has one drawn, else by the nearest street wall. The lists are from OpenStreetMap, carry its date on screen, and are only as complete and current as the map.

## People

People walk the mapped paths and sidewalks of campus and downtown, in both looks. They keep to the right, wait at the kerb for a car or a walk light, stream from hall to hall every few minutes as when classes change, and step aside for you where there is room; where there is none they turn back. You cannot walk through them. A campus view has up to 60 of them (25 in Smooth quality), a house street a handful, and a street with no mapped walk has nobody. Where a path meets a building they fade in and out, with no door. They are nobody in particular: no names, no likeness, no marks. Add `?people=0` to the address to leave them out.

## Street lamps

Black lamps with pale globes line College Avenue and Main Street downtown, in both looks. They are solid: you and your car go round them.

## Traffic

Cars of no make drive the streets round you: on the right, more on the main roads than among houses, going by the traffic lights and the stop and yield signs, and stopping for people and for you. A plain town bus goes round a loop and stands at its stops. None ever touches anyone, and they wait for as long as you stand or park in their way. The lights' timings are our own, not the town's. Add `?traffic=0` to the address to leave them out, lights and signs included.

## Driving

Two cars are parked on campus and downtown: a pickup on Drillfield Drive, behind you when you start, and a small car on College Avenue. Walk up to one and press E (on a touch screen, tap Enter). A dot on the minimap marks each, and "My pickup" on the map screen takes you to the pickup. Parked cars stand along some streets and in car parks; they are solid but cannot be driven.

| Key | In a car |
|---|---|
| W or up | drive |
| S or down | brake, then reverse |
| A and D, or left and right | steer |
| Space | handbrake |
| E | get out (a rolling car is braked to a stop first) |
| R | back to the road |
| V | the view from behind, or from the driver's seat |
| M | the map; choosing a place takes you there on foot, and your car to a parking place or the roadside nearby |

On a touch screen the left thumb steers, and Gas, Brake and Hand brake are under the right. Brake also reverses once stopped. Exit, Camera, Reset and Map are at the top.

With a game controller (standard layout): the left stick steers, RT is gas, LT brakes and reverses, A is the handbrake, Y gets in or out, Back goes to the road and X changes the view. On foot the left stick walks and the right stick looks. The map is opened by keyboard, mouse or touch.

Cars are slower off the road, and stop at buildings, trees, other cars, water, steep banks and ground kept for walking, such as the Drillfield lawn. They cannot enter the stadium. Nothing in a car breaks. Along a street, a car that meets the edge of ground kept for walking at a slant is turned along it and rolls on; only one that heads straight at it is stopped. One stretch of Drillfield Drive passes in front of Burruss Hall and stays open to cars. A car brakes to a stop short of people and never touches one.

## Goals

- A walkable, recognizable VT campus and Blacksburg, built from open map and elevation data
- The whole town, with the campus at its heart
- Hokie traditions and mini-games that students, alumni and visitors will enjoy
- Open to contributions: anyone can add a building, a landmark or a mini-game

## The area and what is not exact

The detailed map is 1,078 square tiles of 256 m: every tile within 300 m of the town boundary. They hold about 11,200 buildings, about 10,400 of them with a roof shape from the laser scan. The hills go on for at least 2 km past the rectangle that holds them, as land only. The website is about 38 MB, of which a first visit loads about 8 MB; the rest arrives as you go.

It is a model made from public data, not a survey:

- Roads are built from the map's tags and rules: lane widths, kerbs, markings and the height of a bridge are estimates, the ground beside a road is reshaped to meet it, and some road edges and junctions have small gaps or steps.
- The hand-built places are estimates too: their colours, the faces no open photograph shows and much of the small detail are invented. The stadium's stands cannot be climbed, and all four of its corners are open, though some may not be in real life. The reading room in the bridge has windows but no inside.
- Some roofs are chosen by rule, a plain flat or pitched one, where the scan cannot make one out.
- The shop fronts downtown show how the streets looked when they were photographed, mostly some years ago. Window and door sizes are judged by eye, some fronts are filled in by rule where no photograph shows them, and what is behind the glass is invented.
- In the Realistic look many local shops, places to eat and theaters have their names on their fronts, in plain lettering of the simulator's own, not the real signs. Chains and campus buildings have none, and neither does a place with no clear spot for a board. The names are from OpenStreetMap and only as current as the list they were checked against.
- The laser scan was flown in January 2018. A newer building takes its height from the map or the town's list, or else a rule, and has a flat or rule-made roof, and a building that is newer than the map download is missing.
- The same scan shows where trees stood in January 2018. Trees cut since still stand, newer ones are missing, a tree far from any building is often missing, and a few finds may be something else.
- Outside the detailed tiles the ground is plain: its shape, woods and water, with no roads, buildings or standing trees.

## How it is built

Based on how other open campus simulators are built (see [docs/RESEARCH.md](docs/RESEARCH.md)):

- [three.js](https://threejs.org/) + [Vite](https://vite.dev/), plain JavaScript
- Building footprints, paths and land cover from [OpenStreetMap](https://www.openstreetmap.org/), roof shapes and trees from a USGS laser scan, further building heights from the Town of Blacksburg and terrain from USGS 3DEP elevation data, prepared ahead of time by scripts in `tools/`
- The map screen's satellite view is an aerial photo from USDA NAIP 2023, fetched through USGS and prepared by `tools/photo.py`
- The Realistic look's wall, ground and leaf pictures are made by scripts in `tools/materials/` from CC0 photographs and our own drawing (see [Building materials, ground and leaves](CONTRIBUTING.md#building-materials-ground-and-leaves))
- Hosted on GitHub Pages
- Multiplayer is an idea for later

To run and test it on your own computer, see [Run it yourself](CONTRIBUTING.md#run-it-yourself). The baked map is in the repository; to make it again from its sources, see [Bake the map](CONTRIBUTING.md#bake-the-map).

## Ideas on the table

- Hand-built models of more buildings, such as Torgersen Hall, Cassell Coliseum and the dorms
- Gobbler Night, the Lane Stadium "Enter Sandman" jump, the Corps of Cadets on the Upper Quad
- Ut Prosim service quests, Blacksburg Transit routes

Have a better idea? [Open an issue](../../issues/new/choose).

## Related projects

- [Hokie Simulator](https://hokiesimulator.com/), an existing VT campus simulator by Nikhil Jivan
- [Campus Simulators](https://stanfordsimulator.com/world/), a globe of campus simulators from schools around the world

## AI use

AI tools helped with research and project setup. All contributions are reviewed by people before they're merged.

## License

Code is released under the [MIT License](LICENSE). Map data © OpenStreetMap contributors, available under the
[Open Database License](https://www.openstreetmap.org/copyright). The baked map files in `public/data/`, and `tools/roofs.json`, `tools/trees.json`, `tools/town-heights.json`, `tools/boundary.json`, `tools/roads.json`, `tools/signs.json`, `src/realistic/signs-data.js`, `src/realistic/fronts-data/` (map ids and wall corners from the map's outlines), `tests/fixtures/` (roads/, car-starts.json and drillfield-lawn.json), `tests/unit/records/` and the outlines in `world.config.json`, are databases derived from OpenStreetMap and are also available under the ODbL. Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). Building heights: Town of Blacksburg (CC0). Aerial photo: USDA NAIP 2023, via USGS. Virginia Tech names, logos and marks belong to
Virginia Tech and are not covered by this license.
