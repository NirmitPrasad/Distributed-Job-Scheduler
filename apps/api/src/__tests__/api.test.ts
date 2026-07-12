import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import app from "../index.js";
import prisma from "@codity/db";

let authToken: string;
let testUserId: string;
let testOrgId: string;
let testProjectId: string;
let testQueueId: string;

const testEmail = `test-${Date.now()}@example.com`;
const testPassword = "testpassword123";

beforeAll(async () => {
  // Register
  const regRes = await request(app)
    .post("/api/auth/register")
    .send({ email: testEmail, password: testPassword, name: "Test User" });

  authToken = regRes.body.user ? regRes.body.accessToken : "";
  testUserId = regRes.body.user?.id;
}, 15000);

afterAll(async () => {
  // Cleanup
  if (testQueueId) {
    await prisma.job.deleteMany({ where: { queueId: testQueueId } });
    await prisma.queue.deleteMany({ where: { id: testQueueId } });
  }
  if (testProjectId) {
    await prisma.project.deleteMany({ where: { id: testProjectId } });
  }
  if (testOrgId) {
    await prisma.orgMembership.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.organization.deleteMany({ where: { id: testOrgId } });
  }
  if (testUserId) {
    await prisma.user.deleteMany({ where: { id: testUserId } });
  }
  await prisma.$disconnect();
});

describe("Health endpoints", () => {
  it("GET /health returns ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /ready returns database status", async () => {
    const res = await request(app).get("/ready");
    expect(res.status).toBe(200);
    expect(res.body.database).toBe("connected");
  });
});

describe("Auth", () => {
  it("POST /api/auth/register creates user", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: `dup-${Date.now()}@test.com`, password: "password123" });

    expect(res.status).toBe(201);
    expect(res.body.user).toBeDefined();
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });

  it("POST /api/auth/login returns tokens", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: testEmail, password: testPassword });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    authToken = res.body.accessToken;
  });

  it("POST /api/auth/login rejects bad credentials", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: testEmail, password: "wrongpassword" });

    expect(res.status).toBe(401);
  });
});

describe("Organizations", () => {
  it("POST /api/organizations creates org", async () => {
    const res = await request(app)
      .post("/api/organizations")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ name: "Test Org", slug: `test-org-${Date.now()}` });

    expect(res.status).toBe(201);
    testOrgId = res.body.id;
  });

  it("GET /api/organizations lists user's orgs", async () => {
    const res = await request(app)
      .get("/api/organizations")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe("Projects", () => {
  it("POST /api/projects creates project", async () => {
    const res = await request(app)
      .post("/api/projects")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ organizationId: testOrgId, name: "Test Project", slug: "test-proj" });

    expect(res.status).toBe(201);
    testProjectId = res.body.id;
  });
});

describe("Queues", () => {
  it("POST /api/queues creates queue", async () => {
    const res = await request(app)
      .post("/api/queues")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        projectId: testProjectId,
        name: "test-queue",
        concurrencyLimit: 5,
        maxRetries: 3,
      });

    expect(res.status).toBe(201);
    testQueueId = res.body.id;
  });

  it("GET /api/queues/:id/stats returns queue stats", async () => {
    const res = await request(app)
      .get(`/api/queues/${testQueueId}/stats`)
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("queuedCount");
  });
});

describe("Jobs", () => {
  it("POST /api/jobs creates immediate job", async () => {
    const res = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ queueId: testQueueId, type: "IMMEDIATE", payload: { key: "value" } });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("QUEUED");
  });

  it("POST /api/jobs with idempotency key is idempotent", async () => {
    const key = `idem-${Date.now()}`;

    const res1 = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ queueId: testQueueId, idempotencyKey: key });

    const res2 = await request(app)
      .post("/api/jobs")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ queueId: testQueueId, idempotencyKey: key });

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(200); // returns existing
    expect(res1.body.id).toBe(res2.body.id); // same job
  });

  it("GET /api/jobs lists jobs with pagination", async () => {
    const res = await request(app)
      .get("/api/jobs?limit=5")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();
    expect(Array.isArray(res.body.data)).toBe(true);
  });
});

describe("Workers", () => {
  it("GET /api/workers lists workers", async () => {
    const res = await request(app)
      .get("/api/workers")
      .set("Authorization", `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});
