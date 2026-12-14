// The public fixture lives in the release. Opening a page never seeds a database or calls a hook.
const people = [
  ["Mina Vale", "Belay", "Lead", "Anchors"],
  ["Leo Brook", "Belay", "Lead"],
  ["Ari Fern", "Belay", "Bouldering"],
  ["Jules Moss", "Belay"],
  ["Rae Park", "Bouldering"],
  ["Nico Lake", "Belay", "Lead", "Rappel"],
];
const crags = [
  ["Sunset Ridge", "A west-facing wall above the valley.", "Follow the ridge trail.", 32.74, 35.07, "Morning"],
  ["Juniper Cove", "Short routes above the water.", "Walk past the old jetty.", 32.6, 34.92, "Afternoon"],
  ["Moonstone", "A cluster of granite boulders.", "Take the forest path.", 32.86, 35.22, "All day"],
];
const trips = [
  ["Golden hour", "Our first evening outside.", "2026-03-18", [0, 1, 3]],
  ["Sea breeze", "A quiet morning on the slabs.", "2026-04-11", [0, 1, 2, 5]],
  ["One more try", "A weekend on the boulders.", "2026-05-23", [2, 3, 4, 5]],
  ["Above the clouds", "Back on the ridge at sunset.", "2026-06-12", [0, 2, 3, 5]],
];

function sample(kind, i, data, createdAt = Date.UTC(2026, 2, i + 1)) {
  return { id: `sample-${kind}-${i}`, sample: true, createdAt, updatedAt: createdAt, createdBy: null, data };
}

export const samples = {
  crew: people.map(([name, ...skills], i) => sample("crew", i, {
    name, skills, achievements: i % 2 ? [] : ["First outdoor climb"], tags: [],
    homeLocations: [crags[i % crags.length][0]], imageUrl: `/sample/face-${i}.svg`,
  })),
  locations: crags.map(([name, description, approach, latitude, longitude, shade], i) =>
    sample("location", i, { name, description, approach, latitude, longitude, attributes: { Shade: shade } })),
  albums: trips.map(([title, description, dateIso, group], i) => {
    const imageUrl = `/sample/trip-${i}.svg`;
    const date = new Date(dateIso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    return sample("album", i, {
      title, description, dateIso, date, url: imageUrl, imageUrl, location: crags[i % crags.length][0],
      crew: group.map(index => people[index][0]),
    }, Date.parse(dateIso));
  }),
  memes: [0, 1].map(i => sample("meme", i, { imageUrl: `/sample/meme-${i}.svg` })),
};
