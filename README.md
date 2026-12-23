# Horse simulator

A realistic 3D horse that runs in the browser: <https://kylodren.github.io/horse-simulator/>

The horse is made entirely in code, with no outside model files. It has a 39-bone skeleton, five gaits (stand, walk, trot, canter, gallop), sprung tendons, linked stifle and hock joints, a simulated mane and tail, and goofy buck teeth.

- **Landscape:** ride through open grassland, alone or with up to five more horses that keep pace with yours. Use + and − to add horses or send them away.
- **Showcase:** study the horse up close, with preset views, slow motion and an exact speed slider.
- **Skeleton:** in either view, see through the horse to its moving bones, tendons and ligaments.
- **Holiday outfit:** in either view, dress the horses for Christmas. Yours wears a Santa hat and the others wear antlers, and their bells jingle when sound is on.

## Controls

| Action | Keyboard and mouse | Touch |
|---|---|---|
| Faster / slower | W / S, or 1–5 for a gait | Gait buttons |
| Steer | A / D or left / right arrows | On-screen arrows |
| Look around | Drag | Drag |
| Zoom | Scroll | Pinch |

## Run it locally

Needs Node 24.

```bash
npm install
npm run dev
```

`npm run bake` rebuilds the horse mesh (`public/data/horse.bin`) after a change to the body shape in `bake/sdf.mjs`. Every push to `main` rebuilds and deploys the site.

Built with [three.js](https://threejs.org) and [Vite](https://vite.dev).
