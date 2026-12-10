// @ts-nocheck -- ported verbatim from the original Clara app
/** Offline game content so games work without internet. */
export interface TriviaQ {
  question: string;
  options: string[];
  answer: string;
  explanation: string;
}

export const TRIVIA: TriviaQ[] = [
  { question: 'Which planet has the most moons?', options: ['Jupiter', 'Saturn', 'Uranus', 'Neptune'], answer: 'Saturn', explanation: 'Saturn passed Jupiter with over 140 confirmed moons.' },
  { question: 'How many hearts does an octopus have?', options: ['1', '2', '3', '4'], answer: '3', explanation: 'Two pump blood to the gills, one to the rest of the body.' },
  { question: 'What is the only food that never spoils?', options: ['Rice', 'Honey', 'Salt', 'Vinegar'], answer: 'Honey', explanation: 'Edible honey has been found in ancient Egyptian tombs.' },
  { question: 'Which city is known as the City of Light?', options: ['Rome', 'Paris', 'Vienna', 'Prague'], answer: 'Paris', explanation: 'It was an early adopter of street lighting and a centre of ideas.' },
  { question: 'What gas do plants mostly absorb?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Helium'], answer: 'Carbon dioxide', explanation: 'They turn it into sugar during photosynthesis.' },
  { question: 'Which instrument has 88 keys?', options: ['Organ', 'Piano', 'Accordion', 'Harpsichord'], answer: 'Piano', explanation: 'A standard piano has 52 white and 36 black keys.' },
  { question: 'What is the largest ocean?', options: ['Atlantic', 'Indian', 'Pacific', 'Arctic'], answer: 'Pacific', explanation: 'It covers about a third of Earth\u2019s surface.' },
  { question: 'Who painted the Mona Lisa?', options: ['Michelangelo', 'Raphael', 'Leonardo da Vinci', 'Botticelli'], answer: 'Leonardo da Vinci', explanation: 'He worked on it for years, starting around 1503.' },
  { question: 'How many bones are in the adult human body?', options: ['186', '206', '226', '246'], answer: '206', explanation: 'Babies start with around 300 that fuse over time.' },
  { question: 'Which language has the most native speakers?', options: ['English', 'Spanish', 'Mandarin Chinese', 'Hindi'], answer: 'Mandarin Chinese', explanation: 'Close to a billion people speak it natively.' },
  { question: 'What is the hardest natural substance?', options: ['Gold', 'Iron', 'Diamond', 'Quartz'], answer: 'Diamond', explanation: 'It is pure carbon in a very strong crystal lattice.' },
  { question: 'Which animal is the fastest on land?', options: ['Lion', 'Cheetah', 'Pronghorn', 'Horse'], answer: 'Cheetah', explanation: 'Cheetahs can sprint around 100 km/h in short bursts.' },
  { question: 'In which country were the Olympic Games born?', options: ['Italy', 'Greece', 'Egypt', 'Turkey'], answer: 'Greece', explanation: 'They began at Olympia in 776 BC.' },
  { question: 'What is the boiling point of water at sea level in Fahrenheit?', options: ['100', '180', '212', '232'], answer: '212', explanation: 'That is 100 degrees Celsius.' },
  { question: 'Which is the smallest prime number?', options: ['0', '1', '2', '3'], answer: '2', explanation: 'It is also the only even prime.' },
  { question: 'Where is the Great Barrier Reef?', options: ['Brazil', 'Australia', 'Philippines', 'Mexico'], answer: 'Australia', explanation: 'It is the largest coral reef system on Earth.' },
];

export const SCRAMBLE_WORDS = [
  'sunshine', 'coffee', 'garden', 'journey', 'whisper', 'blanket', 'melody', 'cuddle', 'galaxy', 'pancake',
  'adventure', 'moonlight', 'library', 'chocolate', 'butterfly', 'treasure', 'sweetheart', 'picnic', 'rainbow', 'harbor',
];

export function scramble(word: string): string {
  const a = word.split('');
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  const s = a.join('');
  return s === word ? scramble(word) : s;
}

export interface WorkoutStep {
  name: string;
  seconds: number;
  cue: string;
}

export const WORKOUTS: Record<string, { label: string; steps: WorkoutStep[] }> = {
  seven: {
    label: '7-minute workout',
    steps: [
      ['Jumping jacks', 'Arms up, feet out. Nice and light.'],
      ['Wall sit', 'Back flat on the wall, knees at ninety degrees.'],
      ['Push-ups', 'Straight line from head to heels. Knees down is fine.'],
      ['Crunches', 'Slow and controlled, breathe out on the way up.'],
      ['Step-ups', 'Use a sturdy chair or step, alternate legs.'],
      ['Squats', 'Sit back like there is a chair behind you.'],
      ['Plank', 'Hold it, squeeze your core. You are doing great.'],
    ].flatMap(([name, cue], i, arr) => {
      const s: WorkoutStep[] = [{ name, seconds: 30, cue }];
      if (i < arr.length - 1) s.push({ name: 'Rest', seconds: 10, cue: `Rest. Next up: ${arr[i + 1][0]}.` });
      return s;
    }),
  },
  stretch: {
    label: '5-minute stretch',
    steps: [
      { name: 'Neck rolls', seconds: 40, cue: 'Slow circles, let your shoulders drop.' },
      { name: 'Shoulder stretch', seconds: 40, cue: 'Pull one arm across your chest, then switch.' },
      { name: 'Side bend', seconds: 40, cue: 'Reach up and over, long through the side.' },
      { name: 'Forward fold', seconds: 60, cue: 'Soft knees, let your head hang heavy.' },
      { name: 'Hip opener', seconds: 60, cue: 'Lunge low, sink your hips forward.' },
      { name: 'Deep breathing', seconds: 60, cue: 'In for four, out for six. You did it.' },
    ],
  },
  walk: {
    label: '20-minute walk',
    steps: [
      { name: 'Warm-up walk', seconds: 180, cue: 'Easy pace, enjoy the air.' },
      { name: 'Brisk walk', seconds: 420, cue: 'Pick it up, swing your arms.' },
      { name: 'Power intervals', seconds: 300, cue: 'Fast for a minute, easy for a minute.' },
      { name: 'Steady walk', seconds: 180, cue: 'Back to a steady pace.' },
      { name: 'Cool-down', seconds: 120, cue: 'Slow down and breathe. Proud of you.' },
    ],
  },
};

export const LANGUAGES = ['Spanish', 'French', 'Arabic', 'German', 'Italian', 'Japanese', 'Korean', 'Portuguese', 'Turkish', 'Chinese'];
