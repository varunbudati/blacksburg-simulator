# Blacksburg Simulator

A 3D simulator of Blacksburg, Virginia and the Virginia Tech campus that runs in the browser, on a computer or a phone.

**Play it: https://varunbudati.github.io/blacksburg-simulator/**

![Torgersen Bridge over Alumni Mall in autumn, as the simulator draws it](card.jpg)

Walk the whole town, drive its roads, and visit the campus. Burruss Hall, the War Memorial, Lane Stadium, Torgersen Bridge, Newman Library, Squires Student Center, Gilbert Place, Cassell Coliseum, several more campus halls and a few places downtown are modelled by hand. The other buildings are generated from map data, with heights and roof shapes from a public laser scan.

People walk the paths, cars and a town bus drive the streets, and the map takes you to places around campus and town, among them places to eat, shops and student housing.

There are two looks, and the start screen switches between them. Realistic has sun and shadows, textured ground, leafy trees and more detail. Classic is plainer and lighter to run. Realistic has three qualities, Smooth, Detailed and Ultra; Ultra is for a strong desktop graphics card.

> Unofficial fan project. Not affiliated with or endorsed by Virginia Tech.

This repository holds the finished game as the website serves it. The source code is not published here.

## Windows app

The same game also comes as an app, in a window of its own, that plays without the internet. It is for Windows 10 or 11 on a 64-bit (x64) computer.

**[Download it for Windows](https://github.com/varunbudati/blacksburg-simulator/releases/latest)**

Take the file that ends in `setup.exe` to install it, or the zip to unpack it anywhere and start `Blacksburg Simulator.exe` from there.

The app is not signed, so Windows does not know who made it and may show a blue "Windows protected your PC" box. **More info**, then **Run anyway**, starts it. Do that only for a copy from this page. The app does not look for updates: a newer version is a new download.

## Controls

Walk with W A S D or the arrow keys and look with the mouse. Shift runs, V switches the view and M opens the map. A game controller works too, except for the map. On a touch screen, the left thumb walks and the right looks.

You can drive two cars: a pickup on Drillfield Drive, behind you when you start, and a small car on College Avenue. Walk up to one and press E (on a touch screen, tap Enter). The other parked cars cannot be driven.

| Key | In a car |
|---|---|
| W or up | drive |
| S or down | brake, then reverse |
| A and D, or left and right | steer |
| Space | handbrake |
| E | get out |
| R | back to the road |
| V | the view from behind, or from the driver's seat |
| M | the map |

## What is not exact

It is a model made from public data, not a survey. Lane widths, kerbs and bridge heights are estimates. The hand-built places are estimates too: some colours, and the sides no open photograph shows, are invented. The laser scan was flown in January 2018, so newer buildings may have simpler roofs, and some trees have changed since. Shops and places to eat are only as current as the map they come from.

## Ideas and problems

Something looks wrong, or you have an idea? [Open an issue](../../issues/new).

## AI use

AI tools helped with research and project setup. All contributions are reviewed by people before they're merged.

## Credits and license

The game is © 2026 Varun Budati, all rights reserved; see [LICENSE.md](LICENSE.md). Map data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright), and so are the map files in `data/`, in `materials/` `street-things.json`, `far-trees.bin`, `far-houses.bin` and `open-land.bin`, and the tables in the game's script that come from OpenStreetMap, as [CREDITS.md](CREDITS.md) lists them. Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). Some building heights, and most names of apartments and student housing, are the Town of Blacksburg's (CC0). Aerial photo: USDA NAIP 2023, via USGS. Everything is listed in [CREDITS.md](CREDITS.md). Virginia Tech names, logos and marks belong to Virginia Tech and are not covered by this license.
