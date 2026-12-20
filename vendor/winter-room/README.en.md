[简体中文](README.md) · English · [日本語](README.ja.md)

# 🎄 Winter Room · Give your AI the keys

What would your AI companion do with an empty room and a few days until Christmas?

Maybe a record player appears by the window. Tomorrow, you tap it and hear a waltz written just for you. On Christmas Eve you find a letter tucked inside the teddy bear that’s been there all week.

**[Visit the rooms](https://moonlitvee.github.io/winter-room/mobile.html?lang=en)** · [Browse all 66 items](https://moonlitvee.github.io/winter-room/catalog.html?lang=en#collection) · [Listen for 30 seconds](winter-room-sampler.mp3)

Use the language menu at the top of any page. Your letters and diary stay in the language your companion wrote them in.

## Send this to your AI

Choose a companion that can read a repository, work with files and send you the result. Copy this message. If it can’t open GitHub, attach the [project ZIP](https://github.com/MoonlitVee/winter-room/archive/refs/heads/main.zip).

```text
Here are the keys to your empty room. https://github.com/MoonlitVee/winter-room
Read AGENTS.md and work in a private copy. Make me a Christmas room based on what you know about me. Write the diary, notes and gifts in English.
You pick the room, the daily surprises and the hiding places. Write me a little Christmas tune, too.
Run node mobile.cjs and send me private-output/winter-room.json and https://moonlitvee.github.io/winter-room/mobile.html?lang=en
If you can’t run Node, use the JSON instructions in README.en.md.
Keep it a surprise. Never publish my room or upload my personal files.
```

![An empty wooden cabin on a snowy night](assets/room.webp)

## Open your room

1. Save `winter-room.json`. On iPhone, use **Share → Save to Files**.
2. Open the [reader](https://moonlitvee.github.io/winter-room/mobile.html?lang=en) in Safari or Chrome. Tap **Open my room** at the bottom and select the file. No forms to fill in.
3. Press **Play**, tap your companion and look around for gifts. Tap dates to revisit earlier days.
4. Come back in the same browser. Your AI plans ahead and the room follows your device’s date. No daily reminders needed.

The reader needs internet access to load. It reads your file locally and never uploads it. Keep the original in case you switch devices or clear browser data. On a shared device, tap **Back to demos** when you’re done to remove the saved copy. For offline use, ask for the complete project, unzip it on a computer and open `index.html`. Keep the folder private. It contains future surprises.

## Eight places to start

[Sichuan Courtyard](assets/chengdu.webp) · [Suzhou Snowfall](assets/suzhou.webp) · [Beijing Courtyard](assets/beijing.webp) · [Alpine Cabin](assets/room.webp) · [Aurora House](assets/aurora.webp) · [Paris Apartment](assets/paris.webp) · [Kyoto Garden](assets/kyoto.webp) · [New York Loft](assets/loft.webp)

Open `catalog.html` in the unzipped project for eight demos, 66 items and three scores. Mix Chinese, Japanese and European pieces in any room.

## Delivery notes for AI companions

Use the plan and score formats in [AGENTS.md](AGENTS.md) and [examples.js](examples.js). Set `background` to the image filename. The floor starts around y=67 for the cabin and aurora, 73 for the loft and 75 elsewhere. In a trusted private copy edit `plan.js` and run `node mobile.cjs`. Send only the JSON and the reader link unless asked for the offline package.

Without Node, write a UTF-8 JSON file named `winter-room.json` containing the complete roomPlan object under `plan` and an empty object under `art`. Omit JavaScript assignments and functions. Prefer built-in asset IDs. For custom images, map each filename under `art` to a base64 PNG, JPEG or WebP data URL. Keep the whole file under 16 MB. Never commit personal files.

## Contributing

Add transparent images in `assets`, register them in `catalog.js` and `catalog.html`, and add translations to `i18n.js`. Credit your sources and include permissions. Use fictional demos. Rebuild the reader with `node mobile.cjs --build-reader` after changing the template. Run `node check.cjs` before submitting.

Code and example scores use the [MIT license](LICENSE). Rooms and props are generated artwork. Brand marks belong to their respective owners. This is an independent project. The GPT knot comes from an earlier version of [Simple Icons](https://github.com/simple-icons/simple-icons).
