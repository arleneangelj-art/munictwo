"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { capturePatientProfile, mergePatientProfile } = require("../offline-merge");

test("offline profile sync keeps newer online fields and photos", () => {
  const base = {
    users: [{ id: "patient-1", firstName: "Pat", phone: "111", email: "pat@example.com" }],
    photos: [{ id: "profile-1", slot: "profile-patient-1", fileName: "base.jpg", size: 100, updatedAt: "base" }]
  };
  const queued = structuredClone(base);
  queued.users[0].firstName = "Patricia";
  queued.users[0].phone = "222";
  queued.photos[0].fileName = "offline.jpg";
  queued.photos[0].updatedAt = "offline";
  const latest = structuredClone(base);
  latest.users[0].phone = "333";
  latest.photos[0].fileName = "online.jpg";
  latest.photos[0].updatedAt = "online";

  const result = mergePatientProfile(latest, queued, capturePatientProfile(base, "patient-1"), "patient-1");

  assert.equal(result.data.users[0].firstName, "Patricia");
  assert.equal(result.data.users[0].phone, "333");
  assert.equal(result.data.photos[0].fileName, "online.jpg");
  assert.deepEqual(result.mediaIdsToUpload, []);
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

  const result = mergePatientProfile(latest, queued, capturePatientProfile(base, "patient-1"), "patient-1");

  assert.equal(result.data.users[0].phone, "222");
  assert.equal(result.data.photos[0].id, "profile-new");
  assert.deepEqual(result.mediaIdsToUpload, ["profile-new"]);
  assert.deepEqual(result.conflicts, []);
});
