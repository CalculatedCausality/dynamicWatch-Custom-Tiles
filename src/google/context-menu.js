// Google's right-click (or long-press) menu starts with the coordinates. Add an
// entry that opens the location details the layers already know how to fill in:
// parcel and sales, mining, tracks, geology, historic map sheets and so on.
export function watchContextMenu(map, getApp) {
	const isPoint = text => /^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/.exec(text || "");

	function open(lat, lng) {
		const pod = document.createElement("div");
		pod.className = "popup-on-location";
		const title = document.createElement("div");
		title.id = "waypoint-popup-title";
		title.textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
		pod.append(title);
		L.popup({ maxWidth: 320, minWidth: 220 }).setLatLng([lat, lng]).setContent(pod).openOn(map);
	}

	return {
		destroy() { document.querySelectorAll(".dw-g-details").forEach(e => e.remove()); },
		tick() {
			const app = getApp();
			if (!app || !app._ctrl._layers.some(({ layer }) => map.hasLayer(layer))) return;
			for (const menu of document.querySelectorAll('[role="menu"]')) {
				const items = menu.querySelectorAll('[role^="menuitem"]');
				const point = isPoint(items[0]?.textContent);
				if (!point || !items[1] || !menu.getClientRects().length || menu.querySelector(".dw-g-details")) continue;
				const item = items[1].cloneNode(true);
				for (const name of ["jsaction", "data-index", "ved", "vet"]) item.removeAttribute(name);
				item.classList.add("dw-g-details");
				let text = item;
				while (text.firstElementChild) text = text.firstElementChild;
				text.textContent = "Layer details here";
				const run = e => {
					e.preventDefault();
					e.stopPropagation();
					const now = isPoint(menu.querySelector('[role^="menuitem"]')?.textContent) || point;
					menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
					open(Number(now[1]), Number(now[2]));
				};
				item.addEventListener("click", run);
				item.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") run(e); });
				items[0].after(item);
			}
		},
	};
}
