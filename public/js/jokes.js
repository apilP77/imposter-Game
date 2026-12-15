// A little humour so the waiting parts are fun. Picked with the same secure random helper as the game.
import { randInt } from './core.js';

const pick = (list) => list[randInt(list.length)];

const JOKES = [
  'I told my friend I am terrible at bluffing. He said, "Sure you are." Now I am worried.',
  'Why do impostors lose staring contests? They keep checking everyone else\'s face.',
  'A good clue is like a good password: nobody should guess it, but you should remember it.',
  'Impostor tip: nod confidently. It works in meetings too.',
  'If you say "it is a bit like... you know," you are either the impostor or just bad at clues.',
  'Whoever accuses first is either very smart or very suspicious.',
  'Why did the word go to therapy? It had too many hidden meanings.',
  'Someone will call a square thing "round". Let them. It is more fun.',
  'Never trust a player who laughs at their own clue before anyone else does.',
  'A guilty player always answers the question nobody asked.',
  'Friendship test: can you accuse your best friend with a straight face?',
  'The impostor walks in and nobody notices. That is the entire strategy.',
  'Why was the clue nervous? It knew everyone was watching.',
  'Your poker face is being judged right now. By your cousin. Harshly.',
  'The quietest player is either a genius or has no idea what is going on. Sometimes both.',
  'Rule of the game: you may not use the word "obviously". Everyone will know why.',
];

const LOOK_AWAY = [
  'Everyone else: look away. Yes, you too, nosy.',
  'Eyes on the ceiling, everyone. No peeking.',
  'No peeking. We can tell.',
  'Pretend you are not curious. You are. Do not look.',
  'Look at your shoes for a moment. Nice shoes.',
  'Count sheep quietly until the phone comes back.',
];

const HOME = [
  'Trust no one. Especially the quiet one.',
  'Friendships tested daily.',
  'Finally, a reason to be suspicious of your family.',
  'Lying to your friends, but in a fun way.',
];

export const joke = () => pick(JOKES);
export const lookAway = () => pick(LOOK_AWAY);
export const homeQuip = () => pick(HOME);
