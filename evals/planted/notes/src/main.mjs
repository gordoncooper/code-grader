import { createApp } from './server.mjs';
import { Store } from './store.mjs';

function settings(env) {
  if (!env.TOKEN_SECRET || env.TOKEN_SECRET.length < 32) {
    throw new Error('Set TOKEN_SECRET to a random string of at least 32 characters');
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT must be a number from 1 to 65535, not ${env.PORT}`);
  return { secret: env.TOKEN_SECRET, port, file: env.DATA_FILE || 'notes.json' };
}

try {
  const { secret, port, file } = settings(process.env);
  const server = createApp({ store: await Store.open(file), secret });
  server.listen(port, () => console.log(`Notes service on port ${port}, data in ${file}`));
  process.on('SIGTERM', () => server.close());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
