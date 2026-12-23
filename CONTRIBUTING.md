# Helping out

Three things are easy to add without knowing the code: a colour set, a landmark, and a better place to stand.
Pull requests are welcome, and so are [issues](https://github.com/lichingngamba/anytown/issues) with a link to a poster that looks wrong.

## Run it on your computer

```
git clone https://github.com/lichingngamba/anytown
cd anytown
python tools/serve.py --cache tile-cache
```

Then open http://localhost:8000. You need Python 3 and Git, nothing else, and there is nothing to build: change a file and
reload the page. On a Mac or on Linux, the command may be `python3` instead of `python`. If the page says that the map
service did not answer, look at what the terminal says. With Python from python.org on a Mac, running "Install
Certificates.command" from the Python folder once usually solves it.

`--cache` keeps every map tile on your disk after the first time. Please use it. The map services are free and run by
small teams, and while you try things out you load the same places again and again.

The tests need Node 20 or newer, but no internet connection: `npm test`.

## Add a colour set

Open [src/palettes.js](src/palettes.js), copy one block, give it a new name and change the colours. The comment at the
top says what each colour is for. The new set shows up on the page by itself.

Try it on four kinds of places before you send it: a city with towers, a village in the mountains, something by the
water, and a flat town with red roofs.

## Pick a better place to stand

For most towns the program looks for a good spot by itself. If you know a better one, find it on the page with the
controls under "Look around", press "Copy link", and put the numbers from the link into
[data/views.json](data/views.json):

```json
"Paris,FR": [
  { "from": "From the Trocadéro", "lat": 48.8629, "lon": 2.2873, "az": 135, "fov": 36, "eye": 70, "reach": 5000 }
]
```

| in the link | in the file | what it is |
| --- | --- | --- |
| `at=48.8629,2.2873` | `lat`, `lon` | where you stand |
| `look=135` | `az` | the direction: 0 north, 90 east, 180 south, 270 west |
| `wide=36` | `fov` | how wide you look, in degrees |
| `up=70` | `eye` | your height above the ground, in metres |
| `far=5000` | `reach` | how far away buildings are drawn, in metres. Keep it as small as you can |
| `tall=1.2` | `stretch` | only if mountains need a little drama. 1 is their true shape |
| `sun=left` | `sun` | -1 for left, 1 for right. Usually not needed |

`from` is the text on the button. The key is the English name of the town, as the search box shows it, and its two-letter
country code. The spot must be within 60 km of the town, so that other towns with the same name are left alone. The first
view of a town is the one everybody sees first.

Does your view show a famous sight? Then add `"sights": ["Eiffel Tower"]`, and whoever types the name of the sight gets
your view. The sight itself goes into [tools/extra-places.txt](tools/extra-places.txt), one line each. So do nicknames
such as "NYC", and villages that the search does not find. The top of that file explains how. If the name of a region
looks wrong on a poster, put a better one into [tools/region-names.txt](tools/region-names.txt). You do not have to
rebuild the lists in `data`, we do that.

## Draw a landmark

Buildings are drawn as boxes and churches get a plain tower. Some buildings deserve better. They live in
[data/landmarks.json](data/landmarks.json), measured in metres. There are three kinds.

**Round things**, as pairs of radius and height from the bottom to the top:

```json
{ "name": "Berlin Television Tower", "at": [52.52082, 13.40942], "high": 368, "clear": 30,
  "turned": [[16, 0], [8, 20], [4.4, 198], [15, 210], [16, 216], [10, 230], [2.4, 290], [0.5, 368]] }
```

**Flat drawings** that always face the viewer, like stage scenery. Each shape has a tone and a list of corners:
x to the right of the middle, y above the ground.

```json
{ "name": "Eiffel Tower", "at": [48.85826, 2.2945], "high": 330, "clear": 90, "mirror": true,
  "cut": [["right", [37, 0, 62, 0, 48, 26, 35, 57, 21, 57]], ["body", [0, 57, 36, 57, 36, 63, 0, 63]]] }
```

With `"mirror": true` you draw the right half only. The tones are `left` and `right` (one of them is in the sun,
depending on the poster), `body`, `light`, `dark`, `accent` and `shade` (the colours of the roofs), and `window`.
Later shapes cover earlier ones.

**Suspension bridges**, given by their two towers:

```json
{ "name": "Golden Gate Bridge", "bridge": [[37.8141, -122.4777], [37.8257, -122.4793]],
  "high": 227, "deck": 67, "side": 343, "wide": 27 }
```

`high` is the height of the towers, `deck` the height of the road above the water, `side` the length of the outer spans and
`wide` the width of the road. Add `"stone": true` for stone towers.

For all three kinds, `clear` removes the mapped buildings within that many metres, because your drawing takes their place.
`"halo": true` puts the sun right behind the top. `"accent": true` paints a round landmark in the roof colour.

Use real measurements, and keep it simple: a few clean shapes, and an outline that you recognise from far away.

## Send it in

Open the file on GitHub, press the pencil, make your change and choose "Propose changes". If that is new to you,
[open an issue](https://github.com/lichingngamba/anytown/issues) and paste your lines there. We take it from there.

## Change the code

Plain JavaScript modules, no dependencies, no build step. The comment at the top of each file in [src](src) says what it
does, and the [README](README.md#how-it-works) shows how they work together. Please add a test if you fix a bug.
