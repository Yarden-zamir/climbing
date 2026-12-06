import { defineApp } from "kitshn";

// A stateful singleton (one DuckDB with the club's data in /data), so only main deploys and there are no pull
// request previews. Open to everyone through its Room on the kitshn map, as before.
export default defineApp({
  compose: {
    file: "compose.yml",
    hostname: ["climbing.yarden-zamir.com", "onion-climbers.com"],
    runsOn: ["docker"],
  },
});
