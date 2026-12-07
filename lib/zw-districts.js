/**
 * Zimbabwe districts -> approximate coordinates of the district's main town / centre.
 *
 * Why this exists: sign-up stores districts as codes ("gokwe-north", "mount-darwin", "ump") and many rural
 * districts (Bikita, Buhera, Zaka, Mudzi ...) are not places OpenWeatherMap can find by name, so a name search
 * answered "city not found" (404) and the dashboard showed "Weather unavailable - Status 404".
 * Asking OpenWeatherMap by coordinates always works.
 *
 * The coordinates are approximate (nearest town centre, about 1 decimal place of accuracy is plenty for a
 * weather reading) and were written from general knowledge, not taken from an official gazetteer.
 * A farmer's own saved GPS position, when they have one, is always preferred over this table.
 */
'use strict';

// slug -> [latitude, longitude, display name]
const ZW_DISTRICTS = {
  'beitbridge':     [-22.22, 30.00, 'Beitbridge'],
  'bikita':         [-20.08, 31.65, 'Bikita'],
  'bindura':        [-17.30, 31.33, 'Bindura'],
  'binga':          [-17.62, 27.33, 'Binga'],
  'bubi':           [-19.65, 28.80, 'Bubi'],
  'buhera':         [-19.33, 31.43, 'Buhera'],
  'bulawayo':       [-20.15, 28.58, 'Bulawayo'],
  'bulilima':       [-20.48, 27.82, 'Bulilima'],
  'chegutu':        [-18.13, 30.15, 'Chegutu'],
  'chikomba':       [-19.02, 30.88, 'Chikomba'],
  'chimanimani':    [-19.80, 32.87, 'Chimanimani'],
  'chipinge':       [-20.19, 32.62, 'Chipinge'],
  'chirumhanzu':    [-19.28, 30.53, 'Chirumhanzu'],
  'chitungwiza':    [-18.01, 31.08, 'Chitungwiza'],
  'chivi':          [-20.55, 30.70, 'Chivi'],
  'chiredzi':       [-21.05, 31.67, 'Chiredzi'],
  'epworth':        [-17.89, 31.15, 'Epworth'],
  'gokwe-north':    [-18.22, 28.93, 'Gokwe North'],
  'gokwe-south':    [-18.35, 28.95, 'Gokwe South'],
  'goromonzi':      [-17.85, 31.37, 'Goromonzi'],
  'guruve':         [-16.65, 30.70, 'Guruve'],
  'gutu':           [-19.65, 31.15, 'Gutu'],
  'gwanda':         [-20.94, 29.00, 'Gwanda'],
  'gweru':          [-19.45, 29.82, 'Gweru'],
  'harare':         [-17.83, 31.05, 'Harare'],
  'hurungwe':       [-16.82, 29.70, 'Hurungwe'],
  'hwange':         [-18.37, 26.50, 'Hwange'],
  'hwedza':         [-18.62, 31.57, 'Hwedza'],
  'insiza':         [-20.55, 29.30, 'Insiza'],
  'kariba':         [-16.52, 28.80, 'Kariba'],
  'kwekwe':         [-18.93, 29.81, 'Kwekwe'],
  'lupane':         [-18.93, 27.80, 'Lupane'],
  'makonde':        [-17.36, 30.20, 'Makonde'],
  'makoni':         [-18.53, 32.13, 'Makoni'],
  'mangwe':         [-20.60, 28.00, 'Mangwe'],
  'marondera':      [-18.19, 31.55, 'Marondera'],
  'masvingo':       [-20.07, 30.83, 'Masvingo'],
  'matobo':         [-20.55, 28.50, 'Matobo'],
  'mazowe':         [-17.50, 30.97, 'Mazowe'],
  'mberengwa':      [-20.48, 29.92, 'Mberengwa'],
  'mbire':          [-16.25, 30.40, 'Mbire'],
  'mhondoro-ngezi': [-18.35, 30.10, 'Mhondoro-Ngezi'],
  'mount-darwin':   [-16.77, 31.58, 'Mount Darwin'],
  'mudzi':          [-17.00, 32.65, 'Mudzi'],
  'murehwa':        [-17.65, 31.78, 'Murehwa'],
  'mutare':         [-18.97, 32.67, 'Mutare'],
  'mutasa':         [-18.60, 32.70, 'Mutasa'],
  'mutoko':         [-17.40, 32.22, 'Mutoko'],
  'muzarabani':     [-16.75, 31.10, 'Muzarabani'],
  'mwenezi':        [-21.35, 30.75, 'Mwenezi'],
  'nkayi':          [-19.00, 28.90, 'Nkayi'],
  'nyanga':         [-18.22, 32.75, 'Nyanga'],
  'rushinga':       [-16.77, 32.27, 'Rushinga'],
  'sanyati':        [-18.25, 29.35, 'Sanyati'],
  'seke':           [-18.05, 31.05, 'Seke'],
  'shamva':         [-17.32, 31.57, 'Shamva'],
  'shurugwi':       [-19.67, 30.00, 'Shurugwi'],
  'tsholotsho':     [-19.77, 27.75, 'Tsholotsho'],
  'umguza':         [-19.95, 28.40, 'Umguza'],
  'umzingwane':     [-20.28, 28.93, 'Umzingwane'],
  'ump':            [-17.65, 32.15, 'Uzumba-Maramba-Pfungwe'],
  'zaka':           [-20.32, 31.47, 'Zaka'],
  'zvimba':         [-17.60, 30.45, 'Zvimba'],
  'zvishavane':     [-20.33, 30.03, 'Zvishavane']
};

// Spellings that differ from the slug (login.html stores the Zvimba option as "zvimbav").
const ALIASES = { 'zvimbav': 'zvimba', 'wedza': 'hwedza', 'uzumba-maramba-pfungwe': 'ump', 'gokwe': 'gokwe-north' };

/** "Gokwe North", "gokwe_north", "Hwedza (Wedza)", "Zaka District" -> "gokwe-north", "hwedza", "zaka" */
function slugify(s) {
  const t = String(s == null ? '' : s).toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\bdistrict\b|\brural\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ALIASES[t] || t;
}

/** { lat, lon, name } for a known district, or null. */
function lookupDistrict(input) {
  const hit = ZW_DISTRICTS[slugify(input)];
  return hit ? { lat: hit[0], lon: hit[1], name: hit[2] } : null;
}

/** Accept a coordinate pair only if both are finite numbers in range (they come from the query string). */
function parseCoords(lat, lon) {
  if (lat == null || lon == null || lat === '' || lon === '') return null;
  const a = Number(lat), b = Number(lon);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lon: b };
}

module.exports = { ZW_DISTRICTS, slugify, lookupDistrict, parseCoords };
