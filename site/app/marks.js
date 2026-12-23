// The teacher's pen: ticks, crosses and the ring around a grade or a choice.
import { drawing } from './dom.js';

const MARKS = {
  pass: ['M5 18c3 2 5 5 7 9C15 17 21 9 28 4'],
  part: ['M5 18c3 2 5 5 7 9C15 17 21 9 28 4', 'M15 12l9 9'],
  fail: ['M7 7c6 5 12 11 18 18', 'M25 6C19 12 12 19 7 26'],
};
const RING = ['M54 6C22 4 5 24 6 49c1 26 24 42 50 41 28-1 47-19 46-44C101 20 80 3 44 9'];

export const tick = (verdict) => (MARKS[verdict] ? drawing(MARKS[verdict]) : null);
export const ring = () => drawing(RING, '0 0 108 96');
