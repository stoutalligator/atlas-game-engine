// Hand-checked facts that questions filter on, keyed by the banks' labels. Like
// geography.ts: they need no bank refresh, so no answer's familiarity moves.

const set = (list: string) => new Set(list.split("|"));

// ── countries ──

export const ENGLISH_OFFICIAL = set(
  "Antigua and Barbuda|Australia|The Bahamas|Barbados|Belize|Botswana|Burundi|Cameroon|Canada|Dominica|Eswatini|Fiji|The Gambia|Ghana|Grenada|Guyana|India|Ireland|Jamaica|Kenya|Kiribati|Lesotho|Liberia|Malawi|Malta|Marshall Islands|Mauritius|Federated States of Micronesia|Namibia|Nauru|New Zealand|Nigeria|Pakistan|Palau|Papua New Guinea|Philippines|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|Seychelles|Sierra Leone|Singapore|Solomon Islands|South Africa|South Sudan|Sudan|Tanzania|Tonga|Trinidad and Tobago|Tuvalu|Uganda|United Kingdom|United States|Vanuatu|Zambia|Zimbabwe",
);

/** Mali and Burkina Faso (2023) and Niger (2025) dropped French as official. */
export const FRENCH_OFFICIAL = set(
  "Belgium|Benin|Burundi|Cameroon|Canada|Central African Republic|Chad|Comoros|Democratic Republic of the Congo|Republic of the Congo|Djibouti|Equatorial Guinea|France|Gabon|Guinea|Haiti|Ivory Coast|Luxembourg|Madagascar|Monaco|Rwanda|Senegal|Seychelles|Switzerland|Togo|Vanuatu",
);

export const SPANISH_OFFICIAL = set(
  "Argentina|Bolivia|Chile|Colombia|Costa Rica|Cuba|Dominican Republic|Ecuador|El Salvador|Equatorial Guinea|Guatemala|Honduras|Mexico|Nicaragua|Panama|Paraguay|Peru|Spain|Uruguay|Venezuela",
);

export const ARABIC_OFFICIAL = set(
  "Algeria|Bahrain|Chad|Comoros|Djibouti|Egypt|Iraq|Jordan|Kuwait|Lebanon|Libya|Mauritania|Morocco|Oman|Palestine|Qatar|Saudi Arabia|Somalia|Sudan|Syria|Tunisia|United Arab Emirates|Yemen",
);

export const MONARCHIES = set(
  "Andorra|Antigua and Barbuda|Australia|The Bahamas|Bahrain|Belgium|Belize|Bhutan|Brunei|Cambodia|Canada|Denmark|Eswatini|Grenada|Jamaica|Japan|Jordan|Kuwait|Lesotho|Liechtenstein|Luxembourg|Malaysia|Monaco|Morocco|Netherlands|New Zealand|Norway|Oman|Papua New Guinea|Qatar|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Saudi Arabia|Solomon Islands|Spain|Sweden|Thailand|Tonga|Tuvalu|United Arab Emirates|United Kingdom|Vatican City",
);

/** Has staged a Summer or Winter Olympics, under its name then or now. */
export const OLYMPIC_HOSTS = set(
  "Australia|Austria|Belgium|Bosnia and Herzegovina|Brazil|Canada|China|Finland|France|Germany|Greece|Italy|Japan|Mexico|Netherlands|Norway|Russia|South Korea|Spain|Sweden|Switzerland|United Kingdom|United States",
);

// ── U.S. states ──

export interface StateFacts {
  /** Year it joined the Union (ratified the Constitution, for the first 13). */
  joined: number;
  /** States it shares a land or river border with (corners don't count). */
  borders: number;
  /** On the Atlantic, Pacific, Arctic or Gulf of Mexico. */
  ocean?: boolean;
  /** Which side of the Mississippi River; Louisiana and Minnesota are on both. */
  side?: "east" | "west" | "both";
  /** The capital is also the biggest city. */
  capitalLargest?: boolean;
}

