# gis/ — terrain and hydrology preparation (Python/GDAL, GitHub Actions)

Planned (build step 3), all from FABDEM 30 m, catchment + reservoir only:
- terrain-RGB PMTiles for 3D
- flow direction / accumulation, stream network, flow paths
- sub-basins (model units)
- HAND raster + reach IDs + synthetic rating curves
- reservoir extent polygon per 0.25 m (bathtub), checked against EAC area

Outputs go to Cloudflare R2.
