# AI Web Studio - Preview Proxy

## Architecture

Cloudflare Tunnel -> Nginx Preview Proxy -> Generated Websites

## Runtime directory

/home/sdlc/preview-proxy

## Deployment

For a new server, copy this configuration to the runtime directory:

mkdir -p ~/preview-proxy
cp -a deploy/preview-proxy/. ~/preview-proxy/

cd ~/preview-proxy
docker compose up -d

## Configuration

- Nginx listens on 127.0.0.1:9000.
- Cloudflare wildcard routes point to port 9000.
- Data Service generates website routes automatically.
- Generated routes are not stored in Git.
- Update the Data Service volume mount if the runtime path changes.
- Cloudflare Tunnel credentials must be configured separately.
