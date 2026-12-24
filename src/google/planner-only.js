// Stand-ins for the parts of the app that drive the dynamic.watch planner: its
// Mapbox 3D view and route POIs. The build swaps these in for the real modules.
export class Mode3DController { isActive() { return false; } }
export class Mode3DButton { static attach() {} }
export class RoutePoiController { attachButton() {} }
