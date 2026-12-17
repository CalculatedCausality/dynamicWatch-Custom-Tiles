# Map layers

- Keep map controls compact like the historical imagery bar. Use `mountMapBar` for top-centre controls, reveal settings on request, and check narrow widths with both bars active.
- The planner adds the Map Type heading and close link after Leaflet's `addTo` returns. Use the deferred layer manager setup for those elements. Check `tests/e2e/verify-mobile-layer-menu.mjs` for touch scrolling, closing after rotation and the title after a layer refresh.

- Use the planner's standard 3D toggle, camera, gestures and route renderer for every layer. Supply data through the shared Mapbox bridge rather than building another viewer. Check activation in either order, ordinary terrain after removal, and the position and zoom on entry and return to 2D. Read the initial view from `window._dwLayerCtrl._map`; `window._dwMap` is set only when 3D opens.
- For terrain zoom changes, run `LIDAR_LOW_ZOOM=1` with `tests/e2e/verify-lidar-planner.mjs`. Mapbox can report a loaded elevation source with no tiles. Check actual heights at zooms 12, 13 and the fractional handover, not just the loaded flag.
- For tile queue changes, cancel a whole view with more jobs than slots. Count requests started as well as requests aborted: refilling a slot during cancellation can send the rest of the discarded view. See `tests/lidar-mapbox.mjs`.
- For 3D comparison caching, check both 1040 × 760 and 1920 × 1080 at 60° tilt. Count fresh downloads, then repeats after changing light or blend. Check the ordinary cache limit returns when the comparison ends. See `tests/e2e/verify-lidar.mjs`.
- For overlay visibility, check the composited screen with an opaque basemap. Reading a layer's canvas alone cannot show whether it is underneath another layer.
- For 3D performance checks, use `LIDAR_GPU=1` with `tests/e2e/verify-lidar-planner.mjs` to enable GPU and check the actual Mapbox renderer. In WSL select the test adapter per process with `MESA_D3D12_DEFAULT_ADAPTER_NAME=NVIDIA` or `Intel`. If `DISPLAY` is unset and the WSLg socket `/tmp/.X11-unix/X0` exists, use `DISPLAY=:0` for the test. Report fresh and cached tiles separately; SwiftShader is software.
