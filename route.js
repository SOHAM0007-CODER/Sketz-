// The road, the hills beside it and the bay below. Everything in the world is placed from these functions.
export const routeLength = 1500;
export const shoulder = 4.1;
export const cliffEdge = 4.86;
export const seaLevel = -46;

export const roadX = (d) => 40 * Math.sin(d / 97) + 15 * Math.sin(d / 46 + .6);
export const roadY = (d) => 90 - .078 * d + 2.6 * Math.sin(d / 83) + .5 * Math.sin(d / 31);
export const roadTangent = (d) => (roadX(d + 1) - roadX(d - 1)) * .5;
export const roadSlope = (d) => (roadY(d + 1) - roadY(d - 1)) * .5;
export const roadBend = (d) => (roadTangent(d + 4) - roadTangent(d - 4)) / 8;
// Widen the horizontal slice where the road runs diagonally, so its true width stays constant.
export const spread = (d) => Math.sqrt(1 + roadTangent(d) ** 2);
export const worldX = (d, offset) => roadX(d) + offset * spread(d);

export const shoreline = (d) => 58 + (roadY(d) - seaLevel) * 1.25 + 20 * Math.sin(d / 71) + 9 * Math.sin(d / 27);

export function terrainHeight(d, offset) {
  const base = roadY(d) - .16;
  const width = Math.abs(offset);
  if (width < 4.4) return base;
  if (offset < 0) {
    const w = width - 4.4;
    const near = 1.5 * (1 - Math.exp(-w / 3.4)) + .5 * Math.sin(d / 9) * Math.min(1, w / 9);
    const rise = (1 - Math.exp(-w / 95)) * (46 + 20 * Math.sin(d / 118 + w / 90) + 11 * Math.sin(d / 47 - w / 33));
    return base - .25 + near + rise + .8 * Math.sin(d / 13 + w / 7) * Math.min(1, w / 20);
  }
  const shore = shoreline(d);
  const drop = roadY(d) - seaLevel;
  const u = (width - 4.4) / (shore - 4.4);
  if (u > 1) return seaLevel - Math.min(9, (width - shore) * .16);
  const bank = 3.4 * (1 - Math.exp(-(width - 4.4) / 3.2));
  const fall = (drop - 3.4) * (u * .72 + .28 * u * u);
  const bumps = (2.6 * Math.sin(d / 26 + width / 14) + 1.2 * Math.sin(d / 11 - width / 8)) * Math.sin(Math.PI * Math.min(1, u)) * Math.min(1, width / 30);
  return base - bank - fall + bumps;
}

// The same functions for shaders.
export const routeGLSL = `
  float roadX(float d) { return 40.0 * sin(d / 97.0) + 15.0 * sin(d / 46.0 + .6); }
  float roadY(float d) { return 90.0 - .078 * d + 2.6 * sin(d / 83.0) + .5 * sin(d / 31.0); }
  float shoreDistance(vec2 p) {
    float d = -p.y;
    float t = 40.0 / 97.0 * cos(d / 97.0) + 15.0 / 46.0 * cos(d / 46.0 + .6);
    float offset = (p.x - roadX(d)) / sqrt(1.0 + t * t);
    return offset - (58.0 + (roadY(d) - (${seaLevel.toFixed(1)})) * 1.25 + 20.0 * sin(d / 71.0) + 9.0 * sin(d / 27.0));
  }
`;

export const wetPatches = [
  [38, -.4, 40, 4.6], [104, 2.0, 34, 2.6], [178, -1.2, 62, 4.8], [262, 1.9, 30, 2.4], [336, -.2, 78, 5.2],
  [438, -2.2, 34, 2.4], [512, .3, 70, 4.9], [606, 2.1, 36, 2.6], [688, -.6, 88, 5.2], [792, -1.9, 38, 2.7],
  [872, .4, 74, 5.0], [968, 1.8, 40, 2.7], [1050, -.3, 92, 5.2], [1160, -2.0, 36, 2.6], [1238, .2, 80, 5.0],
  [1336, 1.7, 42, 2.8], [1424, -.2, 84, 5.2], [1530, 0, 60, 5.0],
].map(([at, offset, length, width]) => ({ at, offset, length, width }));

export const isWet = (d, lateral) => wetPatches.some(({ at, offset, length, width }) =>
  ((d - at) / (length * .5)) ** 2 + ((lateral - offset) / width) ** 2 < .62);

export const gatePositions = [[120, -1], [300, 1], [470, -1], [660, 1], [850, -1], [1010, 1], [1190, -1], [1370, 1]]
  .map(([distance, side]) => ({ distance, side }));
export const conePositions = [[215, -1.9], [395, .4], [570, -1.9], [745, 1.6], [925, -.6], [1110, -1.9], [1290, 1.2]]
  .map(([distance, lateral]) => ({ distance, lateral }));
// Oncoming traffic, listed by the point where it meets the player.
export const trafficPositions = [[165, "truck"], [360, "car"], [545, "van"], [710, "truck"], [900, "car"], [1075, "van"], [1230, "car"], [1410, "truck"]]
  .map(([meet, kind]) => ({ meet, kind, lateral: 2.0 }));

export function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
