// Sabotage Rush's own question bank (it shares nothing with Survivor Quiz). Every question is multiple choice.
// Row shapes, by type:
//   classic, word, fill, odd, riddle: [category, question, answer, wrong, wrong, wrong]
//   emoji:      [category, emoji clue, answer, wrong, wrong, wrong]
//   unscramble: [category, answer, wrong, wrong, wrong]   (the letters are scrambled when a game is built)
//   tf:         [category, statement, true or false]
// For "word" questions the answer is shown with missing letters. Local-knowledge questions should be reviewed by a local.
import { shuffle } from './game.js'

export const QUESTION_TYPES = ['classic', 'tf', 'word', 'fill', 'emoji', 'unscramble', 'odd', 'riddle']

const rows = {
  easy: {
    classic: [
      ['General', 'How many days are in a week?', 'Seven', 'Five', 'Six', 'Nine'],
      ['Animals', 'Which animal says "meow"?', 'Cat', 'Dog', 'Cow', 'Duck'],
      ['General', 'What colour are most leaves?', 'Green', 'Red', 'Blue', 'Black'],
      ['Food', 'Which fruit is yellow and curved?', 'Banana', 'Strawberry', 'Watermelon', 'Grapes'],
      ['General', 'What do cows give us to drink?', 'Milk', 'Juice', 'Soda', 'Tea'],
      ['Math', 'What is 5 + 4?', '9', '8', '10', '7'],
      ['Filipino', 'What is the national fruit of the Philippines?', 'Mango', 'Banana', 'Pineapple', 'Durian'],
      ['Christmas', "What colour is Rudolph's famous nose?", 'Red', 'Green', 'Blue', 'Yellow'],
      ['General', 'How many eyes do most people have?', 'Two', 'One', 'Three', 'Four'],
      ['Science', 'What do we call water that falls from clouds?', 'Rain', 'Smoke', 'Sand', 'Dust'],
      ['Math', 'Which shape has four equal sides?', 'Square', 'Triangle', 'Circle', 'Oval'],
      ['Cebu', 'Cebu is a province of which country?', 'Philippines', 'Japan', 'Thailand', 'Vietnam'],
    ],
    tf: [
      ['Animals', 'A spider has eight legs.', true],
      ['Science', 'The sun rises in the west.', false],
      ['Animals', 'Fish can breathe underwater using gills.', true],
      ['General', 'A week has ten days.', false],
      ['Science', 'Ice is frozen water.', true],
      ['Animals', 'Penguins can fly high in the sky.', false],
      ['Filipino', 'The Philippines is made up of many islands.', true],
      ['Christmas', 'Santa Claus wears a green suit in most stories.', false],
    ],
    word: [
      ['Science', 'Frozen water', 'Ice', 'Mice', 'Rice', 'Dice'],
      ['Food', 'A yellow fruit that monkeys love', 'Banana', 'Bandana', 'Cabana', 'Bonanza'],
      ['Animals', 'The big animal with a long trunk', 'Elephant', 'Antelope', 'Leopard', 'Dolphin'],
      ['Home', 'You sleep on it at night', 'Bed', 'Bud', 'Bad', 'Bid'],
      ['General', 'The opposite of day', 'Night', 'Light', 'Right', 'Sight'],
      ['Places', 'A place where books are kept', 'Library', 'Liberty', 'Lullaby', 'Lavender'],
    ],
    fill: [
      ['Rhymes', 'Twinkle, twinkle, little ____', 'star', 'moon', 'sun', 'cloud'],
      ['Sayings', 'An apple a day keeps the ____ away', 'doctor', 'teacher', 'farmer', 'baker'],
      ['Sayings', 'The early bird catches the ____', 'worm', 'fish', 'mouse', 'seed'],
      ['Christmas', 'Merry ____!', 'Christmas', 'Monday', 'birthday', 'Easter'],
      ['Greetings', 'Happy ____ Year!', 'New', 'Old', 'Wet', 'Red'],
      ['Rhymes', 'Jack and ____ went up the hill', 'Jill', 'Jane', 'Joan', 'Jess'],
    ],
    emoji: [
      ['Holidays', '🎅🦌🛷', 'Christmas', 'Halloween', 'Easter', 'Summer'],
      ['Places', '☀️🏖️🌊', 'Beach', 'School', 'Hospital', 'Library'],
      ['Events', '🎂🎈🎁', 'Birthday', 'Exam', 'Monday', 'Storm'],
      ['Weather', '🌧️☂️', 'Rainy day', 'Sunny day', 'Snowy day', 'Windy day'],
      ['Places', '🚌🏫📚', 'School', 'Market', 'Airport', 'Beach'],
      ['Food', '🍕🧀🍅', 'Pizza', 'Salad', 'Soup', 'Pancakes'],
    ],
    unscramble: [
      ['Food', 'Apple', 'Ample', 'Maple', 'Angle'],
      ['Nature', 'Water', 'Waiter', 'Wafer', 'Wager'],
      ['Feelings', 'Happy', 'Hairy', 'Harpy', 'Handy'],
      ['Colours', 'Green', 'Greed', 'Grain', 'Groan'],
      ['Home', 'House', 'Horse', 'Mouse', 'Hose'],
      ['Feelings', 'Smile', 'Smell', 'Small', 'Spoil'],
    ],
    odd: [
      ['Food', 'Which one is not a fruit?', 'Carrot', 'Mango', 'Banana', 'Apple'],
      ['Animals', 'Which one is not an animal?', 'Chair', 'Dog', 'Cat', 'Fish'],
      ['Colours', 'Which one is not a colour?', 'Table', 'Red', 'Blue', 'Green'],
      ['Animals', 'Which one cannot fly?', 'Dog', 'Bird', 'Bee', 'Butterfly'],
      ['Numbers', 'Which one is not a number?', 'Apple', 'Five', 'Nine', 'Two'],
      ['Transport', 'Which one is not a vehicle?', 'Spoon', 'Car', 'Bus', 'Boat'],
    ],
    riddle: [
      ['Riddle', 'I have hands but cannot clap. What am I?', 'A clock', 'A dog', 'A tree', 'A book'],
      ['Riddle', 'I am white and cold, and I fall from the sky in winter. What am I?', 'Snow', 'Rain', 'Sand', 'Fire'],
      ['Riddle', 'I have four legs and you sit on me. What am I?', 'A chair', 'A bird', 'A fish', 'A kite'],
      ['Riddle', 'I am bright and warm and I come out in the day. What am I?', 'The sun', 'The moon', 'A star', 'A cloud'],
      ['Riddle', 'I am yellow inside a white shell and you eat me for breakfast. What am I?', 'An egg', 'A potato', 'A rice cake', 'A shell'],
      ['Riddle', 'I have wings and I say "tweet". What am I?', 'A bird', 'A fish', 'A cow', 'A snake'],
    ],
  },
  medium: {
    classic: [
      ['Science', 'What gas do humans need to breathe in to live?', 'Oxygen', 'Helium', 'Hydrogen', 'Neon'],
      ['Math', 'How many sides does a pentagon have?', 'Five', 'Four', 'Six', 'Eight'],
      ['Filipino', 'Which Philippine city is known as the Queen City of the South?', 'Cebu City', 'Davao City', 'Iloilo City', 'Zamboanga City'],
      ['Math', 'What is 9 × 8?', '72', '64', '81', '70'],
      ['Science', 'Which planet is closest to the Sun?', 'Mercury', 'Venus', 'Earth', 'Mars'],
      ['Music', 'How many strings does a violin have?', 'Four', 'Six', 'Three', 'Five'],
      ['Geography', 'Which continent is the Philippines part of?', 'Asia', 'Africa', 'Europe', 'Oceania'],
      ['Food', 'Which Filipino dish is meat stewed in vinegar and soy sauce?', 'Adobo', 'Sinigang', 'Kare-kare', 'Bulalo'],
      ['Science', 'Which part of a plant takes in water from the soil?', 'Roots', 'Leaves', 'Flowers', 'Petals'],
      ['Christmas', 'How many days of Christmas are there in the famous carol?', 'Twelve', 'Ten', 'Seven', 'Fourteen'],
      ['Geography', 'Which is the largest continent?', 'Asia', 'Africa', 'Europe', 'Australia'],
      ['Sports', 'In which sport do you score a "slam dunk"?', 'Basketball', 'Volleyball', 'Tennis', 'Football'],
    ],
    tf: [
      ['Science', 'Lightning is hotter than the surface of the Sun.', true],
      ['Animals', 'Bats are birds.', false],
      ['Geography', 'The Great Wall of China can be seen from the Moon with the naked eye.', false],
      ['Animals', 'An octopus has three hearts.', true],
      ['Filipino', 'Mount Apo is the highest mountain in the Philippines.', true],
      ['Science', 'Sound travels faster than light.', false],
      ['Food', 'Honey never spoils when it is stored properly.', true],
      ['Geography', 'The Pacific Ocean is the smallest ocean.', false],
    ],
    word: [
      ['Science', 'A scientist who studies stars and planets', 'Astronomer', 'Astrologer', 'Anatomist', 'Archaeologist'],
      ['Nature', 'A huge body of salt water', 'Ocean', 'Orchid', 'Option', 'Oxygen'],
      ['Science', 'A tool for seeing faraway stars', 'Telescope', 'Microscope', 'Periscope', 'Kaleidoscope'],
      ['Cebu', 'The Cebu festival honouring the Santo Niño', 'Sinulog', 'Kadayawan', 'Pahiyas', 'Panagbenga'],
      ['Animals', 'A baby kangaroo', 'Joey', 'Cub', 'Calf', 'Kid'],
      ['Money', 'The money used in Japan', 'Yen', 'Won', 'Yuan', 'Peso'],
    ],
    fill: [
      ['Sayings', "Don't count your chickens before they ____", 'hatch', 'run', 'sing', 'cook'],
      ['Sayings', 'Actions speak louder than ____', 'words', 'songs', 'shouts', 'voices'],
      ['Sayings', 'Too many cooks spoil the ____', 'broth', 'plate', 'knife', 'fire'],
      ['Sayings', 'When in Rome, do as the ____ do', 'Romans', 'Greeks', 'Egyptians', 'Spartans'],
      ['Sayings', 'Better late than ____', 'never', 'early', 'sorry', 'lost'],
      ['Sayings', 'Where there is smoke, there is ____', 'fire', 'water', 'wind', 'ash'],
    ],
    emoji: [
      ['Places', '🧊🏔️🐧', 'Antarctica', 'Sahara', 'Amazon', 'Hawaii'],
      ['History', '🚀🌕👨‍🚀', 'Moon landing', 'Beach party', 'Pizza night', 'Farm visit'],
      ['Nature', '🕷️🕸️', 'Spider web', 'Bee hive', 'Bird nest', 'Ant hill'],
      ['Food', '🍞🧈🍳', 'Breakfast', 'Dinner', 'Picnic', 'Barbecue'],
      ['Places', '🎬🍿🎟️', 'Cinema', 'Hospital', 'Bakery', 'Airport'],
      ['Stories', '🐢🐇🏁', 'The tortoise and the hare', 'Cinderella', 'Snow White', 'Peter Pan'],
    ],
    unscramble: [
      ['Space', 'Planet', 'Plane', 'Plant', 'Planter'],
      ['School', 'Pencil', 'Pension', 'Penguin', 'Pennant'],
      ['Places', 'Bridge', 'Bridle', 'Brigade', 'Fridge'],
      ['Nature', 'Jungle', 'Jingle', 'Juggle', 'Bungle'],
      ['Places', 'Garden', 'Garlic', 'Harden', 'Warden'],
      ['Space', 'Rocket', 'Pocket', 'Locket', 'Socket'],
    ],
    odd: [
      ['Space', 'Which one is not a planet?', 'Moon', 'Mars', 'Venus', 'Saturn'],
      ['Geography', 'Which one is not a Philippine island?', 'Honshu', 'Luzon', 'Mindanao', 'Cebu'],
      ['Music', 'Which one is not a musical instrument?', 'Compass', 'Drum', 'Flute', 'Guitar'],
      ['Animals', 'Which one is not a mammal?', 'Shark', 'Whale', 'Dolphin', 'Bat'],
      ['Math', 'Which one is not a prime number?', '9', '2', '5', '7'],
      ['Calendar', 'Which one is not a month?', 'Monday', 'March', 'June', 'July'],
    ],
    riddle: [
      ['Riddle', 'The more you take, the more you leave behind. What am I?', 'Footsteps', 'Money', 'Time', 'Water'],
      ['Riddle', 'What has keys but cannot open locks?', 'A piano', 'A bucket', 'A broom', 'A sock'],
      ['Riddle', 'What gets wetter the more it dries?', 'A towel', 'A river', 'A cloud', 'A candle'],
      ['Riddle', 'What has a head and a tail but no body?', 'A coin', 'A fish', 'A broom', 'A shirt'],
      ['Riddle', 'What can travel around the world while staying in a corner?', 'A stamp', 'A shadow', 'A map', 'A ship'],
      ['Riddle', 'What has many teeth but cannot bite?', 'A comb', 'A lion', 'A snake', 'A crocodile'],
    ],
  },
  hard: {
    classic: [
      ['Science', 'What is the chemical symbol for sodium?', 'Na', 'So', 'Sd', 'Sn'],
      ['History', 'In what year did the Titanic sink?', '1912', '1905', '1920', '1898'],
      ['Geography', 'What is the capital of Brazil?', 'Brasília', 'Rio de Janeiro', 'São Paulo', 'Salvador'],
      ['Filipino', 'Which Filipino hero is known as the "Sublime Paralytic"?', 'Apolinario Mabini', 'José Rizal', 'Antonio Luna', 'Marcelo H. del Pilar'],
      ['Science', 'What is the powerhouse of the cell?', 'Mitochondria', 'Nucleus', 'Ribosome', 'Chloroplast'],
      ['Math', 'What is pi rounded to two decimal places?', '3.14', '3.12', '3.16', '3.41'],
      ['Art', 'Who painted "The Last Supper"?', 'Leonardo da Vinci', 'Michelangelo', 'Raphael', 'Botticelli'],
      ['Geography', 'Which river flows through Baghdad?', 'Tigris', 'Euphrates', 'Nile', 'Danube'],
      ['Science', 'Which is the hardest natural mineral?', 'Diamond', 'Quartz', 'Topaz', 'Corundum'],
      ['Music', 'How many keys does a standard piano have?', '88', '76', '92', '100'],
      ['History', 'Which civilisation built Machu Picchu?', 'Inca', 'Aztec', 'Maya', 'Olmec'],
      ['Cebu', 'In which city is the Basilica del Santo Niño?', 'Cebu City', 'Mandaue City', 'Lapu-Lapu City', 'Danao City'],
    ],
    tf: [
      ['Geography', 'The Dead Sea is technically a lake.', true],
      ['Science', 'Blood is blue inside the body until it touches air.', false],
      ['Science', 'Venus is the hottest planet in our solar system.', true],
      ['Geography', 'Mount Everest is the tallest mountain when measured from base to peak.', false],
      ['Filipino', 'The Philippines has more than 7,000 islands.', true],
      ['Animals', 'Goldfish have a memory of only three seconds.', false],
      ['Animals', 'Sharks are older than trees.', true],
      ['Food', 'Bananas are botanically berries.', true],
    ],
    word: [
      ['Fears', 'The fear of heights', 'Acrophobia', 'Claustrophobia', 'Arachnophobia', 'Agoraphobia'],
      ['Science', 'The study of weather', 'Meteorology', 'Mythology', 'Geology', 'Etymology'],
      ['Animals', 'The giant lizard from Indonesia', 'Komodo', 'Kodiak', 'Kookaburra', 'Kiwi'],
      ['Gems', 'The birthstone for April', 'Diamond', 'Emerald', 'Sapphire', 'Topaz'],
      ['Places', 'The Italian city famous for its canals', 'Venice', 'Verona', 'Vienna', 'Valencia'],
      ['Food', 'A sweet Japanese rice cake', 'Mochi', 'Sushi', 'Ramen', 'Tempura'],
    ],
    fill: [
      ['Sayings', 'The pen is mightier than the ____', 'sword', 'shield', 'spear', 'king'],
      ['Sayings', 'A rolling stone gathers no ____', 'moss', 'speed', 'dust', 'rock'],
      ['Sayings', 'All that glitters is not ____', 'gold', 'silver', 'glass', 'diamond'],
      ['Sayings', 'Rome was not built in a ____', 'day', 'week', 'year', 'month'],
      ['Sayings', 'Absence makes the heart grow ____', 'fonder', 'weaker', 'colder', 'lighter'],
      ['Sayings', 'Curiosity killed the ____', 'cat', 'dog', 'bird', 'mouse'],
    ],
    emoji: [
      ['Stories', '🐺🧒🧺🌲', 'Little Red Riding Hood', 'Goldilocks', 'Hansel and Gretel', 'Cinderella'],
      ['Stories', '🧞‍♂️🪔🐒', 'Aladdin', 'Pinocchio', 'Moana', 'Mulan'],
      ['Movies', '🦁👑🌅', 'The Lion King', 'Madagascar', 'The Jungle Book', 'Tarzan'],
      ['Movies', '🚢🧊❤️', 'Titanic', 'Cinderella', 'Aladdin', 'Shrek'],
      ['Movies', '🕷️🧑🏙️🕸️', 'Spider-Man', 'Batman', 'Superman', 'Iron Man'],
      ['Games', '🍄👨‍🔧🐢', 'Super Mario', 'Sonic', 'Pac-Man', 'Zelda'],
    ],
    unscramble: [
      ['Animals', 'Dolphin', 'Daffodil', 'Dominion', 'Doorbell'],
      ['History', 'Pyramid', 'Pyrex', 'Pygmy', 'Pyjamas'],
      ['Nature', 'Volcano', 'Valance', 'Violin', 'Vulcan'],
      ['Body', 'Skeleton', 'Singleton', 'Sketchbook', 'Scepter'],
      ['Things', 'Umbrella', 'Umpire', 'Ultimate', 'Unicycle'],
      ['Stories', 'Treasure', 'Pleasure', 'Measure', 'Trespass'],
    ],
    odd: [
      ['Science', 'Which one is not a noble gas?', 'Oxygen', 'Neon', 'Argon', 'Helium'],
      ['Myths', 'Which one is not a Greek god?', 'Odin', 'Zeus', 'Apollo', 'Hermes'],
      ['Computers', 'Which one is not a programming language?', 'Pepper', 'Python', 'Java', 'Ruby'],
      ['Geography', 'Which one is not a Southeast Asian country?', 'Mongolia', 'Vietnam', 'Laos', 'Cambodia'],
      ['Books', 'Which one is not a Shakespeare play?', 'Oliver Twist', 'Hamlet', 'Macbeth', 'Othello'],
      ['Weather', 'Which one is not a type of cloud?', 'Typhoon', 'Cirrus', 'Cumulus', 'Stratus'],
    ],
    riddle: [
      ['Riddle', 'I speak without a mouth and hear without ears. What am I?', 'An echo', 'A shadow', 'A ghost', 'A parrot'],
      ['Riddle', 'I am always in front of you but cannot be seen. What am I?', 'The future', 'The wind', 'Air', 'A shadow'],
      ['Riddle', 'What can you catch but not throw?', 'A cold', 'A boomerang', 'A baseball', 'A frisbee'],
      ['Riddle', 'What runs but never walks, and has a mouth but never talks?', 'A river', 'A turtle', 'A snail', 'A statue'],
      ['Riddle', 'I have cities but no houses, mountains but no trees, and water but no fish. What am I?', 'A map', 'A dream', 'A movie', 'A book'],
      ['Riddle', 'What goes up when the rain comes down?', 'An umbrella', 'A shoe', 'A stone', 'A fork'],
    ],
  },
}

