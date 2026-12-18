import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { DataSource } from "typeorm";
import { AppModule } from "../src/app.module";
import { setupApp } from "../src/app.setup";
import { loadEnv } from "../src/config/env";
import { bearer } from "./helpers";

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const uniq = () =>
  `VD${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

async function mkOrg(demoNow: string | null) {
  const code = uniq();
  const token = (
    await http
      .post("/api/v1/auth/signup")
      .send({
        organizationName: "Công ty vendor",
        organizationCode: code,
        fullName: "Chủ",
        email: "o@vd.vn",
        password: "matkhau123",
      })
      .expect(201)
  ).body.accessToken as string;
  const org = String(
    (await ds.query("SELECT id FROM organizations WHERE code = $1", [code]))[0]
      .id,
  );
  if (demoNow)
    await ds.query("UPDATE organizations SET demo_now = $1 WHERE id = $2", [
      demoNow,
      org,
    ]);
  return { token, org };
}
async function mkSite(
  t: { token: string; org: string },
  kwp: number,
  opts: { vendor?: boolean; created?: string; deleted?: boolean } = {},
) {
  const customer = (
    await http
      .post("/api/v1/customers")
      .set(bearer(t.token))
      .send({ name: "KH", contactName: "Ba", phone: "0901234567" })
      .expect(201)
  ).body.id as string;
  const site = (
    await http
      .post("/api/v1/sites")
      .set(bearer(t.token))
      .send({
        customerId: customer,
        name: "S",
        capacityKwp: kwp,
        connectorVendor: "growatt",
        simulationProfile: "output_drop",
        devices: [
          {
            type: "inverter",
            vendor: "growatt",
            serial: `SN-${Math.random().toString(36).slice(2, 10)}`,
            ratedKw: 10,
          },
        ],
      })
      .expect(201)
  ).body.id as string;
  if (opts.vendor)
    await ds.query(
      "UPDATE sites SET telemetry_source = 'vendor' WHERE id = $1",
      [site],
    );
  const c = opts.created ?? "2025-01-01 00:00:00";
  await ds.query(
    "UPDATE sites SET created_at = $1, deleted_at = $2 WHERE id = $3",
    [c, opts.deleted ? c : null, site],
  );
  await ds.query(
    "UPDATE customers SET created_at = $1, deleted_at = $2 WHERE id = $3",
    [c, opts.deleted ? c : null, customer],
  );
  return { customer, site };
}
const snap = async (t: { token: string }) => {
  const d = (
    await http.get("/api/v1/dashboard").set(bearer(t.token)).expect(200)
  ).body;
  const k = (
    await http.get("/api/v1/customers").set(bearer(t.token)).expect(200)
  ).body;
  const i = (
    await http.get("/api/v1/reports/impact").set(bearer(t.token)).expect(200)
  ).body;
  return {
    kpis: d.kpis,
    status: d.plantStatus,
    custTotal: k.summary.total,
    sitesManaged: i.sitesManaged.value,
  };
};

beforeAll(async () => {
  const mod = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.listen(0, "127.0.0.1");
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
});
afterAll(async () => {
  await app.close();
});

describe("real vendor sites under a past demo clock", () => {
  it("counts live vendor sites + their customers, keeps simulated clock behaviour and excludes soft-deleted mock", async () => {
    const A = await mkOrg("2025-01-20 05:45:00");
    await mkSite(A, 520); // simulated live
    await mkSite(A, 100, { deleted: true }); // soft-deleted mock (deleted_at = created_at)
    const before = await snap(A);
    expect(before.kpis).toMatchObject({
      customers: 1,
      plants: 1,
      capacityMwp: 0.52,
    });
    expect(before.custTotal).toBe(1);
    expect(before.sitesManaged).toBe(0);

    await mkSite(A, 10, { vendor: true, created: new Date().toISOString() });
    await mkSite(A, 20, { vendor: true, created: new Date().toISOString() });
    const after = await snap(A);
    expect(after.kpis).toMatchObject({
      customers: 3,
      plants: 3,
      capacityMwp: 0.55,
    });
    expect(after.custTotal).toBe(3);
    expect(after.sitesManaged).toBe(2);
    console.log("BEFORE/AFTER", JSON.stringify({ before, after }));
  });

  it("org without vendor sites is unchanged", async () => {
    const B = await mkOrg("2025-01-20 05:45:00");
    await mkSite(B, 520);
    await mkSite(B, 50, { created: "2026-12-18 00:00:00" }); // simulated after the clock: still hidden
    const s = await snap(B);
    expect(s.kpis).toMatchObject({
      customers: 1,
      plants: 1,
      capacityMwp: 0.52,
    });
    expect(s.custTotal).toBe(1);
    expect(s.sitesManaged).toBe(0);
  });
});
