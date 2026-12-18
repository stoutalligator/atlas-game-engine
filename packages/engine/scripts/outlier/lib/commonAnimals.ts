// The names people actually say ("dog", "elephant", "shark"). Most are filed in
// Wikidata as common names rather than species, so the species recipe misses
// them. Each entry: English Wikipedia title | class | continents it lives on
// wild (A Africa, S Asia, E Europe, N North America, M South America,
// O Oceania, T Antarctica) | p eats plants, m eats meat | a group for questions.

const LIST = `
Dog|mammal|||
Cat|mammal||m|
Horse|mammal||p|
Cattle|mammal||p|
Sheep|mammal||p|
Goat|mammal||p|
Donkey|mammal||p|
Mule|mammal||p|
Rabbit|mammal|AENM|p|
Hamster|mammal|SE||rodents
Elephant|mammal|AS|p|
Giraffe|mammal|A|p|
Zebra|mammal|A|p|
Rhinoceros|mammal|AS|p|
Hippopotamus|mammal|A|p|
Camel|mammal|AS|p|
Deer|mammal|SENM|p|
Antelope|mammal|AS|p|
Gazelle|mammal|AS|p|
Buffalo|mammal|AS|p|
Bison|mammal|NE|p|
Bear|mammal|SENM||
Koala|mammal|O|p|
Kangaroo|mammal|O|p|
Wallaby|mammal|O|p|
Wombat|mammal|O|p|
Sloth|mammal|M|p|
Armadillo|mammal|NM||
Anteater|mammal|NM||
Hedgehog|mammal|AES||
Porcupine|mammal|ASENM|p|rodents
Squirrel|mammal|ASENM|p|rodents
Chipmunk|mammal|NS|p|rodents
Beaver|mammal|NE|p|rodents
Mouse|mammal|ASENMO||rodents
Rat|mammal|ASENMO||rodents
Mole (animal)|mammal|ENS||
Shrew|mammal|ASENM||
Bat|mammal|ASENMO||bats
Monkey|mammal|ASM||primates
Ape|mammal|AS||primates
Gorilla|mammal|A|p|primates
Chimpanzee|mammal|A||primates
Orangutan|mammal|S|p|primates
Gibbon|mammal|S|p|primates
Baboon|mammal|AS||primates
Lemur|mammal|A|p|primates
Lion|mammal|AS|m|cats
Tiger|mammal|S|m|cats
Leopard|mammal|AS|m|cats
Cheetah|mammal|AS|m|cats
Jaguar|mammal|MN|m|cats
Lynx|mammal|SEN|m|cats
Wolf|mammal|SEN|m|dogs
Fox|mammal|ASEN||dogs
Coyote|mammal|N|m|dogs
Jackal|mammal|ASE||dogs
Hyena|mammal|AS|m|
Meerkat|mammal|A||
Mongoose|mammal|AS||
Raccoon|mammal|NE||
Skunk|mammal|N||
Badger|mammal|ASEN||
Otter|mammal|ASENM|m|
Weasel|mammal|ASENM|m|
Ferret|mammal||m|
Seal|mammal|T|m|seals
Sea lion|mammal|NM|m|seals
Walrus|mammal|NE|m|seals
Whale|mammal|||whales
Dolphin|mammal||m|whales
Porpoise|mammal||m|whales
Manatee|mammal|NMA|p|manatees
Platypus|mammal|O|m|
Opossum|mammal|NM||
Moose|mammal|NES|p|
Elk|mammal|NS|p|
Reindeer|mammal|NES|p|
Wild boar|mammal|ASE||
Warthog|mammal|A|p|
Llama|mammal|M|p|
Alpaca|mammal|M|p|
Yak|mammal|S|p|
Ox|mammal||p|
Bird|bird|ASENMOT||
Eagle|bird|ASENMO|m|hawks
Hawk|bird|ASENMO|m|hawks
Falcon|bird|ASENMO|m|falcons
Vulture|bird|ASENM|m|
Owl|bird|ASENMO|m|owls
Parrot|bird|ASMNO|p|parrots
Penguin|bird|AMOT|m|penguins
Duck|bird|ASENMO||waterfowl
Goose|bird|ASENO|p|waterfowl
Swan|bird|SENMO|p|waterfowl
Chicken|bird|||
Turkey (bird)|bird|N||
Peafowl|bird|AS||
Columbidae>Pigeon|bird|ASENMO|p|
Crow|bird|ASENO||songbirds
Raven|bird|ASEN||songbirds
Sparrow|bird|ASE|p|songbirds
Swallow|bird|ASENMO||songbirds
Robin|bird|EN||songbirds
Finch|bird|ASENM|p|songbirds
Canary|bird|||songbirds
Hummingbird|bird|NM||
Woodpecker|bird|ASENM||
Flamingo|bird|ASEM||
Pelican|bird|ASENMO|m|
Gull>Seagull|bird|ASENMOT||
Heron|bird|ASENMO|m|
Stork|bird|ASE|m|
Ostrich|bird|A|p|
Emu|bird|O|p|
Kiwi (bird)|bird|O||
Toucan|bird|M|p|
Snake|reptile|ASENMO|m|snakes
Lizard|reptile|ASENMO||
Turtle|reptile|ASENMO||turtles
Tortoise|reptile|ASENM|p|turtles
Crocodile|reptile|ASNMO|m|
Alligator|reptile|NS|m|
Chameleon|reptile|AES||
Gecko|reptile|ASENMO||
Iguana|reptile|NM|p|
Frog|amphibian|ASENMO||
Toad|amphibian|ASENM||
Salamander|amphibian|ASENM||
Newt|amphibian|SEN||
Fish|fish|||
Shark|fish||m|sharks
Stingray|fish|||sharks
Salmon|fish|SEN||
Trout|fish|SEN||
Tuna|fish||m|
Cod|fish|||
Catfish|fish|ASENMO||
Goldfish|fish|S||
Piranha|fish|M||
Eel|fish|||
Seahorse|fish|||
Swordfish|fish||m|
Clownfish|fish|||
Octopus|invertebrate|||
Squid|invertebrate|||
Jellyfish|invertebrate|||
Starfish|invertebrate|||
Crab|invertebrate|||
Lobster|invertebrate|||
Shrimp|invertebrate|||
Snail|invertebrate|||
Slug|invertebrate|||
Earthworm|invertebrate|||
Spider|invertebrate|||
Scorpion|invertebrate|||
Insect|invertebrate|||
Ant|invertebrate|||
Bee|invertebrate|||
Wasp|invertebrate|||
Butterfly|invertebrate|||
Moth|invertebrate|||
Beetle|invertebrate|||
Fly|invertebrate|||
Mosquito|invertebrate|||
Dragonfly|invertebrate|||
Grasshopper|invertebrate|||
Cricket (insect)|invertebrate|||
Cockroach|invertebrate|||
Coccinellidae>Ladybug|invertebrate|||
Termite|invertebrate|||
`;

const CONTINENTS: Record<string, string> = {
  A: "Africa",
  S: "Asia",
  E: "Europe",
  N: "North America",
  M: "South America",
  O: "Oceania",
  T: "Antarctica",
};

export interface CommonAnimal {
  title: string;
  /** The name to show, where the article has another ("Columbidae>Pigeon"). */
  name?: string;
  kind: string;
  continents: string[];
  diet: string[];
  group: string;
}

export const COMMON_ANIMALS: CommonAnimal[] = LIST.trim()
  .split("\n")
  .map((line) => {
    const [head, kind, where, eats, group] = line.split("|");
    const [title, name] = head.split(">");
    return {
      title,
      name,
      kind,
      continents: [...where].map((c) => CONTINENTS[c]),
      diet: eats === "p" ? ["plants"] : eats === "m" ? ["meat"] : [],
      group,
    };
  });
