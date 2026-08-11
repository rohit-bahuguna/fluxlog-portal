import { db } from '../server/db/mysql';
import { portalClients } from '../server/db/schema';

async function run() {
  try {
    const clients = await db.select().from(portalClients);
    console.log("MySQL Portal Clients:");
    console.log(JSON.stringify(clients, null, 2));
  } catch (e: any) {
    console.error("Error reading portal_clients table:", e.message || e);
  }
  process.exit(0);
}

run();
