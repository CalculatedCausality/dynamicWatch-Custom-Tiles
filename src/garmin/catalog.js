/* -- Map layers for the Garmin course editor ----------------------------
 * Public raster tiles that need no sign-in or token. Addresses are written
 * out here so the mobile bundle doesn't carry all of CFG;
 * tests/garmin-catalog.mjs checks them against the desktop script's.
 *
 * `maxZoom` is the deepest zoom to request. Enlarge tiles beyond it.
 */
import { tileToBBox3857 } from "../utils/tile-geometry.js";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const QLD = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/";

const QLD_CREDIT = "© State of Queensland (Department of Resources)";
const ESRI_REF_CREDIT = "Labels © Esri, HERE, Garmin, OpenStreetMap contributors";

// ArcGIS cached tiles are addressed row before column.
const tiles = (service) => ({ z, x, y }) => `${service}/MapServer/tile/${z}/${y}/${x}`;

// Services without cached tiles draw each tile's bounding box on request.
const drawn = (service, params) => ({ z, x, y }) => {
	const b = tileToBBox3857(z, x, y);
	return `${QLD}${service}/MapServer/export?bbox=${b.west},${b.south},${b.east},${b.north}` +
		"&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image" + params;
};

const dynamicLayers = (layers) => "&dynamicLayers=" + encodeURIComponent(JSON.stringify(layers));
const mapLayer = (mapLayerId) => ({ type: "mapLayer", mapLayerId });

const ROADS = [21, 22, 23, 10].map((id) => ({
	id, source: mapLayer(id), drawingInfo: { showLabels: true },
}));

// Same five kinds and line styles as the desktop QLD Tracks layer.
const TRACK = "class IN ('Track','Walkway')";
const OPEN = "(user_access IS NULL OR user_access NOT IN ('Private','Restricted'))";
const NOT_FOOT = "(sub_class IS NULL OR sub_class <> 'Non vehicular track')";
const TRACKS = [
	["Private or restricted", `${TRACK} AND user_access IN ('Private','Restricted')`, [220, 38, 38], "esriSLSDash", 1.5],
	["Closed", `${TRACK} AND ${OPEN} AND trafficability = 'Closed'`, [220, 38, 38], "esriSLSDot", 2],
	["Walking", `${OPEN} AND ((class = 'Track' AND (trafficability IN ('Pedestrian','Horse','Shared') OR sub_class = 'Non vehicular track')) OR class = 'Walkway')`, [22, 163, 74], "esriSLSDash", 2.25],
	["Vehicle", `class = 'Track' AND ${OPEN} AND trafficability IN ('4WD','2WD','Regular vehicle') AND ${NOT_FOOT}`, [146, 64, 14], "esriSLSDash", 2.25],
	["Other", `class = 'Track' AND ${OPEN} AND (trafficability IS NULL OR trafficability = 'Unknown') AND ${NOT_FOOT}`, [120, 113, 108], "esriSLSDash", 1.75],
].map(([label, where, rgb, style, width], i) => ({
	id: 101 + i,
	source: mapLayer(10),
	definitionExpression: where,
	drawingInfo: {
		renderer: { type: "simple", label, symbol: { type: "esriSLS", style, color: [...rgb, 235], width } },
		showLabels: false,
	},
}));

const layer = (id, label, credit, minZoom, maxZoom, url) =>
	({ id, label, credit, minZoom, maxZoom, url });

export const bases = [
	layer("esri-imagery", "Satellite", "Imagery © Esri, Maxar, Earthstar Geographics", 0, 19,
		tiles(ESRI + "World_Imagery")),
	layer("esri-topo", "World topo", "© Esri and its data providers", 0, 19,
		tiles(ESRI + "World_Topo_Map")),
	layer("qld-topo", "QLD topo", QLD_CREDIT, 0, 16, tiles(QLD + "Basemaps/QldMap_Topo")),
	layer("qld-relief", "QLD relief", QLD_CREDIT, 0, 14, tiles(QLD + "Basemaps/QldMap_Relief")),
];

// In drawing order, lowest first.
export const overlays = [
	layer("qld-parks", "QLD parks and forests", "QPWS © State of Queensland (DETSI)", 9, 19,
		drawn("Environment/ParksTerrestrialProtectedAreas", "&layers=show:10,5,6,7,8,9")),
	layer("qld-cadastre", "QLD property boundaries", QLD_CREDIT, 13, 21,
		drawn("PlanningCadastre/LandParcelPropertyFramework", "&layers=show:1")),
	layer("qld-roads", "QLD roads", QLD_CREDIT, 0, 19,
		drawn("Transportation/RoadsAndTracks", "&dpi=192" + dynamicLayers(ROADS))),
	layer("qld-tracks", "QLD tracks", "Tracks © State of Queensland (Resources)", 12, 19,
		drawn("Transportation/RoadsAndTracks", dynamicLayers(TRACKS))),
	layer("esri-roads", "World roads", ESRI_REF_CREDIT, 0, 18,
		tiles(ESRI + "Reference/World_Transportation")),
	layer("esri-places", "World place names", ESRI_REF_CREDIT, 0, 17,
		tiles(ESRI + "Reference/World_Boundaries_and_Places")),
	layer("qld-labels", "QLD labels", QLD_CREDIT, 0, 19, tiles(QLD + "Basemaps/QldImageryLabel")),
];
