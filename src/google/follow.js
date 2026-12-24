import { camera, viewPath } from "./view.js";

const SETTLE_MS = 120;   // Google writes the address once the map stops
const UNMOVED_MS = 2000; // no new address by then: the map didn't move

/* A transparent Leaflet map over Google's canvas. Google keeps every gesture;
 * this map only copies its camera, which Google publishes in the address bar.
 * While the map moves the layers either ride along with the drag or hide, so
 * an old view is never left over new ground. */
export function followGoogle(scene) {
	const container = document.createElement("div");
	container.className = "dw-google";
	scene.append(container);
	const map = L.map(container, {
		zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false,
		doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, tapHold: false,
		zoomSnap: 0, zoomAnimation: false, markerZoomAnimation: false, fadeAnimation: false,
		inertia: false, trackResize: false,
		// Both set, or Leaflet changes the zoom to suit the layers' own limits.
		minZoom: 0, maxZoom: 25,
	});
	// Nudging our map to fit a pop-up or a focused marker would pull it off
	// Google's, so those small pans do nothing.
	map.panBy = () => map;
	L.Popup.mergeOptions({ autoPan: false });
	L.Marker.mergeOptions({ autoPanOnFocus: false });

	let size = "", path = "", drag = null, timer = 0, flat = true;
	const events = new AbortController();
	const show = visible => container.classList.toggle("dw-google-moving", !visible);

	const setView = map.setView;
	// Layers move the map too, such as a click on a cluster of ships. Google
	// has no public way to do that from here, so open the view instead.
	const open = (centre, zoom = map.getZoom()) => {
		const { lat, lng } = L.latLng(centre);
		location.assign(viewPath(location.pathname, { lat, lng, zoom }));
		return map;
	};
	map.setView = open;
	map.flyTo = open;

	function sync() {
		clearTimeout(timer);
		timer = 0;
		path = location.pathname;
		size = scene.clientWidth + "x" + scene.clientHeight;
		const view = camera(path, scene.clientHeight);
		flat = !!view;
		container.style.transform = "";
		if (!view) { show(false); return; }
		map.invalidateSize({ animate: false, pan: false });
		setView.call(map, [view.lat, view.lng], view.zoom, { animate: false });
		show(true);
	}
	function moving() {
		show(false);
		clearTimeout(timer);
		timer = setTimeout(sync, UNMOVED_MS);
	}
	function tick() {
		if (drag) return;
		if (path === location.pathname && size === scene.clientWidth + "x" + scene.clientHeight) return;
		if (path !== location.pathname) show(false);
		path = location.pathname;
		size = scene.clientWidth + "x" + scene.clientHeight;
		clearTimeout(timer);
		timer = setTimeout(sync, SETTLE_MS);
	}

	const listen = (node, type, fn) =>
		node.addEventListener(type, fn, { passive: true, capture: true, signal: events.signal });
	const ours = e => container.contains(e.target);
	const pointers = new Set();
	listen(scene, "pointerdown", e => {
		if (ours(e)) return;
		pointers.add(e.pointerId);
		// Ctrl or Shift tilts and rotates; two fingers zoom.
		drag = { x: e.clientX, y: e.clientY, moved: false,
			slide: pointers.size === 1 && e.button === 0 && !e.ctrlKey && !e.shiftKey && !e.metaKey };
	});
	listen(window, "pointermove", e => {
		if (!drag || !pointers.has(e.pointerId)) return;
		if (!drag.moved) {
			if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
			// Google swallows the movement that starts a drag, so count from here.
			Object.assign(drag, { moved: true, x: e.clientX, y: e.clientY });
			map.fire("movestart");
		}
		if (drag.slide) container.style.transform = `translate(${e.clientX - drag.x}px,${e.clientY - drag.y}px)`;
		else show(false);
	});
	const up = e => {
		pointers.delete(e.pointerId);
		if (!pointers.size) release();
	};
	const release = () => {
		pointers.clear();
		if (!drag) return;
		const { moved } = drag;
		drag = null;
		if (!moved) return;
		map.fire("moveend");
		moving(); // Google may glide on after the finger lifts.
	};
	listen(window, "pointerup", up);
	listen(window, "pointercancel", up);
	// A browser can drop the last pointerup of a touch.
	for (const type of ["touchend", "touchcancel"]) listen(window, type, e => { if (!e.touches.length) release(); });
	listen(scene, "wheel", e => { if (!ours(e)) moving(); });
	listen(scene, "dblclick", e => { if (!ours(e)) moving(); });
	listen(document, "click", e => {
		if (e.target.closest?.('[jsaction*="zoom.onZoom"],[jsaction*="mylocation"],[jsaction*="minimap.zoom"]')) moving();
	});
	listen(document, "keydown", e => {
		if (/^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|[-+=_])$/.test(e.key) &&
			!e.target.closest?.("input,textarea,select,[contenteditable],[role=menu]") &&
			(scene.contains(e.target) || e.target === document.body)) moving();
	});

	// Our map lets the pointer through, so pass on what the layers listen for:
	// hovering for details over bare map.
	const pass = (type, e) => {
		if (!map._loaded || ours(e) || drag?.moved || !flat) return;
		const containerPoint = map.mouseEventToContainerPoint(e);
		map.fire(type, { originalEvent: e, containerPoint,
			layerPoint: map.containerPointToLayerPoint(containerPoint),
			latlng: map.containerPointToLatLng(containerPoint) });
	};
	listen(scene, "mousemove", e => pass("mousemove", e));
	listen(scene, "mouseout", e => { if (!scene.contains(e.relatedTarget)) pass("mouseout", e); });

	// Some layers listen on the map element itself: press and hold for INTVL
	// territories, a tap outside to fold the LiDAR bar. Presses on bare map go
	// to Google's element, so hand those listeners the same event.
	const handlers = new Map(["pointerdown", "pointermove", "pointerup", "pointercancel", "click", "contextmenu"].map(t => [t, new Set()]));
	for (const [method, change] of [["addEventListener", "add"], ["removeEventListener", "delete"]]) {
		const native = container[method];
		container[method] = function (type, fn, options) {
			handlers.get(type)?.[change](fn);
			return native.call(this, type, fn, options);
		};
	}
	for (const [type, fns] of handlers) {
		scene.addEventListener(type, e => {
			if (map._loaded && flat && !ours(e)) for (const fn of [...fns]) fn.call(container, e);
		}, { capture: true, signal: events.signal });
	}

	sync();
	return {
		map, container, tick,
		isFlat: () => flat,
		destroy() {
			events.abort();
			clearTimeout(timer);
			map.remove();
			container.remove();
		},
	};
}
