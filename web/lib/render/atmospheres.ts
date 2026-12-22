/** Sky, light and land palettes. Each campaign gets the light it is remembered for. */
import { Color, Vector3 } from 'three';

export type TreeKind = 'conifer' | 'broadleaf' | 'palm';

interface AtmosphereSpec {
  /** Sun azimuth (deg from north) and elevation (deg). */
  sun: [number, number];
  sunColor: string;
  sunPower: number;
  zenith: string;
  horizon: string;
  haze: string;
  /** Haze thickness, 1 = smoky evening. */
  hazeDensity: number;
  ambient: number;
  exposure: number;
  /** High smoke deck cover, 0–1. */
  deck: number;
  grass: [string, string];
  soil: string;
  rock: string;
  canopy: string;
  water: string;
  trees: TreeKind[];
  /** Daylight photogrammetry is multiplied by this to match the sky. */
  photoTint: string;
}

const SPECS: Record<string, AtmosphereSpec> = {
  default: { sun: [250, 13], sunColor: '#ffcf9e', sunPower: 3.3, zenith: '#4a6c9a', horizon: '#dcae84', haze: '#a3988e', hazeDensity: 0.7, ambient: 1, exposure: 1, deck: 0.5, grass: ['#50632e', '#7f7a42'], soil: '#6b543a', rock: '#77706a', canopy: '#27391d', water: '#1c2f33', trees: ['conifer', 'broadleaf'], photoTint: '#ffd2a8' },
  // Dawn on the ridge, amber light under a black column.
  paradise: { sun: [108, 11], sunColor: '#ffc68e', sunPower: 3.6, zenith: '#4c6b96', horizon: '#e6ae7c', haze: '#a39689', hazeDensity: 0.72, ambient: 1, exposure: 1.02, deck: 0.62, grass: ['#566331', '#8a7d45'], soil: '#7a5535', rock: '#80756a', canopy: '#2a3b1e', water: '#20302f', trees: ['conifer', 'conifer', 'broadleaf'], photoTint: '#ffc795' },
  // Wind-scoured dusk over dry cane grass and palms.
  lahaina: { sun: [268, 8], sunColor: '#ffb48c', sunPower: 3.4, zenith: '#3f5790', horizon: '#eea27e', haze: '#a98f8c', hazeDensity: 0.55, ambient: 0.95, exposure: 1.05, deck: 0.35, grass: ['#8a7840', '#a8904e'], soil: '#83502f', rock: '#5d504a', canopy: '#3a4a22', water: '#1b3a48', trees: ['palm', 'broadleaf'], photoTint: '#ffc0a0' },
  // "The Beast": boreal spruce beneath an orange-black ceiling.
  fortmcmurray: { sun: [235, 15], sunColor: '#ffb070', sunPower: 3.0, zenith: '#4b515e', horizon: '#d6864e', haze: '#92745f', hazeDensity: 0.95, ambient: 0.9, exposure: 1.05, deck: 0.85, grass: ['#465a2a', '#6c6d38'], soil: '#5c4a36', rock: '#6b6864', canopy: '#1d3018', water: '#2a2a26', trees: ['conifer'], photoTint: '#ffb27a' },
  // Yellow noon haze over floodplain.
  pantanal: { sun: [300, 34], sunColor: '#ffe0a0', sunPower: 3.3, zenith: '#6f8794', horizon: '#dcc68e', haze: '#bfae88', hazeDensity: 0.9, ambient: 1.05, exposure: 0.95, deck: 0.4, grass: ['#6c7a30', '#93923e'], soil: '#7a6340', rock: '#7a7464', canopy: '#33491d', water: '#4a4a30', trees: ['broadleaf', 'palm'], photoTint: '#ffe9bd' },
  // Night above the city: moonlight, and everything else lit by fire.
  chongqing: { sun: [150, 38], sunColor: '#8fb0e8', sunPower: 0.85, zenith: '#070c1c', horizon: '#241f33', haze: '#2b2530', hazeDensity: 0.7, ambient: 0.5, exposure: 1.5, deck: 0.7, grass: ['#4a5a34', '#5c6440'], soil: '#5a4a3a', rock: '#66625f', canopy: '#25391f', water: '#0c1420', trees: ['broadleaf', 'conifer'], photoTint: '#5f719c' },
  // Pale sun through overcast, cool rock and dead spruce.
  saxon: { sun: [215, 27], sunColor: '#ffe3c4', sunPower: 2.5, zenith: '#7e8c98', horizon: '#c9c2b6', haze: '#a4a5a5', hazeDensity: 0.85, ambient: 1.05, exposure: 0.95, deck: 0.75, grass: ['#59663a', '#7a7a4c'], soil: '#75654c', rock: '#8f8574', canopy: '#2b3d26', water: '#26343a', trees: ['conifer', 'conifer', 'broadleaf'], photoTint: '#f4efe6' },
  // The red sky of New Year's Eve.
  blacksummer: { sun: [285, 9], sunColor: '#ff8a5a', sunPower: 3.3, zenith: '#5a3a40', horizon: '#d14a24', haze: '#96523c', hazeDensity: 0.8, ambient: 1.25, exposure: 1.35, deck: 0.7, grass: ['#6e6636', '#8c7a44'], soil: '#8a4f30', rock: '#6f5f56', canopy: '#3a4527', water: '#33201c', trees: ['broadleaf'], photoTint: '#ff9a72' },
};

export interface Atmosphere {
  sunDir: Vector3;
  sunColor: Color;
  zenith: Color;
  horizon: Color;
  haze: Color;
  hazeDensity: number;
  ambient: number;
  exposure: number;
  deck: number;
  grassA: Color;
  grassB: Color;
  soil: Color;
  rock: Color;
  canopy: Color;
  water: Color;
  trees: TreeKind[];
  photoTint: Color;
}

export function atmosphereFor(scenarioId?: string): Atmosphere {
  const s = SPECS[scenarioId ?? 'default'] ?? SPECS.default;
  const az = (s.sun[0] * Math.PI) / 180, el = (s.sun[1] * Math.PI) / 180;
  return {
    sunDir: new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)),
    sunColor: new Color(s.sunColor).multiplyScalar(s.sunPower),
    zenith: new Color(s.zenith),
    horizon: new Color(s.horizon),
    haze: new Color(s.haze),
    hazeDensity: s.hazeDensity,
    ambient: s.ambient,
    exposure: s.exposure,
    deck: s.deck,
    grassA: new Color(s.grass[0]),
    grassB: new Color(s.grass[1]),
    soil: new Color(s.soil),
    rock: new Color(s.rock),
    canopy: new Color(s.canopy),
    water: new Color(s.water),
    trees: s.trees,
    photoTint: new Color(s.photoTint),
  };
}
