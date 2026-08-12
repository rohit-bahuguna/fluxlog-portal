// Helper to register the SDK test client via the portal API.
// Credentials are read from environment variables — never hardcode passwords.
// Usage:
//   PORTAL_ADMIN_EMAIL=admin@example.com PORTAL_ADMIN_PASSWORD='...' bun run docs/register_client.ts

const PORT = 4000;

async function run() {
  const email = process.env.PORTAL_ADMIN_EMAIL || "admin@qbhsoft.com";
  const password = process.env.PORTAL_ADMIN_PASSWORD;
  if (!password) {
    console.error("PORTAL_ADMIN_PASSWORD environment variable is required.");
    process.exit(1);
  }

  let token = "";

  try {
    console.log(`Attempting login with ${email}...`);
    const response = await fetch(`http://localhost:${PORT}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });

    if (response.ok) {
      const body: any = await response.json();
      // Retrieve cookie token using standard getSetCookie method
      const cookies = response.headers.getSetCookie() || [];

      // If Elysia returned a token in the body
      if (body?.data?.token) {
        token = body.data.token;
      } else {
        // Extract from portal_token cookie
        for (const cookie of cookies) {
          const match = cookie.match(/portal_token=([^;]+)/);
          if (match && match[1]) {
            token = match[1];
            break;
          }
        }
      }
      console.log(`Login successful as ${email}!`);
    } else {
      console.log(`Login failed for ${email} with status ${response.status}`);
    }
  } catch (e: any) {
    console.error(`Login connection error for ${email}:`, e.message);
  }

  if (!token) {
    console.error("Could not obtain auth token. Make sure the portal is running on port 4000.");
    process.exit(1);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`
  };

  // Try to register the client
  try {
    console.log("Registering 'FluxLog SDK Test' client...");
    const regResponse = await fetch(`http://localhost:${PORT}/api/v1/clients`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "FluxLog SDK Test",
        tenantId: "fluxlog-sdk-test"
      })
    });

    if (regResponse.ok) {
      const data: any = await regResponse.json();
      console.log("Client registered successfully!");
      console.log("Client Info:", JSON.stringify(data.data || data, null, 2));
      return;
    } else {
      console.log(`Client registration response status: ${regResponse.status}`);
      const errBody: any = await regResponse.json().catch(() => ({}));
      console.log("Registration error payload:", JSON.stringify(errBody));
    }
  } catch (e: any) {
    console.error("Connection error registering client:", e.message);
  }

  // If registration failed (e.g. already exists), query client list to find apiKey
  try {
    console.log("Fetching client list to locate API Key...");
    const listResponse = await fetch(`http://localhost:${PORT}/api/v1/clients`, {
      method: "GET",
      headers
    });

    if (listResponse.ok) {
      const body: any = await listResponse.json();
      const clients = body.data || [];
      const testClient = clients.find((c: any) => c.tenantId === "fluxlog-sdk-test");

      if (testClient) {
        console.log("Found existing client credentials:");
        console.log("Name:", testClient.name);
        console.log("Tenant ID:", testClient.tenantId);
        console.log("API Key:", testClient.apiKey);
        console.log("Allowed Origins:", testClient.allowedOrigins);
      } else {
        console.log("Test client not found in database client list:", JSON.stringify(clients, null, 2));
      }
    } else {
      console.log(`Failed to fetch client list with status ${listResponse.status}`);
    }
  } catch (e: any) {
    console.error("Connection error fetching client list:", e.message);
  }
}

run();
