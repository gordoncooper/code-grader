import { open, readFile, rename } from 'node:fs/promises';

const EMPTY = { users: [], notes: [], nextId: 1 };

/** Keeps everything in one JSON file. Changes run one at a time, and each is written whole before it counts. */
export class Store {
  #file;
  #data;
  #queue = Promise.resolve();

  constructor(file, data) {
    this.#file = file;
    this.#data = data;
  }

  /** Reads the file, or starts empty when there is none. A damaged file is an error, never a fresh start. */
  static async open(file) {
    try {
      return new Store(file, JSON.parse(await readFile(file, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return new Store(file, structuredClone(EMPTY));
      throw new Error(`Can't read the data file ${file}: ${error.message}`, { cause: error });
    }
  }

  read(query) {
    return structuredClone(query(this.#data));
  }

  /** Runs `change` on a copy of the data and keeps the copy only once it's safely on disk. */
  update(change) {
    const result = this.#queue.then(async () => {
      const next = structuredClone(this.#data);
      const value = change(next);
      await this.#save(next);
      this.#data = next;
      return structuredClone(value);
    });
    this.#queue = result.catch(() => {}); // the caller gets the error; later changes still run
    return result;
  }

  async #save(data) {
    const draft = `${this.#file}.tmp`;
    const handle = await open(draft, 'w');
    try {
      await handle.writeFile(JSON.stringify(data));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(draft, this.#file);
  }
}
