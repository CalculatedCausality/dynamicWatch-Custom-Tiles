# Map layers

- Use the planner's standard 3D toggle, camera, gestures and route renderer for every layer. Supply data through the shared Mapbox bridge rather than building another viewer. Check activation in either order, ordinary terrain after removal, and the position and zoom on return to 2D.
- For overlay visibility, check the composited screen with an opaque basemap. Reading a layer's canvas alone cannot show whether it is underneath another layer.
- For 3D performance checks, run Chromium with `--enable-gpu` and verify the actual Mapbox canvas via `WEBGL_debug_renderer_info`. In WSL select the test adapter per process with `MESA_D3D12_DEFAULT_ADAPTER_NAME=NVIDIA` or `Intel`. Report fresh and cached tile runs separately; SwiftShader is software.
