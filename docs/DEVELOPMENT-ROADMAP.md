# Strokers development roadmap

Status: Docker and NAS deployment is available. The remaining sections describe proposed features. Preserve the original C64 graphics, sound, timing and classic solo mode. Build in stages, with tests and separate implementation branches.

## 1. Docker and NAS deployment

See the [deployment guide](DEPLOYMENT.md) for the implemented setup.

- Node.js 24 LTS, existing build script and local server, no external npm dependencies.
- Add Dockerfile, compose.yaml, .dockerignore and deployment documentation.
- Run as non-root, expose container port 3000 (suggested host port 8085), persist STROKES_DB=/data/rooms.sqlite in a named volume.
- GitHub Actions: run tests, build AMD64 and ARM64 images, publish to ghcr.io/soopahfly/strokers on main updates.
- Support Synology Container Manager, QNAP Container Station, Portainer and Ubuntu.
- The container smoke test checks non-root execution, room persistence across recreation, two-player readiness, and configured HTTPS origin validation.

## 2. Private rooms and lobby
- Implemented optional host-defined access codes across all multiplayer modes. Invite links contain the random room ID.
- Implemented salted PBKDF2 hashes, a per-room attempt limit with concurrent reservations, and access-code-free reconnection with the original seat token.
- Apply to every multiplayer mode; retain two-hour inactivity expiry.
- Added optional nicknames in lobbies, brackets, and standings. Remaining work includes broader spectator support and host kick/lock controls. No accounts, tracking, advertising or external service dependencies.
- Test wrong/missing codes, correct codes, reconnects, throttling and existing standard rooms.

Guided practice now offers an untimed round with direction cues and charge feedback using the classic game rules.

## 3. Game mode architecture
Separate mode rules from shared gameplay and room lifecycle. Each mode defines player limits, timing, scoring, elimination, winning conditions and spectator behaviour. Keep existing Head to Head, Free-for-All, Soggy Biscuit and Tournament working unchanged.

**Implemented:** Spin the Bottle with balanced random selection, spectator views, and a first-to-five score. Circle Jerk co-op and seven individual Arcade challenges are also implemented. The remaining team and elimination modes follow separately.

### Additional modes
| Mode | Players | Proposed rules |
| --- | --- | --- |
| Marathon | 2–8 | Last surviving player wins; progressively harder timing. |
| Relay | 4–8 | Implemented. Two equal teams of 2–4, with handoffs at 3/8, 5/8 and 7/8. |
| Sudden Death | 2–8 | One timing mistake eliminates a player. |
| Gentleman's Agreement | 2–8 | Finish closest to 60 seconds without a visible clock. |
| Handicap | 2–8 | Experienced players face tighter timing windows. |
| Synchronised Strokers | 2–8 | Implemented. Move together to reach 8/8 with at least 75% team accuracy. |
| The Tease | 2–8 | Maintain progress just below completion for as long as possible. |
| Blind Stroker | 2–8 | Hide progress indicators; rely on animation and sound. |
| Premature Elimination | 3–8 | Implemented. First finisher goes out. Simultaneous finishes replay. If no one finishes, the player who moved least goes out. |
| Stroker Roulette | 3–8 | Randomly changing timing requirements, with fair shared conditions. |

### Spin the Bottle
3–8 players. Virtual table with C64-style pixel bottle and seating. Server randomly selects two distinct players, animates two spins, then starts a head-to-head battle while everyone else spectates. Winner earns a point; repeat until target score (suggested five). Offer true random and balanced random selection favouring underplayed participants.
Implemented variants:
- Classic Bottle: two random competitors each round.
- King of the Wrist: winner stays, random challenger.
- Double Trouble: four selected for 2v2 relay.
- Bottle Roulette: random competitors and eligible game mode.
- Grudge Match: previous loser chooses next opponent.
Reuse tournament spectator and active-pair logic where practical. Define ties, disconnects and fair participation.

### Mum's Coming! (adult-themed comedy mode)
Solo implemented: a 60-second round with a proximity meter, variable approach speed, false alarms and a two-second open door. Charge still drains while waiting. Any movement while the door is open ends the attempt.
Multiplayer implemented: 3–8 players, one designated inspector role (Mum), others compete. No proximity bar. Inspector sees selectable doors but not live input or momentum; selects a player to inspect. Target receives brief visual/audio warning and must react. Rotate inspector each round.
Timing: 750 ms warning, 2 s door-open duration with 167 ms release grace, 8 s global cooldown, 20 s same-target cooldown and a 90 s round. The warning is private to the target and the inspector receives no live player game state.
Optional abilities: knock, false alarm, double check (longer cooldown), Tea's Ready (global distraction), sneak (shorter warning).
Role scores track catch rate and completion rate across rotations. All competitors are adults; keep presentation non-explicit.

## 4. Party Championship
Implemented for independent scoring formats. Hosts choose 3, 5, 7 or 10 rounds and select formats in listed or shuffled order. The schedule filters formats by player count. First place earns N points, second earns N-1, and tied players receive equal points for their shared rank. The room shows cumulative points and crowns joint champions for a tied series. A fresh championship can start in the same room.
Spin the Bottle and Bottle Roulette use balanced pair selection across both formats. The winner earns N points, the runner-up earns N-1, and spectators earn N-0.5. Everyone earns the midpoint in a draw. Mum’s Coming multiplayer remains a standalone mode.

## 5. Awards and polish
Proposed awards: Golden Wrist (champion), One Pump Wonder (shortest failed attempt), Iron Wrist (longest survival), Rhythmically Challenged (most timing mistakes), Professional Time Waster (most inactivity), Mother's Little Angel (never caught), Paranoid Wreck (unnecessary stops), Busted (first caught), Suspicious Mother (unsuccessful inspections), Not Under My Roof (all caught).
C64 palette and pixel menus, responsive controls, reconnect handling, latency tests, spectator views and accessible sound/visual cues.

## Implementation checklist
- [ ] Docker and CI publishing
- [ ] Private rooms and authentication tests
- [ ] Lobby, nicknames and spectators
- [ ] Modular game-mode interface and regression tests
- [ ] Ten additional modes
- [ ] Spin the Bottle and variants
- [ ] Mum's Coming solo and multiplayer
- [ ] Party Championship and scoring
- [ ] Awards and polish

## Developer handoff
Read README.md, game.mjs, rooms.mjs, tournament.mjs, public/app.mjs, local.mjs and build.mjs before editing. Use Node.js 24. Run npm test and npm run build before submitting changes. Keep both Node/SQLite and Worker/D1 compatibility. Do not replace original assets or rewrite the classic game unnecessarily. Proposed timing and scoring values require playtesting. Implement one phase at a time and document decisions.
