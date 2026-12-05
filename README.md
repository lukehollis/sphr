![SPHR logo](https://github.com/user-attachments/assets/bcc6126e-4c6d-48ec-ac76-7018d6149043)

[![Self-host: get a copy](https://img.shields.io/badge/Self--host-Get_a_copy-e03c31)](https://lukehollis.gumroad.com/l/sphr)
[![Live version](https://img.shields.io/badge/Live_version-spacery.dev-e03c31)](https://spacery.dev/)
[![Live demo (E57)](https://img.shields.io/badge/LIVE_DEMO-E57_observatory-e03c31)](https://app.spacery.dev/s/bc8d61ff42cf/loomis-michael-telescope-observatory)
[![Live demo (3DGS)](https://img.shields.io/badge/LIVE_DEMO-3DGS_garden-e03c31)](https://app.spacery.dev/?demo=garden)

# SPHR

> [!IMPORTANT]
> **SPHR is no longer developed as open source.** Because of the proliferation of AI tools, we cannot continue open source development.
>
> If you want to self-host, you can simply [buy a copy here](https://lukehollis.gumroad.com/l/sphr). For hosted spaces, use [spacery.dev](https://spacery.dev/).

SPHR is a 3D space viewer you can host yourself. It is built for lidar scans, 3D Gaussian Splatting (3DGS) captures, and 360 image or video tours, and it runs entirely in the browser. Point it at your own scans and serve tours from your own domain.

- **[LIVE DEMO (E57)](https://app.spacery.dev/s/bc8d61ff42cf/loomis-michael-telescope-observatory)**: a campus observatory converted from a Matterport E57 export.
- **[LIVE DEMO (3DGS)](https://app.spacery.dev/?demo=garden)**: a garden captured as 3D Gaussian splats.
- **[Get started with your agent](https://spacery.dev/#start)**: add the Spacery MCP server to Claude, Codex, Grok, Antigravity or Meta Muse and your agent uploads a capture from your computer and publishes it as a space. Setup for agents is at [spacery.dev/agents.md](https://spacery.dev/agents.md).

<!-- VIDEOS -->

**Walk a lidar scan, then fly out to the dollhouse.** A Matterport E57 export of a campus observatory, imported into a walkable tour.

https://github.com/user-attachments/assets/925e1824-8350-4ae9-ae51-ad3dd8997967

**Walk through Gaussian splats.** Free movement on the Big Sur coast, captured as 3DGS.

https://github.com/user-attachments/assets/8f081945-1d72-43c7-9eed-849446247ae3

**Guided tours on any capture.** A step-by-step tour of a garden splat, with captions and camera moves.

https://github.com/user-attachments/assets/aa6a3643-4c7d-4419-a62e-04e86b7fb7ce

**360° photo tours.** A narrated tour of the Great Sphinx of Giza that moves between panoramas.

https://github.com/user-attachments/assets/bea9d220-b664-4976-8af8-7742c09fedfd

<!-- /VIDEOS -->

## What it renders

- 3D Gaussian splats in `.splat`, `.ply`, `.spz`, `.ksplat`, `.sog` and `.rad`
- lidar and Matterport E57 scans, imported into a complete walkable tour
- 360 photos and video, with mesh-based transitions between panoramas
- GLB models, lights and annotations in a scene graph over any capture
- Mattertag-style tags and labels with text, photos, video and links
- guided tours and scavenger hunts with text, audio, model reveals and camera moves
- skyboxes, effects, and first-person, orbit and VR views

## Matterport E57 migration

SPHR imports a Matterport export ZIP or E57 into a complete local tour. The importer derives image orientation from camera poses, preserves meters, fuses measured depth into a dollhouse mesh, and validates every scan before publishing.

## Get SPHR

- **Self-host it:** [buy a copy](https://lukehollis.gumroad.com/l/sphr) and get the full source code to run on your own server and domain. SPHR is actively maintained, and new versions come to your copy.
- **Let us host it:** upload a capture at [spacery.dev](https://spacery.dev/).

## License

SPHR is proprietary software. Copyright © 2024–2026 Luke Hollis. All rights reserved. Each [self-hosted copy](https://lukehollis.gumroad.com/l/sphr) comes with the SPHR License.

If SPHR is useful to your research, please cite it:

```bibtex
@misc{hollis2024sphr,
  author = {Luke Hollis},
  title = {SPHR - Spatial Human Reality in a web browser},
  year = {2024},
  publisher = {GitHub},
  journal = {GitHub repository},
  howpublished = {\url{https://github.com/lukehollis/sphr}}
}
```

## Contact

Questions, or want more information about anything? Write to [lhollis@g.harvard.edu](mailto:lhollis@g.harvard.edu).
