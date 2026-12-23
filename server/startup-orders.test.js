import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:net";

const credentials = {
  username: "winorder",
  password: "test-password-for-winorder-123456789",
};

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function orderBody(id) {
  return JSON.stringify({
    OrderList: {
      CreateDateTime: new Date().toISOString(),
      Order: {
        OrderID: id,
        StoreData: { StoreID: "1" },
        Customer: {
          DeliveryAddress: {
            Street: "Teststraße",
            HouseNo: "1",
            Zip: "80802",
            City: "München",
          },
        },
        AddInfo: {
          DeliverType: "Lieferung",
          PaymentType: "Lieferservice Spezial",
          Total: "12.00",
        },
      },
    },
  });
}

test("WinOrder deliveries that arrive while the server is starting are stored and listed", async (t) => {
  const dir = await mkdtemp(`${tmpdir()}/jeffreyys-startup-`);
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DEMO_MODE: "true",
      DATA_FILE: `${dir}/state.json`,
      WINORDER_USERNAME: credentials.username,
      WINORDER_PASSWORD: credentials.password,
      STARTUP_DELAY_MS: "700",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  const auth =
    "Basic " +
    Buffer.from(`${credentials.username}:${credentials.password}`).toString(
      "base64",
    );
  let response;
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    try {
      response = await fetch(`${base}/sendorder`, {
        method: "POST",
        headers: { authorization: auth, "content-type": "application/json" },
        body: orderBody("STARTUP-1"),
      });
      break;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  assert.ok(response, "server accepted a connection during startup");
  assert.equal(
    response.status,
    200,
    `startup WinOrder POST returned ${response.status}: ${await response.clone().text()}`,
  );
  assert.equal((await response.json()).data.imported, 1);

  const login = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "leo", pin: "3456" }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  const state = await (
    await fetch(`${base}/api/state`, { headers: { cookie } })
  ).json();
  const queued = state.availableOrders.find(
    (order) => order.orderNumber === "STARTUP-1",
  );
  assert.ok(queued, "startup delivery is listed in Verfügbare Bestellungen");
  assert.equal(queued.status, "available");
  assert.ok(queued.platform);
});
