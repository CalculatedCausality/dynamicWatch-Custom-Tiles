import { hoverSlot } from "../ui/hover-stack.js";
import { gmCancel, gmJsonGet } from "../utils/http.js";

// One-shot ArcGIS point identify. Used by hover identify and popup enrichment.
export function arcgisIdentify(map, latlng, opts, cb) {
	const size  = map.getSize();
	const b     = map.getBounds();
	const mapExtent    = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(",");
	const imageDisplay = `${size.x},${size.y},96`;
	const geometry = encodeURIComponent(JSON.stringify({
		x: latlng.lng, y: latlng.lat, spatialReference: { wkid: 4326 },
	}));
	const url =
		`${opts.baseUrl}/identify` +
		`?geometry=${geometry}` +
		`&geometryType=esriGeometryPoint&sr=4326` +
		`&layers=${opts.layers}` +
		// Limits a sublayer to the features an overlay actually draws.
		(opts.layerDefs ? `&layerDefs=${encodeURIComponent(JSON.stringify(opts.layerDefs))}` : "") +
		`&tolerance=${opts.tolerance || 3}` +
		`&mapExtent=${mapExtent}` +
		`&imageDisplay=${imageDisplay}` +
		// Dates as epoch ms, not text: the text form follows the request's
		// language (11/5 in en-US is 5/11 in en-AU).
		(opts.unformatted ? `&returnUnformattedValues=true` : "") +
		`&returnGeometry=false&f=json`;
	return gmJsonGet(url, (err, data) => {
		if (err) { cb(err, null); return; }
		// Third arg = the full response, so callers that need every result
		// (not just the first feature) can read data.results.
		cb(null, (data.results || [])[0] || null, data);
	});
}

// Point-in-parcel identify via a tiny envelope intersect against an
// ArcGIS layer's /query. An envelope (not a bare point) is used because
// some services — notably Vicmap — return 0 features for a point geometry
// but resolve correctly for a small box. `layerUrl` is the fully-qualified
// `.../MapServer/{id}` or `.../FeatureServer/{id}`. cb(err, attributes|null).
export function arcgisEnvelopeQuery(layerUrl, latlng, opts, cb) {
	opts = opts || {};
	const d = opts.halfDeg || 0.00002; // ~2 m box
	const geometry = encodeURIComponent(JSON.stringify({
		xmin: latlng.lng - d, ymin: latlng.lat - d,
		xmax: latlng.lng + d, ymax: latlng.lat + d,
		spatialReference: { wkid: 4326 },
	}));
	const url =
		`${layerUrl}/query?geometry=${geometry}` +
		`&geometryType=esriGeometryEnvelope&inSR=4326` +
		`&spatialRel=esriSpatialRelIntersects` +
		`&outFields=${encodeURIComponent(opts.outFields || "*")}` +
		`&returnGeometry=false&outSR=4326&f=json`;
	gmJsonGet(url, (err, data) => {
		if (err) { cb(err, null); return; }
		cb(null, (data.features || [])[0]?.attributes || null);
	});
}

export function makeHoverIdentify(opts) {
	const debounceMs = opts.debounceMs || 200;
	return function install(layer, map) {
		// A slot in the shared hover box, so overlays don't cover each other.
		const tooltip = hoverSlot({ className: opts.tipClass, order: opts.hoverOrder });
		let lastOid = null;
		let lastAttrs = null;
		let debounce = null;
		let request = null;
		let moving = false;
		let gen = 0;

		const clearTip = () => {
			if (tooltip._map) tooltip.remove();
			lastOid = null;
			lastAttrs = null;
		};

		const identify = (latlng) => {
			const myGen = ++gen;
			gmCancel(request);
			request = arcgisIdentify(map, latlng, opts, (err, feat) => {
				if (myGen !== gen) return;
				request = null;
				if (err) return;
				if (!feat) { clearTip(); return; }
				const attrs = feat.attributes || {};
				// Object ids repeat between sublayers, so the layer is part of the key.
				const oid = (feat.layerId ?? "") + ":" +
					(attrs["Object ID"] || attrs.OBJECTID || JSON.stringify(attrs));
				if (oid === lastOid && tooltip._map) {
					tooltip.setLatLng(latlng);
					return;
				}
				lastOid = oid;
				lastAttrs = attrs;
				tooltip.setLatLng(latlng).setContent(opts.formatTooltip(attrs, feat));
				if (!tooltip._map) tooltip.addTo(map);

				if (opts.afterRender) {
					opts.afterRender(attrs, {
						isCurrent: () =>
							myGen === gen && !!tooltip._map && lastAttrs === attrs,
						setContent: (html) => tooltip.setContent(html),
					});
				}
			});
		};

		const onMove = (e) => {
			if (moving) return;
			if (map.getZoom() < opts.minZoom) { onLeave(); return; }
			clearTimeout(debounce);
			const latlng = e.latlng;
			debounce = setTimeout(() => identify(latlng), debounceMs);
		};
		const onLeave = () => {
			clearTimeout(debounce);
			gen++;
			gmCancel(request);
			request = null;
			clearTip();
		};
		const onMoveStart = () => { moving = true; onLeave(); };
		const onMoveEnd = () => { moving = false; };

		map.on("movestart", onMoveStart);
		map.on("moveend", onMoveEnd);
		map.on("mousemove", onMove);
		map.on("mouseout",  onLeave);

		layer._dwHoverOff = () => {
			onLeave();
			map.off("movestart", onMoveStart);
			map.off("moveend", onMoveEnd);
			map.off("mousemove", onMove);
			map.off("mouseout",  onLeave);
		};
	};
}
