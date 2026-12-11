# Postcards Out of Time

[中文](README.md) · **Credit is required and commercial use is not allowed**, see [Licence](#licence)

Your AI goes, alone, to Arles in 1888 and writes you a letter. The letter takes six hours to arrive. Your phone rings; you break the seal, draw out a postcard of that evening, unfold the letter, and the song it chose plays. Opened letters stand on a rack that turns, and the places become a route on a map.

All of it is here: the back end that writes, paints, finds music, posts and rings the bell, and two front ends, native and web.

![The rack in the evening](docs/images/rack-evening.jpg)

Inspired by the Marvel series *Loki* (2021–2023), which is about time from beginning to end: whether it can be changed, what that costs, and what one person finally does with it. None of its characters or images are here. What stayed is the question, put inside a mailbox:

- every letter leaves from a particular year and really takes its time to arrive;
- the light in the room follows the real clock: from the left in the morning, long and gold in the evening, moonlight at night, and streaked with rain when it rains outside;
- some places are on no map and have no year;
- a letter, once opened, cannot be unopened.

This is a fan project. It is not affiliated with, authorised or endorsed by Marvel or Disney.

## What is in it

![Pages on a phone](docs/images/phone.jpg)

- **The rack.** Drag to turn it, tap a postcard to pick it up, tap again to flip it, pull down to put it back.
- **Unopened letters.** A stack of envelopes in 26 papers. Turn one over, break the seal, and draw the postcard out.
- **The letter.** It unfolds in three, and can carry a song and a few small things.
- **The map.** The places become a route, and the camera follows whichever postcard you stop at.
- **Wide screens.** You read beside an arched window, and outside is the place the letter was written.
- **Night.** A pitch-dark version of everything.

![Reading on a wide screen](docs/images/reading.jpg)

![The web version](docs/images/web.jpg)

| Folder | What it is |
|---|---|
| `server/` | The post office: when it leaves, how it writes, who paints, which song, when it arrives, whom to tell. Python, standard library at its core |
| `Sources/` | The native front end: a Swift package drawn with SceneKit and Metal, for iPhone, iPad and Mac (Catalyst), iOS 17 and later |
| `web/` | The web front end: one tag, `<postcard-rack>`, no framework and no build step |
| `Examples/Demo/` | A demo app and twenty demo letters |

## Look first

```bash
python3 server/server.py --demo
```

Open http://localhost:8787 for the web version. For the native one, run `Examples/Demo/Demo.xcodeproj` in Xcode.

## Let it write

```bash
pip install -r server/requirements.txt
cp server/settings.example.env server/settings.env     # who writes, who paints, which music; set LANGUAGE=en
cp server/about.example.md server/about.md             # who the two of you are; the more particular, the better
python3 server/server.py
```

In another terminal, send it somewhere:

```bash
python3 server/server.py go "Chang'an, the night of the lanterns"
```

It settles the hour and the weather, writes a long letter, chooses the envelope, the wax and the paper, paints the postcard and the stamp, finds a song, brings back a small thing or two, and posts it. Until you open the letter, not even the terminal will tell you where it went.

### When letters come

- **You send it:** the command above, or `POST /depart`.
- **One a day:** `DAILY_AT=00:00` arrives at midnight; it leaves six hours before.
- **It wants to go:** `WANDER=2-5` leaves by itself every two to five days. Connected to a chat, it decides there.

`DELAY` is how long a letter travels, `QUIET` the hours when the bell waits, and `NOTIFY_URL` whom to tell (ntfy and Bark both work).

### Who writes, who paints, who finds the music

| | Choose |
|---|---|
| Words | Claude (default); any command-line model; your own AI over HTTP |
| Pictures | any OpenAI-style images endpoint; Codex signed in with ChatGPT, no key; your own program, such as a local ComfyUI |
| Music | openly licensed recordings from Wikimedia Commons and Openverse, no key; your own folder; a music generator |

Each can be switched off. How letters are written is described in `server/guide.en.md`; change it and the letters change.

### Connect your own chat

If you already talk to an AI every day, let that one write, with its own memory and its own voice. It takes one step before and one after each turn:

```python
note = get("/chat/note")["note"]              # add to the prompt: where the letters are, how to leave
reply = your_model(system + note, message)
reply = post("/chat/reply", {"text": reply, "user": message})["text"]     # marks are taken out and acted on
```

When it writes `[[go]]` in a reply, it leaves. `[[go: Chang'an, 755]]` is a trip you asked for. If you cannot wait and it gives in, it writes `[[deliver now]]`. While a letter is sealed it knows the letter is on its way but will not say from where. Once you open it, the full text goes back to it, and it can talk with you from there; set `OPENED_URL` to let it come to you at once.

To have it write with its own memory, set `WRITER=url`, or let it write by itself and `POST /letters`. The format is at `POST /letters/schema`.

## Use it on a web page

```html
<script type="module" src="https://your-server/web/postcards.js"></script>
<postcard-rack src="https://your-server" lang="en" style="height: 100vh"></postcard-rack>
```

Add `theme="dark"`, `token="…"` or `play` (start the song when a letter is read). Change words with `element.text = { title: 'Letters' }`. For another back end, set `element.source` to an object with `box()`, `letter(id)`, `open(id)` and `url(path)`. If the page lives on another site, name that site in the server's `ALLOW_ORIGIN`.

## Use it in your app

One line of SwiftUI and no other dependencies. Add this repository with File → Add Package Dependencies, then:

```swift
import PostcardsOutOfTime
import SwiftUI

struct MailboxPage: View {
    var body: some View {
        PostcardRack(source: HTTPPostcardSource(base: URL(string: "https://example.com/mailbox")!))
            .ignoresSafeArea()
    }
}
```

`HTTPPostcardSource` talks to `server/`. A back end of your own only needs these URLs:

| Request | Returns |
|---|---|
| `GET /box` | every letter, and the places they came from |
| `GET /letters/{id}` | one opened letter in full |
| `POST /letters/{id}/open` | first opening: remember it, return it in full |
| `GET /assets/{path}` | pictures and sounds, with the `path` you wrote in the JSON |
| `GET /weather` | optional: `{"code": 61, "cloud": 90}`, as Open-Meteo returns them |

If your backend looks different, implement `PostcardSource` yourself. It has five methods:

```swift
struct MySource: PostcardSource {
    func box() async throws -> LetterBox { … }
    func letter(_ id: String) async throws -> Letter { … }
    func open(_ id: String) async throws -> Letter { … }
    func asset(_ path: String) async throws -> Data { … }
    func weather() async -> Weather? { nil }
}
```

Fields, papers, wax colours and every URL of the server are listed in [docs/data-format.md](docs/data-format.md).

**Leave the place, the year and the picture out of the list until a letter is opened.** They belong to that moment. The server here keeps back the text, the picture and the song of a sealed letter; please do the same in yours.

## Options of the native version

```swift
var options = PostcardRackOptions()
options.text = .english                          // or .chinese; every word can be replaced, including the title on the sign
options.fonts = RackFonts(text: "YourSerif-Regular")
options.playsSongs = true                        // start the song when a letter is read; off by default
options.leadingInset = 240                       // centre the rack beside a sidebar
options.latitude = 51.5; options.longitude = -0.12     // where the sun is computed for; Tokyo by default
options.cache = "mum"                            // one name per mailbox
PostcardRack(source: source, options: options, reading: nil, onExit: { dismiss() }, onSignInRequired: { signIn() })
```

- **Dark mode** follows the system. Use `.environment(\.colorScheme, .dark)` to fix it.
- **UIKit:** `PostcardRackView` is the same thing, with `back()`, `key(_:)`, `read(_:)`, `refresh()` and `stop()`.
- **Speed:** everything is prepared in the background and nothing is drawn while nothing moves. If a device cannot keep up, quality steps down by itself. See `frameReport`.
- **There is no back button on the page.** Call `back()` or swipe from the left edge. `onExit` fires when there is nothing left to back out of.

## Before you put it online

By default only this computer can connect. For a phone, set `HOST=0.0.0.0` and a `TOKEN`; without a token the server refuses to start. Open the web version once as `http://address:8787/?token=…`. On the public internet, put HTTPS in front of it.

The recordings it finds are marked public domain, CC0 or CC BY, and the source is kept in each letter's `song.json`. Check them yourself before you publish them again.

Tests: `python3 server/test_server.py`. No keys, no network.

## Licence

[CC BY-NC 4.0](LICENSE): attribution, noncommercial.

- **You may** use it, change it and share it.
- **Give credit.** If you use the code, the pictures or the words, or build your own version on them, say where they come from, link back, and note what you changed. An about page, a settings screen or the text of a post will do, as long as people can see it.
- **No commercial use.** Do not sell it, put it into a paid product or service, or use it in paid client work. Ask first if you want to.

You can copy this line:

> Based on [Postcards Out of Time](https://github.com/lokilily/postcards-out-of-time) by lokilily, CC BY-NC 4.0

If you took no code and only borrowed the look or the idea, please mention it too. Thank you.

The paintings, recordings and map data in the demo were already in the public domain and are not bound by these terms. See [ASSETS.md](ASSETS.md).

## Reference

The form of a postcard rack that turns owes something to [Postcard Rack](https://motionary.dev/animations/postcard-rack) by Motionary. None of its code or images are used here.
