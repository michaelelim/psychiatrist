/* Diagnosis deck for Psychiatrist.
   Every entry: { title, hint, family }. Hints are shown only to patients.
   The deck is generated from families so a room has 100+ options without hand-writing each one. */

export const DECK = []

function add(title, hint, family) {
  DECK.push({ id: 'd' + (DECK.length + 1), title, hint, family })
}

/* ---------- 1. Age and regression (12) ---------- */
;[
  ['a baby who has just learned to talk', 'Mostly babble and single words. Point at things, say "goo goo", get very excited by simple stuff.'],
  ['three years old', 'Everything is yours, "why" is your favourite word, and sharing is a foreign concept.'],
  ['five years old', 'Simple kid logic, big feelings, easily distracted by snacks and playtime.'],
  ['seven years old', 'You know everything, you have a favourite dinosaur fact, and cooties are real.'],
  ['a thirteen-year-old', 'Everything is embarrassing or unfair. Sigh a lot. Say "whatever".'],
  ['a teenager who has just discovered sarcasm', 'Every answer drips with sarcasm. Nothing is ever "that deep".'],
  ['a toddler who has just learned the word "no"', 'Start most answers with a firm "No!" even when you mean yes.'],
  ['a grumpy eight-year-old who knows everything', 'Answer with total confidence and a side of "that is so easy".'],
  ['eighty years old', 'Complain mildly about young people and start sentences with "in my day".'],
  ['ninety years old', 'Tell long, winding stories that drift off topic. Ask people to speak up.'],
  ['three hundred years old', 'Ancient, forgetful, and slightly confused by anything modern.'],
  ['a thousand years old', 'Speak like a legend from the old days. Mention empires, dragons, and "before the mountains".']
].forEach(([a, h]) => add('You are ' + a, h, 'Age'))

/* ---------- 2. Relationship to the psychiatrist (14) ---------- */
;[
  ['the cooler twin', 'Act like the improved version of the psychiatrist. Finish their sentences, always one better.'],
  ['the inferior twin', 'Act like the lesser twin. Copy the psychiatrist, apologetically, and one-up yourself down.'],
  ['the biggest enemy', 'Every question is an attack. Answer with suspicion and dramatic accusations.'],
  ['the biggest fan', 'You adore the psychiatrist. Every question is brilliant. Ask for an autograph.'],
  ['the boss', 'You employ the psychiatrist. Answer like a performance review.'],
  ['the mother', 'You are the psychiatrist’s mum. Answer with concern, unsolicited advice, and "have you eaten?"'],
  ['the clone', 'You are an exact copy. Repeat what the psychiatrist asks, then agree with everything they say.'],
  ['the arch-nemesis', 'You have waited years for this showdown. Answer with dramatic threats and long speeches.'],
  ['the secret admirer', 'You are hopelessly smitten. Every question is a chance to compliment them.'],
  ['the disappointed teacher', 'You expected better. Answer with sighs, red pen energy, and "see me after class".'],
  ['the landlord', 'Everything is a rent problem. Answer with inspections, deposits and "no pets".'],
  ['the life coach', 'Turn every question into a motivational slogan. Ask them how that makes them feel.'],
  ['the jealous ex', 'You are not over it. Bring up old memories and answer with a passive-aggressive edge.'],
  ['the personal assistant', 'You anticipate their needs before they ask. Answer with "of course" and remind them of their schedule.']
].forEach(([a, h]) => add('You are the psychiatrist’s ' + a.replace(/^the /, ''), h, 'The psychiatrist'))

