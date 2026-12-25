# Contributing

Thanks for helping build the Blacksburg Simulator. Every kind of contribution counts: ideas, building models,
mini-games, bug reports, docs and testing.

## Ways to help

- **Suggest an idea:** open an issue with the "Idea or mini-game" template.
- **Add a building or landmark:** open an issue with the "Add a building or landmark" template first, so
  two people don't build the same thing. [src/landmarks/README.md](src/landmarks/README.md) explains how to write one.
- **Report a bug:** open an issue with steps to reproduce.
- **Pick up an issue:** look for the `good first issue` and `help wanted` labels, and comment that you're taking it.

## Run it yourself

You need [Node.js](https://nodejs.org/) 22.12 or newer.

```
npm install
npm run dev
```

Then open the address it prints. To test a change:

```
npm test
npx playwright install chromium
npm run test:smoke
```

`npm test` runs the unit tests. The second command downloads the test browser and is needed only once. The last one
builds the site and plays it in that browser, on port 4173. The browser tests draw on the processor, even if you have a
graphics card, so the full run can take half an hour or more.

## Bake the map

The baked map data is in the repository, in `public/data/`, so you don't need to bake anything. To bake it again, for
example after changing `tools/overrides.json` or `tools/roads.json`:

```
npm run bake -- --stage=all
npm run check:data
```

After a bake, run `npm run food` again: the places to eat and the shops are made apart from the bake. Run `npm run lamps` too: the street lamps downtown are placed behind the baked kerbs along the stretches in `tools/lamps.json`, and written to `src/shared/lamp-posts.js`. Change a stretch there, not the list.

An override in `tools/overrides.json` changes one building, by its id:

- `h` draws it with a flat roof at that height, whatever the scan says. Add one only where the roof from the scan is wrong.
- `cut`, `part` and `name` split one outline into two buildings along a line: `part` is the id and `name` the name of the
  piece that is cut off.
- `tile` files it in another tile, for a building in several pieces that one hand-built model draws.

Every entry needs a `source` that says how it is known.

`tools/roads.json` holds what the map gets wrong or does not say about a road, by the map's way id (`w123`):

- `width` (metres, of the paved road, 3 at least), `lanes` (both directions together), `lines` (`true` or `false`:
  painted lines) and `surface` (a word the map would use, such as `asphalt`, `concrete`, `brick` or `gravel`).
- `walk`, for the sidewalks beside the road: `width` (metres; a width the map gives for the walk wins), `surface`
  (`asphalt`, `concrete`, `brick` or `gravel`; used only where the map names none) and `toWall` (`true`: paved from the
  road to the walls behind).
- For a bridge: `lift` (metres to raise it), `dipBelow` (metres to lower the road under it) or `atGrade` (`true`: it is
  level ground, not a bridge).

Every entry needs a `source` that says how it is known. An entry without one, or with an unknown key, stops the bake
(keys inside `walk` are not checked), and so does a bridge with too little room under it that the file does not name.

**A new bake downloads today's OpenStreetMap data, so it changes more than your edit.** The downloads are kept in
`tools/cache/` and used again by later bakes. Add `--refresh` to download again, or `--offline` to download nothing.

`world.config.json` sets the area: the rectangle of tiles (`tileRange`), the boundary and the distance past it that a
tile is detailed (`area`, the boundary being `tools/boundary.json`), how many tiles of plain land go round the rectangle
(`farMargin`) and the most trees a tile holds (`treeCap`). `farBoxes` gives a hand-built place its boxes for the view
from far off, in place of one box round its outline. The `expect` numbers are what `npm run check:data` holds a bake to;
change them when the area changes.

`--stage=all` runs the stages below marked "all". Each stage can also be run alone, with `--stage=<name>`, in this order:

| Stage | In "all" | What it does | Download, kept in `tools/cache/` |
|---|---|---|---|
| `terrain` | yes | the elevation grids; the height files of the tiles are written by `world` (`--stage=dem` only downloads) | USGS 3DEP elevation, about 130 MB |
| `osm` | yes | buildings, paths, roads, crossings, signals, turn restrictions and land from the map | OpenStreetMap, about 46 MB |
| `town` | no | `tools/town-heights.json`, which is committed | Town of Blacksburg buildings, about 8 MB |
| `outlines` | no | the building outlines for the roof tool | none |
| roofs (`tools/roofs/make.py`) | no | `tools/roofs.json`, which is committed; see [Roof shapes](#roof-shapes) | laser scan, about 2 GB |
| trees (`tools/trees/make.py`) | no | `tools/trees.json`, which is committed; see [Trees](#trees) | laser scan, the same folder as the roofs |
| `roads` | no | builds the roads and prints a report; writes nothing | none |
| `world` | yes | the tiles with their roads and final ground heights, the road graph and the overview map | none |
| `far` | yes | the coarse land and `manifest.json` | none |

`town`, `outlines`, `roads`, `world` and `far` each build the whole model in memory, which takes about 4.5 GB and from a few
minutes to 20 minutes each on a busy computer. If Node runs out of memory, run
`node --max-old-space-size=8192 tools/bake.mjs --stage=<name>`. The downloads take about 10 minutes, and `tools/cache/`
grows to about 300 MB. The baked data is about 30 MB. The road graph in it (`roads.graph.json`)
says how wide distant roads are and how high their bridges are; traffic may use it later. A `tools/cache/` from before the roads needs
`--stage=osm` once.

No names of residents are published. A private home, or a name with a personal title, keeps its name only where the map
also says it is a public place (a shop, an office, a historic house and so on). `npm run check:data` fails on such a
name that `namedHomes` in `world.config.json` does not list: look the building up on the map before adding its id.

## Roof shapes

`tools/roofs.json` holds the height and shape of each building's roof. It is committed, so you only need this part if
you want to change how roofs are made. The tool in `tools/roofs/` fits flat, shed, gable and hip roofs to a public laser
scan of the area, flown in January 2018. It needs Python 3.12 or newer; the site, `npm install`, `npm run bake` and the
checks on GitHub don't.

```
node tools/bake.mjs --stage=outlines --offline
python -m pip install -r tools/roofs/requirements.txt
python tools/roofs/make.py
```

The first command writes the building outlines the tool reads. It needs the downloads of an earlier bake in
`tools/cache/`, so in a fresh copy run `npm run bake -- --stage=all` once before it. The first run of the tool downloads
about 2 GB of the scan into a folder outside the project (`blacksburg-simulator/scan` under `%LOCALAPPDATA%` on
Windows or `~/.cache` elsewhere; set `BLACKSBURG_SCAN` or pass `--scan` for another).

The first run over the whole town takes about 1 to 2 hours. The tool works through the map in squares of 1024 m and keeps each finished one in `tools/cache/roofs-parts/`, so a run
that was stopped goes on from there when you start it again. A roof that `tools/roofs.json` already has from the scan is
kept as long as the building's outline is the same; roofs made by rule are made again. A building marked new in the
outlines is taken to be built after the scan was flown and gets no roof from it, unless the scan shows it there after
all, at about the map's height. A small building whose fitted roof is ragged and far higher than the map says is taken for
the tree over it, and gets a roof by rule or a flat one. The kept roofs do not notice a change to the
tool or the ground, and the parts do not notice a change to the tool: after one, pass `--refit` to make every roof again.
A stopped `--refit` run has to be repeated with `--refit` and starts from the beginning; a run without it goes back to
the roofs in `tools/roofs.json`. `--only=w123,w456` remakes just those buildings, and `--report=report.json` says how
close each newly fitted roof is to the scan. The ids of buildings that failed are printed at the end; under `--only` or
`--refit` such a building keeps the roof from the scan it had. To test the tool, run `python -m unittest` in
`tools/roofs/`.

## Trees

`tools/trees.json` holds the trees the same laser scan shows outside buildings and mapped woods: place, height, whether
the scan is sure of it and whether it looks needle-leaved. It is committed, and the bake places them, so you only need
this part to change how trees are found. The tool needs what the roof tool needs, and the same first command:

```
node tools/bake.mjs --stage=outlines --offline
python -m pip install -r tools/roofs/requirements.txt
python tools/trees/make.py --report report.json
python tools/trees/test_trees.py
```

It uses the roof tool's scan folder and downloads only what is not there; a run takes about 15 minutes. Finds inside a
`noTrees` ring of `world.config.json` are structures, not trees, and are not written. Nor are finds on ground kept plain
or within 6 m of it, except one that gives a mapped tree farther off its height.

The bake then drops a scanned tree within 5 m of a mapped one (within 3 m the mapped one takes its height, unless it
stands on ground kept plain or within 6 m of it). It also drops one in water, a pitch, a mapped wood or a building, on
the War Memorial, or on ground kept plain (`plainGround` and `keptLawns` in `world.config.json`) or within 6 m of it. In
a car park or paving it keeps one only where the scan is sure, and it moves one just inside a street or walk off it.

## Building materials, ground and leaves

Three pictures in `public/materials/` dress the Realistic look: `walls.webp` (walls and roofs), `ground.webp` (grass, woodland floor, asphalt, concrete and brick paving) and `leaves.webp` (leaves, pine boughs and bark). They are committed, so you only need this part to change one of them. It needs Python 3.12 or newer:

```
python -m pip install -r tools/materials/requirements.txt
python tools/materials/make.py
python tools/materials/ground.py
python tools/materials/leaves.py
```

The scripts read one folder per source picture (`color.jpg`, and `ao.jpg` where there is one), named as in [CREDITS.md](CREDITS.md), from `blacksburg-simulator/materials` under `%LOCALAPPDATA%` on Windows or `~/.cache` elsewhere; pass `--src=DIR` for another. Download the 1K JPG set of each from its page. The Hokie Stone, the fallen leaves and the leaves of the trees are drawn by the scripts and need no download.

## Pull requests

1. Fork the repo and create a branch from `main` (for example `add-burruss-hall`).
2. Keep each pull request focused on one change.
3. Describe what you changed and add a screenshot or short clip for anything visual.
4. Link the issue your pull request closes.

## Ground rules

- **Only contribute work you have the right to share.** Don't copy code, models or images from other projects
  unless their license allows it, and credit them when it does.
- **No official Virginia Tech logos or the HokieBird mascot artwork.** These are university trademarks. Original
  art in maroon and orange is fine.
- **Credit OpenStreetMap** whenever you add map-derived data.
- Be kind and constructive. This is a community project for Hokies and anyone who loves Blacksburg.

By contributing, you agree your contributions are released under the project's [MIT License](LICENSE).
