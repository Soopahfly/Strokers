# Strokers

Strokers is a browser port of **Stroker**, the 1983 Commodore 64 rhythm game by Magic Carpet Software. Play solo to learn the timing, or create a private room for a race, party round, or tournament with up to eight players.

![The C64 playfield rendered by the browser port, showing the face, hand, cylinder, and original score panels](docs/c64-playfield.png)

## Run locally

Use **Node.js 24 LTS**. The app uses Node's built-in SQLite for local rooms and has no npm dependencies.

```sh
git clone https://github.com/Soopahfly/Strokers.git
cd Strokers
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to use a different port. The local room database is in memory by default. Set `STROKES_DB` to a file path, such as `./rooms.sqlite`, to keep rooms across restarts.

## Run with Docker

```sh
docker compose up -d --build
```

Open [http://localhost:8085](http://localhost:8085). The Compose setup stores rooms in a persistent volume. See the [deployment guide](docs/DEPLOYMENT.md) for NAS installation, registry images, and HTTPS configuration.

The footer shows the release version and an eight-character build ID. Two deployments with the same version can have different build IDs if their code or artwork differs.

## How to play

- Use **Q** or **Up** to move up and **A** or **Down** to move down. You can also hold the on-screen buttons.
- Alternate in short bursts to build progress through eight stages. Ease off when **PAUSE** appears. Too much continuous movement ends your run early, while a long pause lets progress decay.
- Select **Sound off** to enable the C64-derived lead melody.
- Choose **Guided practice** for an untimed round with reverse and release cues and a meter for the next growth step. The guide waits for your first input. **Classic solo** uses the original countdown.

### Mum’s Coming!

Reach stage 8 in 60 seconds. Watch the footsteps meter, release the controls before the door opens, and wait until it closes. Some approaches are false alarms.

### Multiplayer rooms

| Format | Players | How it works |
| --- | ---: | --- |
| Head to head | 2 | Both players ready up. First to clear all eight stages wins. |
| Free-for-all | 3–8 | Everyone races on one countdown. If nobody clears all eight stages, the highest stage wins. Equal results share a rank. |
| Soggy Biscuit | 4–8 | The full 90 seconds run even after a player finishes. Finishers rank by time, then other players rank by progress. Everyone tied for last gets a biscuit badge. |
| Tournament | 4–8 | Single-elimination bracket with byes when needed. Two players play each match while everyone else watches. Tied matches replay. |
| Mum’s Coming! | 3–8 | One rotating inspector checks doors. Targets get a private warning to stop moving. Role scores track catch and completion rates. |
| Party Championship | 3–8 | Pick 3, 5, 7 or 10 rounds in listed or shuffled order. Points carry across rounds, with tied players earning equal points for their place. Bottle rounds pick two competitors and give spectators the midpoint score. |
| Spin the Bottle | 3–8 | The host spins to pick two players. Everyone else watches their duel. The selection favours players who have played fewer rounds. First to five wins takes the series. |
| Relay | 4, 6 or 8 | Two teams race to stage 8, handing off at stages 3, 5 and 7. |
| Premature Elimination | 3–8 | The first finisher goes out. If nobody finishes, the least active player goes out. Last player standing wins. |
| Circle Jerk | 3–8 | One shared cylinder and one active player at a time. Each growth step passes control clockwise, with a short handoff pause. The team wins together at stage 8. |

Spin the Bottle offers Balanced Bottle (favours players with fewer turns), Classic Bottle (random pairing), King of the Wrist (winner stays), Double Trouble (2v2 relay), Bottle Roulette (random round rules), and Grudge Match (the previous loser picks the next opponent). Each winning teammate earns a point in Double Trouble. A draw awards no points. In Grudge Match, the host can spin again after a draw or if the chooser disconnects.

**Arcade challenges** share the original C64 movement and charge rules, with these scoring changes:

| Format | Players | Goal |
| --- | ---: | --- |
| Marathon | 2–8 | Outlast everyone as the fatigue limit tightens. Five seconds without movement eliminates you. |
| Sudden Death | 2–8 | Survive the stricter timing. Pushing past a travel limit, reaching the danger threshold, or pausing for 1¼ seconds eliminates you. |
| Gentleman's Agreement | 2–8 | Finish closest to 60 seconds with the clock hidden. |
| Handicap | 2–8 | Race normally. Players can opt into a lower fatigue limit before readying up. |
| The Tease | 2–8 | Hold the longest streak at 7/8. Reaching 8/8 disqualifies you. |
| Blind Stroker | 2–8 | Race with the clock and progress meters hidden until the result. |
| Stroker Roulette | 3–8 | Race as the timing rules change for everyone every 15 seconds. |

1. Enter a nickname if you want one, pick a format, and select **Create room**. For a protected room, tick **Require an access code** and enter a code of 8–64 characters.
2. Select **Copy invite link** and share the link. For protected rooms, give players the access code separately. They enter it before selecting **Join room**. Players can also enter the room ID and access code manually. A player returning in the same browser tab can reuse their seat without re-entering the access code.
3. Everyone selects **Ready up**. Head to head starts automatically. For larger rooms, the host selects **Start match** or **Start tournament** once everyone is ready.
4. After a tournament match, the next pair selects **Ready up**. In Spin the Bottle, the host selects **Spin again** after each duel. A draw awards no point.
5. After a round or tournament, players can ready up again in the same room.

To test multiplayer locally, open the same server in separate browser profiles, or use a regular window and a private window. For remote play, every player needs access to the same running deployment. On a private ChatGPT Site, grant players Site access before sharing the room link.

### Spuff cameo

Win a timed round at stage 8 with two seconds or less left to trigger the cameo. The OptiPlex dev project also shows a manual **Spuff** test button.

## OptiPlex dev deployments

The **Deploy OptiPlex dev** GitHub Actions workflow verifies the selected `main` commit and updates the `optiplex-dev` request tag. A user timer on the OptiPlex polls that tag over HTTPS. The host applies requests from `main` to the existing dev worktree, waits for the container to become healthy, and keeps the dev room volume and HTTPS origin. The timer uses the `strokers-room-test` Compose project on port 8086.

Run this one-time setup on the OptiPlex as the existing account that can run Docker. The dev worktree must be at `~/Strokers-room-test`.

```sh
cd ~/Strokers-room-test
git fetch origin main
git switch --detach FETCH_HEAD
install -Dm755 scripts/optiplex/deploy-dev.sh ~/.local/bin/strokers-deploy-dev
install -Dm644 scripts/optiplex/strokers-dev-deploy.service ~/.config/systemd/user/strokers-dev-deploy.service
install -Dm644 scripts/optiplex/strokers-dev-deploy.timer ~/.config/systemd/user/strokers-dev-deploy.timer
sudo loginctl enable-linger "$(id -un)"
systemctl --user daemon-reload
systemctl --user enable --now strokers-dev-deploy.timer
```

For each update, choose **Actions → Deploy OptiPlex dev → Run workflow** on `main`. GitHub workflow success means a request is queued. Check the dev site's footer for the deployed build or read the OptiPlex deployment log with `journalctl --user -u strokers-dev-deploy -n 30`. The timer retries a failed build. To go back to manual deployments, stop it with `systemctl --user disable --now strokers-dev-deploy.timer`.

## Build and test

```sh
npm test
npm run build
npm start
```

The tests cover C64 game rules, sprite rendering, cylinder growth, the room lifecycle, eight-player races, party rankings, and tournament advancement. The build emits a server-backed Worker at `dist/server/index.js`. The hosted room API uses a D1 binding named `DB` with the schema in [`drizzle/0000_rooms.sql`](drizzle/0000_rooms.sql). For a hosted deployment, apply that migration and configure the binding before serving the Worker. Serve the page and room API from the same origin. GitHub Pages can serve static files, while multiplayer needs the Worker or the Node server.

## Source guide

| Path | Purpose |
| --- | --- |
| [`game.mjs`](game.mjs) | C64 gameplay translated from the `STROKER2` machine-code routines. Shared by solo and multiplayer. |
| [`rooms.mjs`](rooms.mjs) | Room creation, player input, synchronized rounds, scoring, and rematches. |
| [`tournament.mjs`](tournament.mjs) | Single-elimination brackets, byes, and advancement. |
| [`public/app.mjs`](public/app.mjs) | Browser controls, sound, and room interface. |
| [`public/c64-video.mjs`](public/c64-video.mjs) | Native 320×200 playfield, C64 palette, PETSCII pixels, and VIC-II sprite compositing. |
| [`graphics/extract.py`](graphics/extract.py) | Extracts the PETSCII title from the original BASIC listing. |
| [`graphics/pack-playfield.py`](graphics/pack-playfield.py) | Packs screen RAM, colour RAM, and sprite data from an original C64 run. |
| [`build.mjs`](build.mjs) and [`local.mjs`](local.mjs) | Worker bundle and local Node server. |

The title comes from the BASIC listing. The playfield comes from a RAM capture at the start of the original game, at machine-code address `$3230`. The renderer keeps screen codes and colour cells separate, as on the C64. To regenerate these assets, run the following from the repository root with your original listing, RAM capture, and character ROM:

```sh
python3 graphics/extract.py /path/to/STROKES2.bas.txt /path/to/chargen.bin
python3 graphics/pack-playfield.py /path/to/gameplay-ram.bin /path/to/chargen.bin
```

Classic solo uses a 31-second timer, measured by running the original PAL C64 BASIC countdown and rounding to the nearest second. The twelve marks in the countdown column use the write times measured in BASIC. Movement is sampled 12 times per second, matching the C64 interrupt routine. Multiplayer keeps the 90-second online timer and adds synchronized starts.

## Credits

Original **Stroker** game and artwork © 1983 Magic Carpet Software. Recommended for ages 17+.