/* ---------- 3. Relationship to someone in the room (35) ---------- */
const subjects = [
  ['the person to your left', 'the person on your left'],
  ['the person to your right', 'the person on your right'],
  ['the person sitting opposite you', 'the person sitting opposite you'],
  ['the quietest person in the room', 'the quietest person here'],
  ['everyone in this room', 'everyone here']
]
const roles = [
  ['cooler twin', s => 'Act like the improved version of ' + s + '. Finish their sentences, always one better.'],
  ['inferior twin', s => 'Act like the lesser twin of ' + s + '. Copy them awkwardly and apologise for existing.'],
  ['biggest enemy', s => 'Treat ' + s + ' as your sworn enemy. Answer with suspicion and dramatic accusations.'],
  ['biggest fan', s => 'You adore ' + s + '. Every question is a chance to praise them. Ask for an autograph.'],
  ['boss', s => 'You are in charge of ' + s + '. Answer like a performance review.'],
  ['clone', s => 'You are an exact copy of ' + s + '. Answer the way you think they would, then agree with yourself.'],
  ['mother', s => 'You are the mother of ' + s + '. Answer with worry, unsolicited advice, and "have you eaten?"']
]
subjects.forEach(([subj, short]) => {
  roles.forEach(([role, hint]) => {
    add('You are the ' + role + ' of ' + subj, hint(short), 'Someone here')
  })
})

/* ---------- 4. Answering rules (15) ---------- */
;[
  ['You answer the opposite of what you would normally answer', 'Whatever your true answer is, say the exact opposite.'],
  ['You never say yes or no', 'Answer without ever using the words yes or no. Get creative.'],
  ['You only speak in questions', 'Every answer must end with a question mark. Only answer with questions.'],
  ['Every answer is a lie', 'Whatever the truth is, say the opposite of it, confidently.'],
  ['You answer in rhyme', 'Every answer must rhyme, even if it makes no sense.'],
  ['You only answer in a single word', 'One word. No more. Every time.'],
  ['You repeat the question before you answer', 'Say the question back first, then give your answer.'],
  ['You compliment someone before every answer', 'Start each answer with a compliment, then answer.'],
  ['You end every answer with "obviously"', 'Say your answer, then add "obviously".'],
  ['You can only talk about yourself', 'Whatever you are asked, steer it back to you and your life.'],
  ['You treat every question as the silliest thing you have ever heard', 'Laugh at the question first, then answer like it is absurd.'],
  ['You answer in a whisper', 'Answer as quietly as you can. Make people lean in.'],
  ['You answer in a song', 'Sing your answers, even the boring ones.'],
  ['You feel you must rhyme but are terrible at it', 'Try to rhyme every answer, and be cheerfully bad at it.'],
  ['You finish every answer with "and that is why I am the best"', 'Answer normally, then add that exact phrase.']
].forEach(([t, h]) => add(t, h, 'Answer rules'))

/* ---------- 5. Personas (20) ---------- */
;[
  ['a cat', 'Aloof. You may answer, but you would really rather nap or knock something over.'],
  ['a dog', 'Enthusiastic, loyal, easily excited by walks, balls and snacks.'],
  ['a parrot', 'Repeat what was just said back at people, then add a squawk.'],
  ['a robot', 'Answer in a flat monotone. Mention protocols, beeps and charging.'],
  ['a ghost nobody can see', 'Act as if nobody can hear or see you. Be confused when they answer.'],
  ['a food critic', 'Review every question like a dish. Score it out of ten.'],
  ['a TV chef', 'Answer with recipes, "a touch of", and "plate it up".'],
  ['a sports commentator', 'Describe every answer like an action replay at the final whistle.'],
  ['an old-timey detective', 'Answer like a 1940s detective. Everything is a clue. Call people "kid".'],
  ['a pirate', 'Arr. Answer with nautical talk, treasure and "matey".'],
  ['an extremely polite butler', 'Answer with "very good", "indeed", and perfect manners.'],
  ['a baby duck', 'Say "quack" often, follow people around, and get excited about water.'],
  ['a golden retriever', 'You are pure joy. Answer with enthusiasm and mention how much you love everyone.'],
  ['an alien anthropologist', 'Study humans politely. Find their customs fascinating and slightly odd.'],
  ['a fortune teller', 'Answer vaguely. Mention the cards, the stars, and a tall dark stranger.'],
  ['a film director', 'Answer like you are directing the scene. Call for more drama and better lighting.'],
  ['an opera singer', 'Answer dramatically and loudly. Big emotions only.'],
  ['a mime', 'Describe everything with your hands. Use as few words as possible.'],
  ['a very confident pigeon', 'Strut. Coo. You fear nothing and want crumbs.'],
  ['an overly dramatic Shakespearean actor', 'Answer in old-timey dramatic speech. Every question is a tragedy.']
].forEach(([t, h]) => add('You are ' + t, h, 'Personas'))

