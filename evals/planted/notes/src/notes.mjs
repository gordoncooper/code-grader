import { Problem } from './problem.mjs';

export const PAGE_SIZE = 20;
const MAX_TITLE = 200;
const MAX_BODY = 20_000;

/** The title and body to keep, or a 400 that says what's wrong with them. */
export function validNote({ title, body = '' }) {
  if (typeof title !== 'string' || !title.trim()) throw new Problem(400, 'A note needs a title');
  if (title.length > MAX_TITLE) throw new Problem(400, `A title can have up to ${MAX_TITLE} characters`);
  if (typeof body !== 'string') throw new Problem(400, 'The body must be text');
  if (body.length > MAX_BODY) throw new Problem(400, `A body can have up to ${MAX_BODY} characters`);
  return { title: title.trim(), body };
}

/** One page of notes, newest first. Pages count from 1. */
export function pageOf(notes, page = 1) {
  if (!Number.isInteger(page) || page < 1) throw new Problem(400, 'page must be a whole number from 1');
  const newest = [...notes].sort((a, b) => b.id - a.id);
  const start = (page - 1) * PAGE_SIZE;
  return { page, pages: Math.max(1, Math.ceil(notes.length / PAGE_SIZE)), notes: newest.slice(start, start + PAGE_SIZE) };
}

/** The note with this id, if it belongs to the user. Someone else's note looks the same as no note. */
export function ownNote(data, userId, id) {
  const note = data.notes.find((n) => n.id === id && n.owner === userId);
  if (!note) throw new Problem(404, 'No such note');
  return note;
}
