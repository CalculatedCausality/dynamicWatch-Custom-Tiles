// Add-on entry, for Google Maps and the hidden Waze token frame.

import { start } from "../main.js";
import { ready } from "./gm.js";

ready.then(start);
