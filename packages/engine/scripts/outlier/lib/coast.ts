// How far a place is from the sea, from Natural Earth's 1:10m coastline (public
// domain). Large lakes aren't coast. Downloaded once.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UA = "AtlasBlackSwanPipeline/0.1 (question builder for a quiz game)";
const DIR = join("scripts", "outlier", ".cache", "naturalearth");
const FILE = join(DIR, "ne_10m_coastline.geojson");
const URL_ =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_coastline.geojson";
const KM_PER_DEGREE = 111.2;

type Segment = [number, number, number, number];

/** A test for "within `km` of the coast" (km up to 50). */
export async function coastline(): Promise<
  (latitude: number, longitude: number, km: number) => boolean
> {
  if (!existsSync(FILE)) {
    console.log("  downloading the Natural Earth coastline (about 10 MB)");
    const res = await fetch(URL_, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`coastline download ${res.status}`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(`${FILE}.part`, Buffer.from(await res.arrayBuffer()));
    renameSync(`${FILE}.part`, FILE);
  }
  const map = JSON.parse(readFileSync(FILE, "utf-8")) as {
    features: Array<{ geometry: { coordinates: Array<[number, number]> } }>;
  };
  // Segments by 1° square, so only the nearby ones are measured.
  const grid = new Map<string, Segment[]>();
  for (const f of map.features) {
    const line = f.geometry.coordinates;
    for (let i = 1; i < line.length; i++) {
      const s: Segment = [line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]];
      for (let x = Math.floor(Math.min(s[0], s[2])); x <= Math.floor(Math.max(s[0], s[2])); x++)
        for (let y = Math.floor(Math.min(s[1], s[3])); y <= Math.floor(Math.max(s[1], s[3])); y++) {
          const key = `${x},${y}`;
          const list = grid.get(key);
          if (list) list.push(s);
          else grid.set(key, [s]);
        }
    }
  }
  return (latitude, longitude, km) => {
    // Degrees of longitude narrow toward the poles.
    const narrow = Math.max(0.1, Math.cos((latitude * Math.PI) / 180));
    const reachX = Math.ceil(km / (KM_PER_DEGREE * narrow));
    const x0 = Math.floor(longitude);
    const y0 = Math.floor(latitude);
    for (let x = x0 - reachX; x <= x0 + reachX; x++)
      for (let y = y0 - 1; y <= y0 + 1; y++)
        for (const [ax, ay, bx, by] of grid.get(`${x},${y}`) ?? []) {
          // Distance from the place to the segment, on a flat map around it.
          const px = (ax - longitude) * narrow;
          const py = ay - latitude;
          const dx = (bx - ax) * narrow;
          const dy = by - ay;
          const t = Math.max(0, Math.min(1, -(px * dx + py * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(px + t * dx, py + t * dy) * KM_PER_DEGREE <= km) return true;
        }
    return false;
  };
}
