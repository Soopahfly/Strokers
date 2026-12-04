# Docker and NAS deployment

Strokers runs as a single Node.js 24 container. It serves the game and room API together on container port `3000`. A named Docker volume keeps the SQLite database across container restarts and upgrades.

## Ubuntu or another Docker host

From a checkout of the repository, run:

```sh
docker compose up -d --build
docker compose ps
```

Open `http://<host-lan-ip>:8085` from each player's device on your network. Open the game using that same address before creating a room, so the invite points to an address other players can reach.

| Setting | Default | Purpose |
| --- | --- | --- |
| `STROKES_PORT` | `8085` | Port published on the host. |
| `STROKES_BIND_ADDRESS` | `0.0.0.0` | Set `127.0.0.1` when only a reverse proxy on the same host needs access. |
| `STROKES_IMAGE_TAG` | `latest` | Registry image tag when pulling instead of building. |
| `PUBLIC_ORIGIN` | Empty | Set to the exact external HTTP or HTTPS origin when serving through a reverse proxy. |

Set these in a project-local `.env` or in the shell before running Compose. The service listens on port `3000` inside the container. The Compose volume is named `rooms` and mounts at `/data`.

## Install a published image

The GitHub workflow builds images for **Linux AMD64 and ARM64** when a change lands on `main`. It publishes `latest` and `sha-<full-commit>` tags to `ghcr.io/soopahfly/strokers`. If the package is private, sign in to GHCR with an account that has package read access.

From the repository directory, pull and start the image:

```sh
docker compose pull
docker compose up -d --no-build
```

For a NAS or Portainer installation that pulls directly from the registry, create a project, application, or stack from this Compose file:

```yaml
services:
  strokers:
    image: ghcr.io/soopahfly/strokers:latest
    restart: unless-stopped
    ports:
      - "8085:3000"
    environment:
      STROKES_DB: /data/rooms.sqlite
    volumes:
      - rooms:/data
volumes:
  rooms:
```

- **Synology Container Manager:** Create a **Project** using the Compose YAML.
- **QNAP Container Station:** Create an **Application** using the Compose YAML.
- **Portainer:** Add a **Stack** using the web editor and deploy it.

Check that the NAS uses a 64-bit AMD64 or ARM64 Linux container engine. Open the NAS's LAN address on port `8085` once the service is running. Change the host-side port if another service already uses it.

## HTTPS reverse proxy

Point the proxy at port `8085` on the Docker host. If the proxy runs on the host, this example keeps the upstream port on loopback:

```dotenv
STROKES_BIND_ADDRESS=127.0.0.1
PUBLIC_ORIGIN=https://strokers.example.com
```

If the proxy shares a Docker network with the service, it can use `http://strokers:3000` directly. Serve the game at the root of a dedicated hostname and forward both the game assets and `/api/` to the same upstream. Set `PUBLIC_ORIGIN` to the exact browser-visible scheme, hostname, and port, with no path. For example, use `https://strokers.example.com:8443` if visitors use that port.

The room API compares the browser's `Origin` with the configured public origin. The Node server uses `PUBLIC_ORIGIN` as its canonical origin behind the proxy. Keep credentials and access restrictions, if needed, at the reverse proxy or network layer. The self-hosted site is reachable by anyone who can reach the server. Hosts can require a separate access code when creating rooms.

## Update and keep room data

Run `docker compose pull && docker compose up -d --no-build` for registry deployments, or `git pull && docker compose up -d --build` for source builds. Keep the same Compose project name and `rooms` volume when upgrading. A normal `docker compose down` preserves the named volume. The `-v` option removes it and its room database. The server still expires inactive rooms after two hours.

Use `docker compose logs strokers` to inspect startup and request errors. For persistent storage, prefer the named volume. A custom bind mount at `/data` must be writable by the image's non-root user (UID 1000).
