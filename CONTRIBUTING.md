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
graphics card, so the full run can take 15 minutes or more.

The baked map data is in the repository, in `public/data/`, so you don't need to bake anything. To bake it again, for
example after changing `tools/overrides.json`:

```
npm run bake -- --stage=all
npm run check:data
```

An override wins over the roof shape: a building listed there is drawn with a flat roof at the height given, so add one
only where the roof from the scan is wrong.

**A new bake downloads today's OpenStreetMap data, so it changes more than your edit.** The downloads are kept in
`tools/cache/` and used again by later bakes. Add `--refresh` to download again, or `--offline` to download nothing.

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
about 250 MB of the scan into a folder outside the project (`blacksburg-simulator/scan` under `%LOCALAPPDATA%` on
Windows or `~/.cache` elsewhere; set `BLACKSBURG_SCAN` or pass `--scan` for another). `--only=w123,w456` remakes just
those buildings, and `--report=report.json` says how close each roof is to the scan. To test the tool, run
`python -m unittest` in `tools/roofs/`.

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
