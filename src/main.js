import runtime from "./game-runtime.js";
import { createGame } from "./game/game.js";
import tweaksManifest from "./tweaks.json";
import assetsManifest from "./assets.json";
import "./styles.css";

const app = document.querySelector("#app");
const ready = await runtime.ready();
const tweaks = await runtime.tweaks.init(tweaksManifest);
const assets = Object.keys(assetsManifest).length > 0
  ? await runtime.assets.register(assetsManifest)
  : undefined;

const game = createGame({ mount: app, sdk: runtime, ready, tweaks, assets });
game.start();
