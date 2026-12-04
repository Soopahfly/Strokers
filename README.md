# Strokers

Strokers is a browser port of **Stroker**, the 1983 Commodore 64 rhythm game by Magic Carpet Software. Play solo to learn the timing, or race a friend in a private two-player room.

![The C64 playfield rendered by the browser port, showing the face, hand, cylinder, and original score panels](docs/c64-playfield.png)

## Run locally

Use **Node.js 24 LTS**. The app uses Node's built-in SQLite for local rooms and has no npm dependencies.

```sh
git clone https://github.com/Soopahfly/Strokers.git
cd Strokers
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use a different port. The local room database is in memory by default. Set `STROKES_DB` to a file path, such as `./rooms.sqlite`, to keep rooms across restarts.

## How to play

- Use **Q** to move up and **A** to move down. You can also hold the on-screen buttons.
- Alternate in short bursts to build progress through eight stages. Ease off when **PAUSE** appears. Too much continuous movement ends your run early, while a long pause lets progress decay.
- Select **Sound off** to enable the C64-derived lead melody.

### Two-player rooms

1. Select **Create room**, then **Copy invite link**. Your opponent can open the link and select **Join**, or enter the room code manually.
2. Both players select **Ready up**. After a shared countdown, each player has 90 seconds to complete all eight stages.
3. The first player to finish wins. If neither finishes, the higher final stage wins. Equal stages draw.
4. Select **Ready for rematch** after the result to play again in the same room.

To test multiplayer locally, open the same server in two separate browser profiles, or use a regular window and a private window. For remote play, both players need access to the same running deployment. On a private ChatGPT Site, grant your opponent Site access before sharing the room link.

## Build and test

```sh
npm test
npm run build
npm start
```

The tests cover C64 game rules, sprite rendering, cylinder growth, and the room lifecycle. The build emits a server-backed Worker at `dist/server/index.js`. The hosted room API uses a D1 binding named `DB` with the schema in [`drizzle/0000_rooms.sql`](drizzle/0000_rooms.sql). For a hosted deployment, apply that migration and configure the binding before serving the Worker. Serve the page and room API from the same origin. GitHub Pages can serve static files, while multiplayer needs the Worker or the Node server.

## Source guide

| Path | Purpose |
| --- | --- |
| [`game.mjs`](game.mjs) | C64 gameplay translated from the `STROKER2` machine-code routines. Shared by solo and multiplayer. |
| [`rooms.mjs`](rooms.mjs) | Room creation, player input, synchronized rounds, scoring, and rematches. |
| [`public/app.mjs`](public/app.mjs) | Browser controls, sound, and room interface. |
| [`public/c64-video.mjs`](public/c64-video.mjs) | Native 320×200 playfield, C64 palette, PETSCII pixels, and VIC-II sprite compositing. |
| [`graphics/extract.py`](graphics/extract.py) | Extracts the title, playfield, and sprite bytes from the original BASIC listing. |
| [`build.mjs`](build.mjs) and [`local.mjs`](local.mjs) | Worker bundle and local Node server. |

The bundled title and playfield were extracted from the C64 listing using the uppercase/graphics character set. The browser renderer combines them with the original sprite data. To regenerate the bundled graphics, run this from the repository root with your original listing and C64 character ROM:

```sh
python3 graphics/extract.py /path/to/STROKES2.bas.txt /path/to/chargen.bin
```

The browser round uses the 90-second limit from the Spectrum port. Room play and synchronized starts are additions for the web.

## Credits

Original **Stroker** game and artwork © 1983 Magic Carpet Software. Recommended for ages 17+.
