import type { Trick } from "./logic.js";

// One act a night. Each step is [word, clue, trick]; the last one is always the Rabbit.
export interface Act {
  title: string;
  opener: string;
  steps: Array<[word: string, clue: string, trick: Trick]>;
}

export const ACTS: Act[] = [
  {
    title: "Reindeer Games",
    opener: "door",
    steps: [
      ["deer", "Rudolph, for one", "twins"],
      ["dear", "How a letter starts", "echo"],
      ["read", "What you're doing right now", "shuffle"],
      ["bead", "One of many on an abacus", "switch"],
      ["bed", "Where a river runs", "vanish"],
      ["bowled", "Out, without troubling a fielder", "rabbit"],
    ],
  },
  {
    title: "Good Dog",
    opener: "dog",
    steps: [
      ["god", "Zeus, for one", "mirror"],
      ["good", "What the dog is, yes it is", "conjure"],
      ["wood", "What the stick is made of", "switch"],
      ["weed", "A plant in the wrong place", "twins"],
      ["wed", "Tie the knot", "vanish"],
      ["wanted", "On the poster, dead or alive", "rabbit"],
    ],
  },
  {
    title: "Snow Day",
    opener: "sown",
    steps: [
      ["snow", "Comes down in flakes", "shuffle"],
      ["know", "Have it in your head", "switch"],
      ["no", "A flat refusal", "echo"],
      ["now", "This very second", "conjure"],
      ["won", "Took home the gold", "mirror"],
      ["wanton", "Reckless and wild", "rabbit"],
    ],
  },
  {
    title: "Open Mic",
    opener: "peso",
    steps: [
      ["pose", "Hold it for the camera", "shuffle"],
      ["prose", "Poetry's plain cousin", "conjure"],
      ["probe", "Poke around for answers", "switch"],
      ["be", "'Let it ___'", "escape"],
      ["bee", "The spelling contest", "echo"],
      ["berate", "Give a proper earful", "rabbit"],
    ],
  },
  {
    title: "Lock-In",
    opener: "ink",
    steps: [
      ["inn", "A bed and a pint", "switch"],
      ["in", "Not out", "echo"],
      ["begin", "Get started", "double"],
      ["being", "You're a human one", "shuffle"],
      ["bing", "The Crosby who dreamed of a white Christmas", "vanish"],
      ["bowling", "Knocking pins down with friends", "rabbit"],
    ],
  },
  {
    title: "Royal Court",
    opener: "knee",
    steps: [
      ["keen", "Very eager", "shuffle"],
      ["seen", "Spotted", "switch"],
      ["soon", "Any minute now", "twins"],
      ["son", "A father's boy", "vanish"],
      ["sun", "It gets up before you do", "echo"],
      ["shogun", "Japan's old military boss", "rabbit"],
    ],
  },
  {
    title: "Date Night",
    opener: "tie",
    steps: [
      ["tide", "Comes in and goes out on schedule", "conjure"],
      ["edit", "What every first draft needs", "mirror"],
      ["diet", "It always starts on Monday", "shuffle"],
      ["die", "Half a pair of dice", "vanish"],
      ["pie", "The shepherd's speciality", "switch"],
      ["pirate", "Spends all day talking to a parrot", "rabbit"],
    ],
  },
  {
    title: "Private View",
    opener: "era",
    steps: [
      ["are", "'___ we there yet?'", "mirror"],
      ["acre", "Room enough for a few cows", "conjure"],
      ["care", "What a good nurse takes", "shuffle"],
      ["cure", "What the lab is hunting for", "switch"],
      ["cue", "An actor's signal to speak", "vanish"],
      ["curate", "Decide what hangs in the gallery", "rabbit"],
    ],
  },
  {
    title: "Stock Cupboard",
    opener: "mar",
    steps: [
      ["ram", "A male with a head for doors", "mirror"],
      ["ramp", "The wheelchair's staircase", "conjure"],
      ["pram", "Pushed by the sleep-deprived", "shuffle"],
      ["pray", "Ask the ceiling nicely", "switch"],
      ["pry", "Stick your nose in", "vanish"],
      ["pantry", "Where the tins wait their turn", "rabbit"],
    ],
  },
  {
    title: "Sea Song",
    opener: "saw",
    steps: [
      ["was", "Used to be", "mirror"],
      ["ways", "There's more than one to skin a cat", "conjure"],
      ["sway", "Move like a tree in the wind", "shuffle"],
      ["say", "Get a word in", "vanish"],
      ["shy", "Slow to say hello", "switch"],
      ["shanty", "Sailors haul to it", "rabbit"],
    ],
  },
];
