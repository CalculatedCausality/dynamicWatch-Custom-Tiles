import assert from "node:assert/strict";
import { test } from "node:test";
import { photoNote } from "../src/lidar/panel.js";

test("photo lookup notes explain when the pinned photo is not at this point", () => {
	assert.equal(photoNote([], "", ""), "No photos found at this point.");
	assert.equal(photoNote([], "1994_aerial", "Aerial photo"), "No photos found here. Keeping Aerial photo.");
	assert.equal(photoNote([], "1994_aerial", ""), "No photos found here. Keeping 1994_aerial.");
	assert.equal(photoNote([{ id: "2022_aerial" }], "2022_aerial", "Aerial photo"), "");
	assert.equal(photoNote([{ id: "2022_aerial" }], "1994_aerial", "Aerial photo"),
		"Keeping Aerial photo (not listed here). Pick another or gaps show terrain.");
});
