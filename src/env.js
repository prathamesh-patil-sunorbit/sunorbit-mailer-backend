/* Loads backend/.env when it exists. Imported first by server.js. */
try { process.loadEnvFile(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
