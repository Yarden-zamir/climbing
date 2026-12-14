import { samples } from "./shim/sample.js";

const palettes = [
  ["#ff9463", "#813e62", "#301f42"],
  ["#60d9d0", "#296a89", "#142944"],
  ["#b7abff", "#6856aa", "#27204b"],
  ["#ffc869", "#cd6251", "#552445"],
];
const faces = ["#bc6746", "#f6c89e", "#9a5337", "#f8ad7e", "#633e35", "#ecba90"];
function portrait(i) {
  const [sky, rock, shadow] = palettes[i % palettes.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
    <rect width="128" height="128" fill="${sky}"/>
    <circle cx="64" cy="148" r="61" fill="${rock}"/>
    <path d="M32 56Q31 16 64 16T96 56V67C96 118 32 118 32 67Z" fill="${faces[i]}"/>
    <path d="M31 61Q23 17 62 16T97 61L85 45L32 51" fill="${shadow}"/>
    <path d="M24 48C22 -4 106 -4 103 48L110 54H18Z" fill="${rock}"/>
    <path d="M41 23L47 36M62 20V34M83 23L77 36" stroke="${shadow}" stroke-width="7" stroke-linecap="round"/>
    <circle cx="49" cy="66" r="4"/><circle cx="79" cy="66" r="4"/>
    <path d="M54 82Q64 91 74 82" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none"/>
  </svg>`;
}

function poster(i, caption) {
  const [sky, rock, shadow] = palettes[i % palettes.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="#fff4cf"/></linearGradient></defs>
    <rect width="600" height="800" fill="url(#sky)"/>
    <g transform="${i % 2 ? "translate(600 0) scale(-1 1)" : ""}">
    <circle cx="180" cy="${210 + i * 65}" r="91" fill="#fff3c5"/>
    <path d="M0 420L62 397L117 434L232 366L414 509L600 428V800H0Z" fill="${rock}" opacity=".45"/>
    <path d="M0 485L145 553L351 431L600 600V800H0Z" fill="${rock}"/>
    <path d="M0 594L244 672L350 546L399 429L422 307L465 280L437 201L489 127L511 0H600V800H0Z" fill="${shadow}"/>
    <path d="M493 148L516 264L470 474L550 310L537 127L563 0H528Z" fill="${rock}" opacity=".6"/>
    <path d="M429 287Q365 346 366 405T255 693" fill="none" stroke="#faf4df" stroke-width="4"/>
    <g stroke="${shadow}" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M363 402L402 414L406 454M363 402L340 459L369 493M379 341L336 362L311 335M379 341L407 324L425 286" stroke-width="16"/>
    <path d="M363 401L379 343" stroke-width="34"/></g>
    <circle cx="377" cy="303" r="20" fill="${shadow}"/><path d="M351 300Q371 252 404 300Z" fill="#fff3c5"/>
    </g>
    ${caption ? `<g fill="white" stroke="${shadow}" stroke-width="9" paint-order="stroke" font-family="Arial,sans-serif" font-weight="bold" font-size="46" text-anchor="middle">
      <text x="300" y="90">${caption[0]}</text><text x="300" y="738">${caption[1]}</text></g>` : ""}
  </svg>`;
}

export async function writeArtwork(write) {
  const captions = [["LAST TRY", "47 TRIES AGO"], ["THE VIEW IS NICE", "SO IS THE GROUND"]];
  for (const [kind, render] of Object.entries({ crew: portrait, albums: poster, memes: i => poster(i + 1, captions[i]) })) {
    for (const [i, row] of samples[kind].entries()) await write(row.data.imageUrl.slice(1), render(i));
  }
}
