/** A mistake the caller can fix, with the HTTP status that says so. */
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
