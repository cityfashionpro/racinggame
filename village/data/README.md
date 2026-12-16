# Map data kept with the game

The game loads these files first, so it never needs a map server to start.

- `osm-lite.json`: roads, rivers, water and buildings for the 5.2 km square round 23.127664 N, 90.337887 E (Snanghata), simplified to about 1 m.
  Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright
- `dem/13-*.png`: ground height tiles (Terrarium format, zoom 13) from Terrain Tiles, Mapzen and AWS Open Data (includes SRTM): https://registry.opendata.aws/terrain-tiles/

To refresh the map, open the game with `?exportosm`, copy the text it shows and save it as `osm-lite.json`.
If `osm-lite.json` is missing the game fetches OpenStreetMap live, as before.
- `cover.png`: what covers the land, on a 10 m grid over the same square (520 x 520; 0 open land, 85 trees or shrubs, 170 water or wetland, 255 built-up), resampled from ESA WorldCover 2021 v200 (tile N21E090), with water taken off the roads and tiny specks dropped. The game puts its groves and tree belts where this shows trees, and ponds where it shows water.
  © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ (https://esa-worldcover.org/)
