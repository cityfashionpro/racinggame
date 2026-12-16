# Map data kept with the game

The game loads these files first, so it never needs a map server to start.

- `osm-lite.json`: roads, rivers, water and buildings for the 5.2 km square round 23.127664 N, 90.337887 E (Snanghata), simplified to about 1 m.
  Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright
- `dem/13-*.png`: ground height tiles (Terrarium format, zoom 13) from Terrain Tiles, Mapzen and AWS Open Data (includes SRTM): https://registry.opendata.aws/terrain-tiles/

To refresh the map, open the game with `?exportosm`, copy the text it shows and save it as `osm-lite.json`.
If `osm-lite.json` is missing the game fetches OpenStreetMap live, as before.
