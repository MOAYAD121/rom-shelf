"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const LB = require("../assets/launchbox.js");

test("banner and cart fanart are read from the supplemental media index", () => {
  const previous = global.window;
  global.window = {
    CLASSICS_MEDIA: {
      "131": {
        gameplay: ["one.png", "two.png", "three.png"],
        banner: ["banner.jpg"],
        fanart: ["wallpaper.jpg"],
        cartArt: ["cart.png"]
      },
      "999": { disc: ["disc.png"] },
      __art: { "atari5200|pacman": { cover: "pac5200.jpg" } },
      __byTitle: { "theactivationdecathlon": "decathlon.jpg" }
    }
  };
  try {
    const game = { gamesDbId: "131", screenshotGameplay: ["one.png"], fanartBackground: ["wallpaper.jpg"] };
    assert.deepEqual(LB.getBanner(game), ["https://images.launchbox-app.com/banner.jpg"]);
    assert.deepEqual(LB.getFanartCartFront(game), ["https://images.launchbox-app.com/cart.png"]);
    assert.deepEqual(LB.getScreenshotGameplay(game), [
      "https://images.launchbox-app.com/one.png",
      "https://images.launchbox-app.com/two.png",
      "https://images.launchbox-app.com/three.png"
    ]);
  } finally {
    global.window = previous;
  }
});

test("missing box art falls back to exact title and platform artwork", () => {
  const previous = global.window;
  global.window = {
    CLASSICS_MEDIA: {
      __art: { "atari5200|pacman": { cover: "pac5200.jpg" } },
      __byTitle: { "theactivationdecathlon": "decathlon.jpg" }
    }
  };
  try {
    assert.deepEqual(LB.titleArt({ title: "Pac-Man", platform: "atari5200" }), ["https://images.launchbox-app.com/pac5200.jpg"]);
    assert.equal(LB.displayCover({ title: "Pac-Man", platform: "atari5200" }), "https://images.launchbox-app.com/pac5200.jpg");
    assert.deepEqual(LB.titleArt({ title: "The Activation Decathlon", platform: "atari5200" }), ["https://images.launchbox-app.com/decathlon.jpg"]);
  } finally {
    global.window = previous;
  }
});

test("disc art is available when cart fanart is missing", () => {
  const previous = global.window;
  global.window = { CLASSICS_MEDIA: { "999": { disc: ["disc.png"] } } };
  try {
    const game = { gamesDbId: "999", screenshotGameplay: ["only.png"] };
    assert.deepEqual(LB.getFanartCartFront(game), []);
    assert.deepEqual(LB.getDisc(game), ["https://images.launchbox-app.com/disc.png"]);
    assert.deepEqual(LB.getScreenshotGameplay(game), ["https://images.launchbox-app.com/only.png"]);
    assert.deepEqual(LB.getBanner(game), []);
  } finally {
    global.window = previous;
  }
});