export const STATE_FACTS: Record<string, StateFacts> = {
  Alabama: { joined: 1819, borders: 4, ocean: true, side: "east" },
  Alaska: { joined: 1959, borders: 0, ocean: true, side: "west" },
  Arizona: { joined: 1912, borders: 4, side: "west", capitalLargest: true },
  Arkansas: { joined: 1836, borders: 6, side: "west", capitalLargest: true },
  California: { joined: 1850, borders: 3, ocean: true, side: "west" },
  Colorado: { joined: 1876, borders: 6, side: "west", capitalLargest: true },
  Connecticut: { joined: 1788, borders: 3, ocean: true, side: "east" },
  Delaware: { joined: 1787, borders: 3, ocean: true, side: "east" },
  Florida: { joined: 1845, borders: 2, ocean: true, side: "east" },
  Georgia: { joined: 1788, borders: 5, ocean: true, side: "east", capitalLargest: true },
  Hawaii: { joined: 1959, borders: 0, ocean: true, side: "west", capitalLargest: true },
  Idaho: { joined: 1890, borders: 6, side: "west", capitalLargest: true },
  Illinois: { joined: 1818, borders: 5, side: "east" },
  Indiana: { joined: 1816, borders: 4, side: "east", capitalLargest: true },
  Iowa: { joined: 1846, borders: 6, side: "west", capitalLargest: true },
  Kansas: { joined: 1861, borders: 4, side: "west" },
  Kentucky: { joined: 1792, borders: 7, side: "east" },
  Louisiana: { joined: 1812, borders: 3, ocean: true, side: "both" },
  Maine: { joined: 1820, borders: 1, ocean: true, side: "east" },
  Maryland: { joined: 1788, borders: 4, ocean: true, side: "east" },
  Massachusetts: { joined: 1788, borders: 5, ocean: true, side: "east", capitalLargest: true },
  Michigan: { joined: 1837, borders: 3, side: "east" },
  Minnesota: { joined: 1858, borders: 4, side: "both" },
  Mississippi: { joined: 1817, borders: 4, ocean: true, side: "east", capitalLargest: true },
  Missouri: { joined: 1821, borders: 8, side: "west" },
  Montana: { joined: 1889, borders: 4, side: "west" },
  Nebraska: { joined: 1867, borders: 6, side: "west" },
  Nevada: { joined: 1864, borders: 5, side: "west" },
  "New Hampshire": { joined: 1788, borders: 3, ocean: true, side: "east" },
  "New Jersey": { joined: 1787, borders: 3, ocean: true, side: "east" },
  "New Mexico": { joined: 1912, borders: 4, side: "west" },
  "New York": { joined: 1788, borders: 5, ocean: true, side: "east" },
  "North Carolina": { joined: 1789, borders: 4, ocean: true, side: "east" },
  "North Dakota": { joined: 1889, borders: 3, side: "west" },
  Ohio: { joined: 1803, borders: 5, side: "east", capitalLargest: true },
  Oklahoma: { joined: 1907, borders: 6, side: "west", capitalLargest: true },
  Oregon: { joined: 1859, borders: 4, ocean: true, side: "west" },
  Pennsylvania: { joined: 1787, borders: 6, side: "east" },
  "Rhode Island": { joined: 1790, borders: 2, ocean: true, side: "east", capitalLargest: true },
  "South Carolina": { joined: 1788, borders: 2, ocean: true, side: "east" },
  "South Dakota": { joined: 1889, borders: 6, side: "west" },
  Tennessee: { joined: 1796, borders: 8, side: "east", capitalLargest: true },
  Texas: { joined: 1845, borders: 4, ocean: true, side: "west" },
  Utah: { joined: 1896, borders: 5, side: "west", capitalLargest: true },
  Vermont: { joined: 1791, borders: 3, side: "east" },
  Virginia: { joined: 1788, borders: 5, ocean: true, side: "east" },
  Washington: { joined: 1889, borders: 2, ocean: true, side: "west" },
  "West Virginia": { joined: 1863, borders: 5, side: "east", capitalLargest: true },
  Wisconsin: { joined: 1848, borders: 4, side: "east" },
  Wyoming: { joined: 1890, borders: 6, side: "west", capitalLargest: true },
};

// ── chemical elements, by atomic number ──

/** Named after a person, or after a real place (Earth, not planets or myths). */
export const NAMED_AFTER_PERSON_OR_PLACE = new Set([
  12, 21, 29, 31, 32, 38, 39, 44, 62, 63, 64, 65, 67, 68, 69, 70, 71, 72, 75, 84, 87, 95, 96, 97,
  98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117,
  118,
]);

/** No stable isotope: technetium, promethium and everything from polonium up. */
export const radioactive = (atomicNumber: number) =>
  atomicNumber === 43 || atomicNumber === 61 || atomicNumber >= 84;
