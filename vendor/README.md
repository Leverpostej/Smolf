# Vendored libraries

| File | Library | Version | Source | License |
|---|---|---|---|---|
| `peerjs.min.js` | PeerJS (WebRTC peer-to-peer) | 1.5.5 (pinned) | npm tarball `peerjs-1.5.5.tgz`, `dist/peerjs.min.js` | MIT, see `peerjs.LICENSE` |

The npm tarball's sha512 matched the registry's integrity value
(`sha512-viMUCPDL6CSfOu0ZqVcFqbWRXNHIbv2lPqNbrBIjbFYrflebOjItJ4hPfhjnuUCstqciHVu9vVJ7jFqqKi/EuQ==`).
The only edit is the removed `sourceMappingURL` comment (the map file is not vendored).
It is loaded as a classic script and sets `window.Peer`. By default it signals through the
public PeerJS server (0.peerjs.com) and uses its built-in STUN/TURN list.
