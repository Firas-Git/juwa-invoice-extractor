import { createInvoiceServer } from './server.js';

const server = createInvoiceServer();
server.listen(3001, '127.0.0.1', () =>
  console.log('API locale : http://127.0.0.1:3001'),
);
server.on('error', () => {
  console.error('Impossible de démarrer le serveur local sur le port 3001.');
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => server.close());
