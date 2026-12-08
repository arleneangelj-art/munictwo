"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  applyProfileChanges,
  captureProfileBaseline,
  hasOfflineProfileChanges,
  hasOtherOfflineChanges,
  mergeOfflineChanges,
  mergeProfileChanges
} = require("../offline-merge");

test("offline profile sync prefers local conflicts and keeps untouched online fields", () => {
  const base = {
    users: [{ id: "patient-1", firstName: "Pat", lastName: "Patient", phone: "111", email: "pat@example.com" }],
    photos: [{ id: "profile-1", slot: "profile-patient-1", fileName: "base.jpg", size: 100, updatedAt: "base" }]
  };
  const queued = structuredClone(base);
  queued.users[0].firstName = "Patricia";
  queued.users[0].phone = "222";
  queued.photos[0].fileName = "offline.jpg";
  queued.photos[0].updatedAt = "offline";
  const latest = structuredClone(base);
  latest.users[0].lastName = "Online";
  latest.users[0].phone = "333";
  latest.photos[0].fileName = "online.jpg";
  latest.photos[0].updatedAt = "online";

  const result = mergeProfileChanges(latest, queued, captureProfileBaseline(base, "patient-1"), "patient-1");

  assert.equal(result.data.users[0].firstName, "Patricia");
  assert.equal(result.data.users[0].lastName, "Online");
  assert.equal(result.data.users[0].phone, "222");
  assert.equal(result.data.photos[0].fileName, "offline.jpg");
  assert.deepEqual(result.mediaIdsToUpload, ["profile-1"]);
  assert.deepEqual(result.conflicts, ["phone", "photo:profile-1"]);
});

test("offline profile sync merges non-conflicting photo and details", () => {
  const base = {
    users: [{ id: "patient-1", firstName: "Pat", phone: "111" }],
    photos: []
  };
  const queued = structuredClone(base);
  queued.users[0].phone = "222";
  queued.photos.push({
    id: "profile-new",
    slot: "profile-patient-1",
    fileName: "new.webp",
    size: 250,
    updatedAt: "offline"
  });
  const latest = {
    users: [{ id: "patient-1", firstName: "Pat", phone: "111" }],
    photos: [],
    appointments: [{ id: "online-appt" }]
  };

  const result = mergeProfileChanges(latest, queued, captureProfileBaseline(base, "patient-1"), "patient-1");

  assert.equal(result.data.users[0].phone, "222");
  assert.equal(result.data.photos[0].id, "profile-new");
  assert.deepEqual(result.mediaIdsToUpload, ["profile-new"]);
  assert.deepEqual(result.conflicts, []);
});

test("admin profile sync preserves unrelated online data and blocks other offline edits", () => {
  const base = {
    users: [{ id: "admin-1", firstName: "Arlene", phone: "111" }],
    photos: [],
    appointments: [{ id: "appointment-1", status: "pending" }]
  };
  const baseline = captureProfileBaseline(base, "admin-1");
  const queued = structuredClone(base);
  queued.users[0].phone = "222";
  const latest = structuredClone(base);
  latest.appointments[0].status = "confirmed";
  assert.equal(hasOfflineProfileChanges(queued, baseline, "admin-1"), true);
  const profileMerge = mergeProfileChanges(latest, queued, baseline, "admin-1");
  const adminData = applyProfileChanges(latest, profileMerge.data, "admin-1");

  assert.equal(hasOtherOfflineChanges(queued, baseline, "admin-1"), false);
  assert.equal(adminData.users[0].phone, "222");
  assert.equal(adminData.appointments[0].status, "confirmed");

  queued.appointments[0].status = "cancelled";
  assert.equal(hasOfflineProfileChanges(queued, baseline, "admin-1"), true);
  assert.equal(hasOtherOfflineChanges(queued, baseline, "admin-1"), true);
});

test("offline snapshot merge keeps local conflicts and combines unrelated online and local changes", () => {
  const base = {
    clinicInfo: { phone: "base", address: "base" },
    appointments: [
      { id: "appt-1", status: "pending", notes: "base" },
      { id: "appt-2", status: "pending" }
    ],
    announcements: [
      { id: "ann-delete", title: "Remove offline" },
      { id: "ann-keep", title: "Keep", body: "base" }
    ],
    services: [{ id: "svc-base", name: "Base" }],
    photos: [{ id: "photo-1", slot: "homepage", fileName: "base.jpg", size: 100, updatedAt: "base" }]
  };
  const offline = structuredClone(base);
  offline.clinicInfo.phone = "local phone";
  offline.appointments[0].status = "confirmed";
  offline.announcements = offline.announcements.filter((item) => item.id !== "ann-delete");
  offline.services.push({ id: "svc-local", name: "Local service" });
  offline.photos[0].fileName = "local.jpg";
  offline.photos[0].updatedAt = "local";
  const online = structuredClone(base);
  online.clinicInfo.phone = "online phone";
  online.clinicInfo.address = "online address";
  online.appointments[0].status = "cancelled";
  online.appointments[0].notes = "online notes";
  online.appointments[1].status = "confirmed";
  online.announcements[0].title = "Changed online";
  online.announcements[1].body = "online body";
  online.services.push({ id: "svc-online", name: "Online service" });
  online.photos[0].fileName = "online.jpg";
  online.photos[0].updatedAt = "online";

  const result = mergeOfflineChanges(base, offline, online);

  assert.equal(result.data.clinicInfo.phone, "local phone");
  assert.equal(result.data.clinicInfo.address, "online address");
  assert.equal(result.data.appointments[0].status, "confirmed");
  assert.equal(result.data.appointments[0].notes, "online notes");
  assert.equal(result.data.appointments[1].status, "confirmed");
  assert.deepEqual(result.data.announcements, [{ id: "ann-keep", title: "Keep", body: "online body" }]);
  assert.deepEqual(result.data.services.map((service) => service.id), ["svc-base", "svc-local", "svc-online"]);
  assert.equal(result.data.photos[0].fileName, "local.jpg");
  assert.deepEqual(result.mediaIdsToUpload, ["photo-1"]);
  assert.ok(result.conflicts.some((path) => path.endsWith("clinicInfo.phone")));
  assert.ok(result.conflicts.some((path) => path.includes("appointments[id:appt-1].status")));
});
