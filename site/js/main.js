/** Starts the page. Prices and countries live in config.js as COUNTRY_FEES. */

import { MESSAGES } from "./config.js";
import { fillLists, loadSchemaText, say, wireShareLinks } from "./ui.js";

fillLists();
wireShareLinks();
loadSchemaText();

try {
  const { bind } = await import("./actions.js");
  bind();
} catch (ignore) {
  say(MESSAGES.libraryMissing);
}
