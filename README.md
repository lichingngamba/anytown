# Anytown

**A vintage travel poster of any town on Earth. Real hills, real water and real buildings, drawn from open maps.**

[**Make one of your town →**](https://lichingngamba.github.io/anytown/) No account, no key, nothing to install.

[![Posters of famous and less famous places, all made with Anytown](examples/sheet.jpg)](https://lichingngamba.github.io/anytown/)

Most map posters look straight down on the streets. Anytown stands in the landscape and looks around.

Type a name. It finds a good place to stand, works out what you would see from there, and draws it: the mountains, the
lake with their reflection in it, and every house on the map where it really is.

- **Any place.** More than 237,000 towns, villages and famous sights, also under their own names: Firenze, Москва, 東京.
  Or your own coordinates, or a link from a map.
- **Walk around in it.** Drag to turn, zoom, climb higher, move the sun. Nine colour sets, five skies, your own words.
- **Ready to print.** PNG with 300 dots per inch, up to 24 × 36 in, or SVG for any size, with a named group for every
  sheet. Also wallpapers for phones and computers. [You may sell your prints.](#selling-prints)
- **Every poster is a link.** The address of the page holds all your choices. Send it to somebody, and they can walk on
  from there.
- **It runs in your browser.** There is no server behind it. The search happens on your computer, too: only the map
  pieces are fetched, as on any web map.
- **No libraries, no build step.** About 7,500 lines of plain JavaScript, written to be read.

![Four posters popping up sheet by sheet: Matterhorn, Monument Valley, Sydney, Innsbruck](docs/popup.webp)

## How it works

![The same poster pulled apart into its sheets](docs/sheets.webp)

1. **Find a place to stand.** Anytown tries up to 96 spots around the town. Mountains, snow, water, towers and houses in
   view earn a spot good marks, anything in the way earns it bad ones. → [viewpoint.js](src/viewpoint.js)
2. **Look around.** A thousand rays leave your eye and follow the ground for up to 170 km, over the curve of the Earth.
   What a ridge hides stays hidden. → [land.js](src/land.js), [view.js](src/view.js)
3. **Cut it into sheets.** The land is cut in the gaps behind the ridges, like the scenery in a pop-up book. Every sheet
   gets flat shapes for sun, shade, snow, woods and water. → [layers.js](src/layers.js), [trace.js](src/trace.js)
4. **Put up the buildings.** Every outline on the map becomes a block with walls and a roof. Then come bridges, church
   towers and trees. Famous buildings have their own drawings, measured in metres, in one JSON file.
   → [buildings.js](src/buildings.js), [landmarks.json](data/landmarks.json)
5. **Mix the colours.** The further away a sheet is, the more it takes on the colour of the sky.
   → [colour.js](src/colour.js), [palettes.js](src/palettes.js)

What comes out is a list of flat shapes, and [paint.js](src/paint.js) puts it on a canvas or into an SVG file. The same
view gives the same poster, until somebody improves the map.

## What is real and what is made up

**Real:** the shape of the land, rivers, lakes and coasts, woods and fields, where every mapped building stands, its
outline and, where people recorded it, its height.

**Made up:** single trees, windows, roofs, ordinary church towers and bridges, how far down the snow reaches, where the
sun is, and the dark hill at the bottom. Where a town has streets on the map but no houses yet, Anytown sketches some
along the real streets and says so. In some famous places everything is drawn taller than it is, up to 1.4 times. "Look
around" on the page shows how much, and you can change it there.

**If your town looks empty,** nobody has drawn its houses in OpenStreetMap yet. [You can.](https://www.openstreetmap.org/fixthemap)
They show up here a few weeks later.

There is no image generator in here, only geometry. The code, the drawings of famous buildings and these texts were made
with the help of an AI assistant.

## From the command line

With [Node](https://nodejs.org) 20 or newer and [Git](https://git-scm.com):

```
npx --allow-git=root github:lichingngamba/anytown "Innsbruck"
```

In a copy of the project it is shorter, and works the same:

```
node bin/anytown.js "Portland, Maine" --colours coast --sky clouds
node bin/anytown.js "46.02, 7.75" --look 225 --title "The Matterhorn" --peaks
```

This saves an SVG file. `--help` lists the other options. Please do not make posters of the whole world in one go: the map
services are free and run by small teams.

## Add your town's landmark

You can help without knowing the code: pick a better place to stand, mix a new colour set, or draw a building you are
proud of. [CONTRIBUTING.md](CONTRIBUTING.md) shows how.

To run Anytown on your own computer, you need Python 3 and Git:

```
git clone https://github.com/lichingngamba/anytown
cd anytown
python tools/serve.py --cache tile-cache
```

Then open http://localhost:8000. On a Mac or on Linux, the command may be `python3` instead of `python`.

## Selling prints

You may sell what you make. The licences of the maps ask for two things: keep the small credit line on the print, and show
the same line where you sell it and on the packaging. If your poster is about one famous building, look up its rules first:
some owners, such as those of the [Space Needle](https://www.spaceneedle.com/trademark), claim rights to its shape.

## Good to know

- Tested in Edge, which shares its engine with Chrome, and in Firefox. Safari should work from version 16.4 on, but
  nobody has tried it yet. [Tell us](https://github.com/lichingngamba/anytown/issues) how it went.
- Buildings without a recorded height get a guess, so some towers are too short. Entering `building:levels` in
  OpenStreetMap fixes that for everybody.
- Church towers follow the custom of the country, not the real church. If yours is wrong, you can draw it (see above).

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), served for free by
  [OpenFreeMap](https://openfreemap.org) in the [OpenMapTiles](https://openmaptiles.org) format.
- Heights from [Mapterhorn](https://mapterhorn.com) and [its sources](https://mapterhorn.com/attribution), with
  [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) as a backup.
- Names of towns and regions from [GeoNames](https://www.geonames.org), shortened, with some places added and some names
  corrected.
- Lettering in [League Gothic](fonts/LeagueGothic-OFL.txt) and [Josefin Sans](fonts/JosefinSans-OFL.txt).

The code is under the [MIT licence](LICENSE), and the posters are yours. The fonts and `data/letters.json` stay under the
Open Font License, and the lists of towns (`data/towns-1.txt`, `data/towns-2.txt`) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
