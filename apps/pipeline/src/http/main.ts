import { createInvoiceServer } from './server.js';
const server = createInvoiceServer();
server.requestTimeout = 120_000;
server.listen(3001, '127.0.0.1', () =>
  console.log('API factures : http://127.0.0.1:3001'),
);
