import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createApp } from "./app.js";
import { fixture } from "./test-helper.js";

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

async function openApp(dataFile) {
  const app = await createApp({ dataFile, demo: true });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(path, body, cookie = "") {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      body: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0],
      setCookie: response.headers.get("set-cookie") || "",
    };
  }
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await app.locals.close();
  }
  return { app, request, close };
}
test("authentication never discloses PIN hashes and uses cookie sessions", async (t) => {
  const { request } = await fixture(t);
  assert.deepEqual((await request("/api/session")).body, { user: null });
  assert.equal((await request("/api/state")).status, 401);
  assert.equal((await request("/api/people")).status, 401);
  const people = (await request("/api/team-access", { code: "246810" })).body.people;
  assert.equal(people.length, 4);
  assert.deepEqual(Object.keys(people[0]).sort(), ["id", "name", "role"]);
  assert.equal(
    (await request("/api/login", { id: "alex", pin: "0000" })).status,
    401,
  );
  const login = await request("/api/login", { id: "alex", pin: "1234" });
  assert.equal(login.status, 200);
  assert.ok(login.cookie);
  assert.equal(
    (await request("/api/session", undefined, login.cookie)).body.user.role,
    "chef",
  );
  assert.doesNotMatch(JSON.stringify(login.body), /pin|scrypt/i);
  await request("/api/logout", {}, login.cookie);
  assert.equal(
    (await request("/api/state", undefined, login.cookie)).status,
    401,
  );
});
test('chef PIN opens an audited employee session; ordinary PINs cannot act as a master', async t=>{
  const {request,app}=await fixture(t);
  assert.equal((await request('/api/login',{id:'leo',chefId:'samira',pin:'2345'})).status,401);
  assert.equal((await request('/api/login',{id:'leo',chefId:'alex',pin:'3456'})).status,401);
  const master=await request('/api/login',{id:'leo',chefId:'alex',pin:'1234'});
  assert.equal(master.body.user.id,'leo');assert.equal(master.body.access.chefName,'Alex');
  assert.doesNotMatch(JSON.stringify(master.body),/pinHash|chefPinHash/);
  assert.equal((await request('/api/action',{type:'saveEmployee',name:'No',role:'chef',hourlyRate:0,pin:'5555'},master.cookie)).status,403);
  assert.equal((await request('/api/account/pin',{currentPin:'3456',newPin:'5555',confirmPin:'5555'},master.cookie)).status,403);
  assert.equal((await request('/api/action',{type:'clockOut'},master.cookie)).status,200);
  assert.equal(app.locals.store.read().audit.find(a=>a.type==='clockOut').performedBy,'alex');
  assert.equal(app.locals.store.read().audit.find(a=>a.type==='masterLogin').employeeId,'alex');
  const back=await request('/api/account/return',{},master.cookie);
  assert.equal(back.body.user.id,'alex');assert.equal(back.body.access,undefined);
  assert.equal((await request('/api/state',undefined,master.cookie)).status,401);
  const again=await request('/api/login',{id:'leo',chefId:'alex',pin:'1234'});
  await app.locals.store.transact(s=>{s.employees.find(e=>e.id==='alex').active=false;});
  assert.equal((await request('/api/state',undefined,again.cookie)).status,401);
  assert.equal((await request('/api/login',{id:'leo',chefId:'alex',pin:'1234'})).status,401);
});
test('personal PIN change checks the old PIN and confirmation, keeps only its new session and revokes master sessions when chef PIN changes',async t=>{
  const {request,login,app}=await fixture(t);
  const first=await login('leo','3456'),second=await login('leo','3456');
  assert.equal((await request('/api/account/pin',{currentPin:'0000',newPin:'6789',confirmPin:'6789'},first)).status,401);
  assert.equal((await request('/api/account/pin',{currentPin:'3456',newPin:'6789',confirmPin:'6780'},first)).status,400);
  const changed=await request('/api/account/pin',{id:'alex',currentPin:'3456',newPin:'6789',confirmPin:'6789'},first);
  assert.equal(changed.status,200);assert.equal(changed.body.user.id,'leo');
  assert.equal((await request('/api/state',undefined,first)).status,401);
  assert.equal((await request('/api/state',undefined,second)).status,401);
  assert.equal((await request('/api/state',undefined,changed.cookie)).status,200);
  assert.equal((await request('/api/login',{id:'leo',pin:'3456'})).status,401);
  assert.equal((await request('/api/login',{id:'leo',pin:'6789'})).status,200);
  assert.equal(app.locals.store.read().audit.find(a=>a.type==='changeOwnPin').employeeId,'leo');
  const master=await request('/api/login',{id:'samira',chefId:'alex',pin:'1234'}),chef=await login('alex','1234');
  assert.equal((await request('/api/account/pin',{currentPin:'1234',newPin:'9876',confirmPin:'9876'},chef)).status,200);
  assert.equal((await request('/api/state',undefined,master.cookie)).status,401);
  assert.equal((await request('/api/login',{id:'samira',chefId:'alex',pin:'1234'})).status,401);
  assert.equal((await request('/api/login',{id:'samira',chefId:'alex',pin:'9876'})).status,200);
});
test("login cookies last at least 12 hours and the session survives an application restart", async (t) => {
  const dir = await mkdtemp(`${tmpdir()}/jeffreyys-session-`);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dataFile = `${dir}/db.json`;
  const first = await openApp(dataFile);
  t.after(() => first.close().catch(() => {}));
  const login = await first.request("/api/login", { id: "alex", pin: "1234" });
  assert.equal(login.status, 200);
  assert.match(login.setCookie, /Max-Age=43200\b/);
  assert.match(login.setCookie, /HttpOnly/);
  assert.equal(
    (await first.request("/api/session", undefined, login.cookie)).body.user.id,
    "alex",
  );
  const persisted = JSON.parse(await readFile(`${dataFile}.sessions.json`, "utf8"));
  const record = Object.values(persisted.sessions || {})[0];
  assert.ok(record, "login must persist the session outside process memory");
  assert.ok(record.expires - Date.now() >= TWELVE_HOURS_MS - 5000);
  assert.doesNotMatch(JSON.stringify(persisted), new RegExp(login.cookie.split("=")[1]));
  await first.close();

  const restarted = await openApp(dataFile);
  t.after(() => restarted.close().catch(() => {}));
  const session = await restarted.request("/api/session", undefined, login.cookie);
  assert.equal(session.body.user?.id, "alex");
  assert.equal((await restarted.request("/api/state", undefined, login.cookie)).status, 200);
});
test("logout and employee removal still revoke a persisted session after restart", async (t) => {
  const dir = await mkdtemp(`${tmpdir()}/jeffreyys-session-revoke-`);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dataFile = `${dir}/db.json`;
  const first = await openApp(dataFile);
  t.after(() => first.close().catch(() => {}));
  const chef = await first.request("/api/login", { id: "alex", pin: "1234" });
  const driver = await first.request("/api/login", { id: "mia", pin: "4567" });
  assert.equal(chef.status, 200);
  assert.equal(driver.status, 200);
  await first.close();

  const restarted = await openApp(dataFile);
  t.after(() => restarted.close().catch(() => {}));
  assert.equal((await restarted.request("/api/state", undefined, chef.cookie)).status, 200);
  assert.equal((await restarted.request("/api/logout", {}, chef.cookie)).status, 200);
  assert.equal((await restarted.request("/api/state", undefined, chef.cookie)).status, 401);
  assert.equal((await restarted.request("/api/session", undefined, chef.cookie)).body.user, null);

  const chefAgain = await restarted.request("/api/login", { id: "alex", pin: "1234" });
  assert.equal((await restarted.request("/api/action", { type: "clockOut" }, driver.cookie)).status, 200);
  assert.equal(
    (await restarted.request("/api/action", { type: "deactivateEmployee", id: "mia" }, chefAgain.cookie)).status,
    200,
  );
  assert.equal((await restarted.request("/api/state", undefined, driver.cookie)).status, 401);
});
test("expired persisted sessions are rejected after the 12-hour lifetime", async (t) => {
  const dir = await mkdtemp(`${tmpdir()}/jeffreyys-session-expiry-`);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dataFile = `${dir}/db.json`;
  const first = await openApp(dataFile);
  t.after(() => first.close().catch(() => {}));
  const login = await first.request("/api/login", { id: "leo", pin: "3456" });
  assert.equal(login.status, 200);
  await first.close();

  const persisted = JSON.parse(await readFile(`${dataFile}.sessions.json`, "utf8"));
  for (const session of Object.values(persisted.sessions || {})) session.expires = Date.now() - 1;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${dataFile}.sessions.json`, JSON.stringify(persisted));

  const restarted = await openApp(dataFile);
  t.after(() => restarted.close().catch(() => {}));
  assert.equal((await restarted.request("/api/session", undefined, login.cookie)).body.user, null);
  assert.equal((await restarted.request("/api/state", undefined, login.cookie)).status, 401);
});
