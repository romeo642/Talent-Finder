/** Starts the page. Plans live in config.js as PLANS. */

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