/** Shows a word with every second letter hidden, e.g. "Banana" becomes "B _ N _ N _". */
export function maskWord(word) {
  let letter = 0
  return [...word].map((ch) => (/\p{L}/u.test(ch) ? (letter++ % 2 === 0 ? ch.toUpperCase() : '_') : ch)).join(' ')
}

/** The word's letters in a different order, so the displayed letters never already spell it. */
export function scrambleWord(word) {
  const letters = [...word.toUpperCase()]
  for (let attempt = 0; attempt < 10; attempt++) {
    const mixed = shuffle(letters)
    if (mixed.join('') !== letters.join('')) return mixed.join(' ')
  }
  return [...letters].reverse().join(' ')
}

const PROMPTS = {
  emoji: 'What does this emoji clue mean?',
  unscramble: 'Unscramble the letters to find the word.',
}

const build = {
  tf: ([category, question, truth]) => ({ category, question, answer: truth ? 'True' : 'False', options: ['True', 'False'] }),
  emoji: ([category, display, answer, ...wrong]) => ({ category, question: PROMPTS.emoji, display, answer, options: [answer, ...wrong] }),
  unscramble: ([category, answer, ...wrong]) => ({ category, question: PROMPTS.unscramble, answer, options: [answer, ...wrong], scramble: true }),
  word: ([category, question, answer, ...wrong]) => ({ category, question, display: maskWord(answer), answer, options: [answer, ...wrong] }),
  other: ([category, question, answer, ...wrong]) => ({ category, question, answer, options: [answer, ...wrong] }),
}

/** The bank by level, then by question type. */
export const BANK = Object.fromEntries(
  Object.entries(rows).map(([level, types]) => [
    level,
    Object.fromEntries(Object.entries(types).map(([type, list]) => [type, list.map((row) => ({ type, ...(build[type] ?? build.other)(row) }))])),
  ]),
)

/** One playable round from a bank entry: scrambled letters are drawn fresh, and True/False keeps its fixed order. */
export function toRound(entry) {
  const { scramble, ...round } = entry
  return {
    ...round,
    display: scramble ? scrambleWord(entry.answer) : entry.display,
    options: entry.type === 'tf' ? entry.options : shuffle(entry.options),
  }
}