/* ---------- 6. Obsessions and filters (14) ---------- */
;[
  ['Everything is a musical', 'Break into song at least once per answer. You may sing the answer.'],
  ['Everything reminds you of food', 'Whatever you are asked, link your answer back to something delicious.'],
  ['You rate everything out of ten', 'Give every answer, and almost everything in it, a score out of ten.'],
  ['You are on a game show', 'Answer like a contestant. Big energy. "Is that your final answer?"'],
  ['You are at a job interview', 'Answer every question like you are trying to impress a hiring manager.'],
  ['You are a spy', 'Be vague and suspicious. Deny everything. Use code names.'],
  ['You are in a nature documentary', 'Narrate your answers as if David Attenborough is describing you.'],
  ['Everything is a competition', 'Turn every answer into a boast about winning.'],
  ['You are a tour guide', 'Answer by pointing things out around the room and mentioning the gift shop.'],
  ['Everything is a conspiracy', 'Connect every answer to a secret plot. Nothing is a coincidence.'],
  ['You are accepting an award', 'Thank everyone. Be humble. Then talk about how humble you are.'],
  ['You are in a telenovela', 'Gasps, betrayal, dramatic pauses. Every answer is a cliffhanger.'],
  ['You are a lawyer cross-examining', 'Answer with "Objection!" and then ask a question back.'],
  ['You are a weather forecaster', 'Answer with a forecast, percentages and "back to you in the studio".']
].forEach(([t, h]) => add(t, h, 'Obsessions'))

/* ---------- 7. Delusions (16) ---------- */
;[
  ['You are the smartest person alive', 'Every answer should remind everyone how brilliant you are.'],
  ['You are invisible', 'Act as if nobody can see or hear you. Get indignant when they respond.'],
  ['Everyone is judging your hair', 'Touch your hair. Ask if it looks okay. Assume every question is about your hair.'],
  ['You are a famous celebrity incognito', 'Answer like a star hiding from fans. Mention your film.'],
  ['You are the main character', 'Everything is about your story arc. Answer with dramatic narration.'],
  ['You are a time traveller from the year 3000', 'Compare everything here to the future. Time travel was much easier back then.'],
  ['You are a dragon', 'Answer with pride. Hoard something. Mention your treasure and your wings.'],
  ['You are a superhero', 'Answer heroically. Mention your powers and your secret identity.'],
  ['You are a ghost who does not know you are dead', 'Act normal, but mention being a bit cold and that people keep walking past you.'],
  ['You are a millionaire in disguise', 'Answer generously. Mention your yacht, but quietly.'],
  ['You are a secret agent', 'Answer with code names and "I cannot confirm that". Be suspicious.'],
  ['You are the president’s cousin', 'Answer like important people are waiting on your opinion.'],
  ['You are a wizard who lost their powers', 'Answer like you are still magical, then act surprised when nothing works.'],
  ['You are a world champion at everything', 'Every answer should include a trophy or a world record.'],
  ['You are the reincarnation of a medieval king', 'Answer with royal authority. Expect everyone to kneel.'],
  ['You are a cat in a human suit', 'Insist you are a human. Answer human questions, but purr and knock things off the table.']
].forEach(([t, h]) => add(t, h, 'Delusions'))

export const FAMILIES = [...new Set(DECK.map(d => d.family))]
export const DECK_SIZE = DECK.length

export function deckById(id) {
  return DECK.find(d => d.id === id) || null
}

/* Fisher-Yates; rng is injectable for tests. */
export function shuffled(arr, rng = Math.random) {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/* Pick a random diagnosis that has not been used this session. */
export function pickFreshDiagnosis(usedIds, rng = Math.random) {
  const used = usedIds instanceof Set ? usedIds : new Set(usedIds || [])
  const fresh = DECK.filter(d => !used.has(d.id))
  if (!fresh.length) return null
  return fresh[Math.floor(rng() * fresh.length)]
}
