// Google Maps has no Leaflet. The build injects this private copy wherever the
// shared layers say `L`; nothing is added to the page's own globals.
import * as Leaflet from "leaflet/dist/leaflet-src.esm.js";

// Module namespaces are frozen; the layers expect the usual mutable object.
export const L = { ...Leaflet };
