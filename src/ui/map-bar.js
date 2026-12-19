// Time and terrain controls share a single top-centre slot. Empty space
// between and beside the bars stays available for map gestures.
export function mountMapBar(map, bar) {
	const container = map.getContainer();
	let dock = container.querySelector(":scope > .dw-map-bars");
	if (!dock) {
		dock = document.createElement("div");
		dock.className = "dw-map-bars";
		dock.style.cssText = "position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1160;" +
			"display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;" +
			"width:clamp(240px,calc(100% - 104px),720px);max-width:calc(100% - 12px);max-height:calc(100% - 24px - var(--dw-toolbar-space, 50px) - env(safe-area-inset-bottom, 0px))";
		container.appendChild(dock);
	}
	Object.assign(bar.style, {
		pointerEvents: "auto", background: "rgba(255,255,255,.95)", borderRadius: "6px",
		boxShadow: "0 1px 6px rgba(0,0,0,.35)", boxSizing: "border-box", maxWidth: "100%",
	});
	dock.appendChild(bar);
	return () => {
		bar.remove();
		if (!dock.childElementCount) dock.remove();
	};
}
