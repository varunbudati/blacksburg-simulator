# Blacksburg Simulator

A 3D simulator of Blacksburg, Virginia and the Virginia Tech campus that runs in the browser, on a computer or a phone.

**Play it: https://varunbudati.github.io/blacksburg-simulator/**

![Torgersen Bridge over Alumni Mall in autumn, as the simulator draws it](card.jpg)

Walk the whole town, drive its roads, and visit the campus. Burruss Hall, the War Memorial, Lane Stadium, Torgersen Bridge, Newman Library, Squires Student Center, Gilbert Place, Cassell Coliseum, several more campus halls and a few places downtown are modelled by hand. The other buildings are generated from map data, with heights and roof shapes from a public laser scan.

People walk the paths, cars and a town bus drive the streets, and the map takes you to places around campus and town, among them places to eat, shops and student housing.

There are two looks, and the start screen switches between them. Realistic has sun and shadows, textured ground, leafy trees and more detail. Classic is plainer and lighter to run. Realistic has three qualities, Smooth, Detailed and Ultra; Ultra is for a strong desktop graphics card.

> Unofficial fan project. Not affiliated with or endorsed by Virginia Tech.

This repository holds the finished game as the website serves it. The source code is not published here.

## Weather

The sky, the light, the air and the wind follow the weather outside in Blacksburg. The start screen's Weather row has Live, which is the first choice, and Clear, Cloudy, Overcast, Rain, Storm, Snow, Fog and Windy; the town changes at once, and the choice is remembered on your computer or phone. With Live, a line under the row says what it is like outside. When it rains there, it rains in the game, and the ground gets wet and dries again. When it snows there, it snows in the game, and snow lies as deep as it has been measured; the line then says how deep. Rain, picked in the row, wets the town in under a minute and fills the puddles in about three; where your device asks for less motion, the town is simply wet. In a thunderstorm, outside or picked as Storm, the day darkens and lightning lights the clouds and the town, now and then with a bolt over the hills. It never flickers more than three times in a second. A box under the row, "Softer lightning", makes each one a single slow glow; where your device asks for less motion it is ticked already. Your car slides sooner on wet and snowy roads and needs longer to stop; other cars slow down and leave more room. People put their hoods up and walk faster in the rain. Under Live, a strong storm with rain, snow or thunder now and then brings down a tree you can see, never on a walk, a street, a house or a car. It lies there as long as you play, and has been cleared away by your next visit. None falls where your device asks for less motion.

For Live, your browser, or the Windows app, asks the US National Weather Service (`api.weather.gov`, station KBCB) for Blacksburg's latest report: when the game starts, and then about every twenty minutes while it is on screen. Where those reports say that snow falls, fell or can lie, it also asks the same service for its daily climate report for Blacksburg, which says how deep the snow is (kept for six hours), and for the last three days of reports; on a warm dry day it does not. The requests are the same for everybody: they carry no name, no cookie and nothing about you or your game. As with any web address you visit, the service sees your internet address and which browser you use (the app gives itself as a plain Chrome browser, not by its own name). If it cannot be reached, it is a fair afternoon. With any other choice nothing is asked.

## Windows app

The same game also comes as an app, in a window of its own, that plays without the internet too. With the internet it has the Live weather, the one thing the game asks for there (see Weather); choose another weather and it asks for nothing. What is new comes to the website first, and to the app with its next version. It is for Windows 10 or 11 on a 64-bit (x64) computer.

**[Download it for Windows](https://github.com/varunbudati/blacksburg-simulator/releases/latest)**

Take the file that ends in `setup.exe` to install it, or the zip to unpack it anywhere and start `Blacksburg Simulator.exe` from there.

The app is not signed, so Windows does not know who made it and may show a blue "Windows protected your PC" box. **More info**, then **Run anyway**, starts it. Do that only for a copy from this page.

The installed app updates itself. Each time it starts, it looks here on GitHub for a newer version and downloads it while you play, up to about 160 MB. The new version goes in when you close the game. A small window shows while it installs: wait until it is gone before you start the game again. An update needs about 1 GB free on the disk. Without the internet, the game plays on as it is. Any installed copy from version 0.2.0 on gets the newest version this way.

The zip does not update itself, and neither does version 0.1.0: download the next version here by hand. If the game does not start after an update, run the newest setup from this page; your settings stay. The app can be behind the game in your browser, and lack some of what this page tells of.

## Controls

Walk with W A S D or the arrow keys and look with the mouse. Shift runs, V switches the view and M opens the map, where one click on any point or place takes you there. A game controller works too, except for the map. On a touch screen, the left thumb walks and the right looks. In a car the left thumb steers, Gas, Brake and Hand brake are under the right, and Exit, Camera, Reset and Map are at the top.

You can drive two cars. Yours is a blue pickup at first, on Drillfield Drive, behind you when you start. A spare green hatchback waits on College Avenue. Walk up to one and press E (on a touch screen, tap Enter). The other parked cars cannot be driven.

You can choose your own car: a hatchback, sedan, crossover, SUV, pickup or minivan, in one of ten colors. Press C or the Car button, or choose Change car on the map. On a touch screen, in a car, use Change car on the map. Each body drives in its own way. The choice is remembered on your computer or phone. If your car is not beside you, it is brought nearer where it can be, and stays there. If you are sitting in it, you stay in it. From the green hatchback you are shown your own car: take it, or keep the green one.

| Key | In a car |
|---|---|
| W or up | drive |
| S or down | brake, then reverse |
| A and D, or left and right | steer |
| Space | handbrake |
| E | get out (a rolling car is braked to a stop first) |
| R | back to the road |
| V | the view from behind, or from the driver's seat |
| C | choose your car and its color |
| M | the map; a click on any point of it, or on a place, takes you there on foot, and your car to a parking place or the roadside nearby |

## What is not exact

It is a model made from public data, not a survey. Lane widths, kerbs and bridge heights are estimates. The hand-built places are estimates too: some colours, and the sides no open photograph shows, are invented. The laser scan was flown in January 2018, so newer buildings may have simpler roofs, and some trees have changed since. Shops and places to eat are only as current as the map they come from.

## Ideas and problems

Something looks wrong, or you have an idea? [Open an issue](../../issues/new).

## AI use

AI tools helped with research and project setup. All contributions are reviewed by people before they're merged.

## Credits and license

The game is © 2026 Varun Budati, all rights reserved; see [LICENSE.md](LICENSE.md). Map data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright), and so are the map files in `data/`, in `materials/` `street-things.json`, `far-trees.bin`, `far-houses.bin` and `open-land.bin`, and the tables in the game's script that come from OpenStreetMap, as [CREDITS.md](CREDITS.md) lists them. Elevation data courtesy of the U.S. Geological Survey, 3D Elevation Program (3DEP). Some building heights, and most names of apartments and student housing, are the Town of Blacksburg's (CC0). Aerial photo: USDA NAIP 2023, via USGS. Everything is listed in [CREDITS.md](CREDITS.md). Virginia Tech names, logos and marks belong to Virginia Tech and are not covered by this license.
