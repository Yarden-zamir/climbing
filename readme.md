# Onion Climbers

The app of our climbing club: the crew with their skills and levels, the albums of our climbs, the places we go to, memes, and a diagram of what we know.

**[climbing.yarden-zamir.com](https://climbing.yarden-zamir.com)** · [onion-climbers.com](https://onion-climbers.com)

Everybody can read it. Members add things, change their own, and can get notifications. The app installs on a phone and starts without a connection.

## Run it on your computer

You need Node 24 or later.

```sh
git clone https://github.com/Yarden-zamir/climbing
cd climbing
npm ci --prefix club
npm run --prefix club build
npm run --prefix club sample
```

The last command starts a club with made-up people and prints its address. The [readme of the club](club/README.md) says how to change the app, how to check it, and how somebody becomes a member.

## What is where

| Where | What |
| --- | --- |
| [club/](club/README.md) | The app: one Active Site of [kitshn](https://github.com/Yarden-zamir/kitshn). It runs in the browser. kitshn stores the data and checks every request |
| [worker/](worker/README.md) | A small Worker for the two jobs that a site cannot do: read an album page of Google Photos, and send notifications |
| [kitshn.recipe.ts](kitshn.recipe.ts) | What kitshn runs, and at which addresses |
| [scripts/snapshot_knowledge.py](scripts/snapshot_knowledge.py) | Draws the picture of the knowledge page from [Excalidraw](https://link.excalidraw.com/readonly/AtAowLIPvMThzN3XHsEf). A [workflow](.github/workflows/knowledge-snapshot.yml) runs it every day |

[Every pull request is checked](.github/workflows/check.yml). A merge to `main` [releases](.github/workflows/kitshn.yml) the Worker and then the club.

## License

[MIT](LICENSE)

## Credits

[Google Photos](https://photos.google.com/) for the albums, [Excalidraw](https://excalidraw.com/) for the diagram, [OpenStreetMap](https://www.openstreetmap.org/copyright) and [Leaflet](https://leafletjs.com/) for the maps, and the font [Poppins](https://fonts.google.com/specimen/Poppins).
