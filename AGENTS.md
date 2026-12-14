# Map layers

- Use the planner's standard 3D toggle, camera, gestures and route renderer for every layer. Supply data through the shared Mapbox bridge rather than building another viewer. Check activation in either order, ordinary terrain after removal, and the position and zoom on return to 2D.
- For overlay visibility, check the composited screen with an opaque basemap. Reading a layer's canvas alone cannot show whether it is underneath another layer.
