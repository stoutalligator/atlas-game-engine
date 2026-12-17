// Wikidata ids shared by the bank fetcher and the question rules.

/** Leagues whose current teams make up the sports-teams grain (ids, for questions too). */
export const LEAGUE_IDS = {
  nfl: "Q1215884",
  nba: "Q155223",
  mlb: "Q1163715",
  nhl: "Q1215892",
  mls: "Q18543",
  wnba: "Q2593221",
  premierLeague: "Q9448",
  laLiga: "Q324867",
  serieA: "Q15804",
  bundesliga: "Q82595",
  ligue1: "Q13394",
} as const;

/**
 * Animal groups a question can ask for, by Wikidata id (each checked against a
 * species in it). Stored as ids: taxon names don't have reliable English labels.
 */
export const ANIMAL_GROUPS = {
  owls: "Q25222", // Strigiformes
  parrots: "Q31431", // Psittaciformes
  waterfowl: "Q21651", // Anseriformes: ducks, geese, swans
  hawks: "Q21736", // Accipitriformes
  falcons: "Q25370", // Falconiformes
  songbirds: "Q25341", // Passeriformes
  cats: "Q25265", // Felidae
  dogs: "Q25324", // Canidae
  carnivorans: "Q25306",
  primates: "Q7380",
  rodents: "Q10850",
  bats: "Q28425",
  whales: "Q160", // Cetacea: whales, dolphins, porpoises
  snakes: "Q25537662",
  turtles: "Q223044",
  sharks: "Q25371", // Chondrichthyes: sharks and rays
  seals: "Q30263", // Pinnipedia: seals, sea lions, walruses
  manatees: "Q25431", // Sirenia: manatees and dugongs
  penguins: "Q12198609", // Sphenisciformes
  elapids: "Q186554", // cobras, mambas, coral snakes
  vipers: "Q163656", // vipers and rattlesnakes
} as const;
