// Names people really type that the sources don't list, by bank and label.
// Hand-picked, so short forms ("NYC") are allowed here although the fetch drops
// them. Apply to the database with `outlier:aliases`; a bank refresh adds them too.

export const EXTRA_ALIASES: Record<string, Record<string, string[]>> = {
  countries: {
    "Dominican Republic": ["Dominican Rep"],
  },
  "us-states": {
    "North Carolina": ["N Carolina"],
    "South Carolina": ["S Carolina"],
    "North Dakota": ["N Dakota"],
    "South Dakota": ["S Dakota"],
    "West Virginia": ["W Virginia", "West Virg"],
    "New Hampshire": ["N Hampshire"],
    "New Mexico": ["N Mexico"],
    "Rhode Island": ["Rhode"],
    Massachusetts: ["Massachusets", "Massachussetts"],
  },
  cities: {
    "New York City": ["NYC"],
    "Los Angeles": ["LA"],
    "San Francisco": ["SF", "San Fran"],
    "Washington, D.C.": ["DC"],
    "Ho Chi Minh City": ["Saigon"],
    Mumbai: ["Bombay"],
    Kyiv: ["Kiev"],
    Yangon: ["Rangoon"],
    Chennai: ["Madras"],
    Philadelphia: ["Philly"],
    "Las Vegas": ["Vegas"],
  },
  "sports-teams": {
    "Manchester United": ["Man United", "Man Utd", "Man U"],
    "Manchester City": ["Man City"],
    "FC Barcelona": ["Barcelona", "Barca"],
    "Paris Saint-Germain FC": ["PSG", "Paris SG"],
    "Inter Milan": ["Inter"],
    "Juventus FC": ["Juventus", "Juve"],
    "FC Bayern Munich": ["Bayern Munich", "Bayern"],
    "Atlético Madrid": ["Atleti"],
    "Tottenham Hotspur": ["Tottenham"],
    "New York Yankees": ["Yanks"],
  },
  "video-games": {
    "League of Legends": ["LoL"],
    "World of Warcraft": ["WoW"],
    "Call of Duty": ["COD"],
  },
  films: {
    "The Godfather Part II": ["Godfather 2", "The Godfather 2", "Godfather Part 2"],
    "Terminator 2: Judgment Day": ["T2"],
    "The Lord of the Rings: The Fellowship of the Ring": ["Fellowship of the Rings"],
  },
  animals: {
    Kangaroo: ["Roo"],
  },
};

/** An entity's aliases with the hand-picked ones for its label added. */
export function withExtraAliases(bank: string, label: string, aliases: readonly string[]) {
  const extra = EXTRA_ALIASES[bank]?.[label] ?? [];
  const seen = new Set([label, ...aliases].map((a) => a.toLowerCase()));
  return [...aliases, ...extra.filter((a) => !seen.has(a.toLowerCase()))];
}
