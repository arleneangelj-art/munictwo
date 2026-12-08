"use strict";

const assert = require("node:assert/strict");
const { createHash, createHmac } = require("node:crypto");
const { test } = require("node:test");
const { handleSupabaseApi } = require("../lib/supabase-api");

test("patient consultation requests retry concurrent state updates without losing them", async () => {
  const savedFetch = global.fetch;
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET
  };
  const secret = "test-session-secret-with-at-least-thirty-two-bytes";
  const passwordHash = "stored-test-password-hash";
  const user = {
    id: "patient-1",
    firstName: "Pat",
    lastName: "Patient",
    email: "pat@example.com",
    role: "patient",
    active: true,
    passwordHash
  };
  const doctor = {
    id: "doctor-1",
    firstName: "Alex",
    lastName: "Doctor",
    email: "doctor@example.com",
    role: "doctor",
    active: true,
    passwordHash
  };
  const data = {
    users: [
      { id: "admin-1", firstName: "Clinic", lastName: "Admin", email: "admin@example.com", role: "admin", active: true, passwordHash },
      user,
      doctor
    ],
    services: [{ id: "svc-1", name: "Consultation", category: "Consultation", duration: 30, description: "" }],
    homepageTreatments: [],
    appointments: [{
      id: "appt-existing",
      patientId: user.id,
      doctorId: "doctor-1",
      serviceId: "svc-1",
      date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      time: "09:00",
      notes: "",
      status: "pending",
      createdAt: new Date().toISOString()
    }],
    photos: [],
    contactInquiries: [],
    availability: {},
    clinicSchedule: { open: true, hours: "" },
    clinicInfo: {}
  };
  let storedData = data;
  let revision = 4;
  let simulateConcurrentUpdate = true;
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  process.env.SESSION_SECRET = secret;

  const encodedHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify({
    sub: user.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    pwdv: createHash("sha256").update(passwordHash).digest("hex")
  })).toString("base64url");
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(unsignedToken).digest("base64url");
  const cookie = `mune_session=${unsignedToken}.${signature}`;
  const appointment = {
    id: "appt-request-1",
    serviceId: "svc-1",
    doctorId: "doctor-1",
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: "10:00",
    notes: "First consultation"
  };

  global.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/clinic_app_state" && options.method === "GET") {
      return new Response(JSON.stringify([{ payload: storedData, revision }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/mune_save_state" && options.method === "POST") {
      const request = JSON.parse(options.body);
      if (simulateConcurrentUpdate) {
        simulateConcurrentUpdate = false;
        storedData = structuredClone(storedData);
        storedData.appointments[0].status = "confirmed";
        revision += 1;
        return new Response(JSON.stringify({ message: "Clinic data changed in another session.", code: "40001" }), { status: 409 });
      }
      assert.equal(request.p_expected_revision, revision);
      storedData = request.p_payload;
      revision += 1;
      return new Response(JSON.stringify(revision), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${options.method} ${url.pathname}`);
  };

  try {
    const request = {
      method: "POST",
      route: "appointments",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify(appointment))
    };
    const result = await handleSupabaseApi(request);
    assert.equal(result.status, 201);
    assert.equal(revision, 6);
    assert.equal(storedData.appointments.find((item) => item.id === "appt-existing").status, "confirmed");
    assert.equal(storedData.appointments.filter((item) => item.id === appointment.id).length, 1);
    assert.equal(storedData.notifications.filter((item) => item.recipientId === doctor.id).length, 1);
    assert.equal(JSON.parse(result.body.toString("utf8")).data.appointments.length, 2);

    const repeated = await handleSupabaseApi(request);
    assert.equal(repeated.status, 201);
    assert.equal(storedData.appointments.filter((item) => item.id === appointment.id).length, 1);

    const staleProfileData = structuredClone(data);
    staleProfileData.users.find((item) => item.id === user.id).firstName = "Patricia";
    staleProfileData.users.find((item) => item.id === user.id).birthDate = "1990-06-15";
    const profileUpdate = await handleSupabaseApi({
      ...request,
      method: "PUT",
      route: "state",
      body: Buffer.from(JSON.stringify({ data: staleProfileData, version: 4 }))
    });
    assert.equal(profileUpdate.status, 200);
    assert.equal(storedData.users.find((item) => item.id === user.id).firstName, "Patricia");
    assert.equal(storedData.users.find((item) => item.id === user.id).birthDate, "1990-06-15");
    assert.equal(storedData.appointments.find((item) => item.id === "appt-existing").status, "confirmed");
    const invalidBirthDateData = structuredClone(storedData);
    invalidBirthDateData.users.find((item) => item.id === user.id).birthDate = "1990-02-31";
    const invalidBirthDateUpdate = await handleSupabaseApi({
      ...request,
      method: "PUT",
      route: "state",
      body: Buffer.from(JSON.stringify({ data: invalidBirthDateData, version: revision }))
    });
    assert.equal(invalidBirthDateUpdate.status, 400);
    assert.equal(storedData.users.find((item) => item.id === user.id).birthDate, "1990-06-15");
    const patientPhotoData = structuredClone(storedData);
    patientPhotoData.photos.push({
      id: "patient-profile-photo",
      slot: `profile-${user.id}`,
      fileName: "patient.jpg",
      mimeType: "image/jpeg",
      size: 128,
      updatedAt: new Date().toISOString()
    });
    const patientPhotoSave = await handleSupabaseApi({
      ...request,
      method: "PUT",
      route: "state",
      body: Buffer.from(JSON.stringify({ data: patientPhotoData, version: revision }))
    });
    assert.equal(patientPhotoSave.status, 200);
    assert.ok(storedData.photos.some((photo) => photo.id === "patient-profile-photo"));

    const doctorTokenPayload = Buffer.from(JSON.stringify({
      sub: doctor.id,
      exp: Math.floor(Date.now() / 1000) + 3600,
      pwdv: createHash("sha256").update(passwordHash).digest("hex")
    })).toString("base64url");
    const doctorUnsignedToken = `${encodedHeader}.${doctorTokenPayload}`;
    const doctorSignature = createHmac("sha256", secret).update(doctorUnsignedToken).digest("base64url");
    const doctorCookie = `mune_session=${doctorUnsignedToken}.${doctorSignature}`;
    const doctorNotifications = await handleSupabaseApi({
      method: "GET",
      route: "notifications",
      headers: { cookie: doctorCookie, host: "clinic.test" }
    });
    const visibleDoctorNotifications = JSON.parse(doctorNotifications.body.toString("utf8")).notifications;
    assert.equal(visibleDoctorNotifications.length, 1);
    assert.ok(visibleDoctorNotifications.every((item) => item.recipientId === doctor.id));
    const doctorProfileData = structuredClone(storedData);
    doctorProfileData.users.find((item) => item.id === doctor.id).firstName = "Alexandra";
    doctorProfileData.photos.push({
      id: "doctor-profile-photo",
      slot: `profile-${doctor.id}`,
      fileName: "doctor.webp",
      mimeType: "image/webp",
      size: 256,
      updatedAt: new Date().toISOString()
    });
    const doctorPhotoSave = await handleSupabaseApi({
      method: "PUT",
      route: "state",
      headers: { cookie: doctorCookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ data: doctorProfileData, version: revision }))
    });
    assert.equal(doctorPhotoSave.status, 200);
    assert.equal(storedData.users.find((item) => item.id === doctor.id).firstName, "Alexandra");
    assert.ok(storedData.photos.some((photo) => photo.id === "doctor-profile-photo"));
    assert.ok(storedData.photos.some((photo) => photo.id === "patient-profile-photo"));
    const doctorResponseData = JSON.parse(doctorPhotoSave.body.toString("utf8")).data;
    assert.deepEqual(doctorResponseData.photos.map((photo) => photo.id), ["doctor-profile-photo"]);
  } finally {
    global.fetch = savedFetch;
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("appointment status updates retry revision conflicts without overwriting newer clinic data", async () => {
  const savedFetch = global.fetch;
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET
  };
  const secret = "test-session-secret-with-at-least-thirty-two-bytes";
  const passwordHash = "stored-test-password-hash";
  const admin = {
    id: "admin-1",
    firstName: "Clinic",
    lastName: "Admin",
    email: "admin@example.com",
    role: "admin",
    active: true,
    passwordHash
  };
  let storedData = {
    users: [admin],
    services: [],
    homepageTreatments: [],
    appointments: [{
      id: "appt-confirm",
      patientId: "patient-1",
      doctorId: "doctor-1",
      serviceId: "svc-1",
      date: "2030-01-01",
      time: "09:00",
      notes: "",
      status: "pending",
      createdAt: "2029-12-01T00:00:00.000Z"
    }],
    photos: [],
    contactInquiries: [],
    availability: {},
    clinicSchedule: { open: true, hours: "" },
    clinicInfo: { address: "Original address" }
  };
  let revision = 8;
  let simulateConcurrentUpdate = true;
  let saveAttempts = 0;
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  process.env.SESSION_SECRET = secret;

  const encodedHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify({
    sub: admin.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    pwdv: createHash("sha256").update(passwordHash).digest("hex")
  })).toString("base64url");
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(unsignedToken).digest("base64url");
  const cookie = `mune_session=${unsignedToken}.${signature}`;

  global.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/clinic_app_state" && options.method === "GET") {
      return new Response(JSON.stringify([{ payload: storedData, revision }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/mune_save_state" && options.method === "POST") {
      saveAttempts += 1;
      const request = JSON.parse(options.body);
      if (simulateConcurrentUpdate) {
        simulateConcurrentUpdate = false;
        storedData = structuredClone(storedData);
        storedData.clinicInfo.address = "Newer online address";
        revision += 1;
        return new Response(JSON.stringify({ message: "Clinic data changed in another session.", code: "40001" }), { status: 409 });
      }
      assert.equal(request.p_expected_revision, revision);
      storedData = request.p_payload;
      revision += 1;
      return new Response(JSON.stringify(revision), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${options.method} ${url.pathname}`);
  };

  try {
    const result = await handleSupabaseApi({
      method: "PATCH",
      route: "appointments/appt-confirm/status",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ status: "confirmed" }))
    });
    const responseBody = JSON.parse(result.body.toString("utf8"));
    assert.equal(result.status, 200);
    assert.equal(saveAttempts, 2);
    assert.equal(revision, 10);
    assert.equal(storedData.appointments[0].status, "confirmed");
    assert.equal(storedData.clinicInfo.address, "Newer online address");
    assert.equal(responseBody.data.appointments[0].status, "confirmed");

    const invalidReopen = structuredClone(storedData);
    invalidReopen.appointments[0].status = "pending";
    const rejected = await handleSupabaseApi({
      method: "PUT",
      route: "state",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ data: invalidReopen, version: revision }))
    });
    assert.equal(rejected.status, 409);
    assert.equal(storedData.appointments[0].status, "confirmed");
  } finally {
    global.fetch = savedFetch;
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("doctors can update only their own appointments through online and offline sync", async () => {
  const savedFetch = global.fetch;
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET
  };
  const secret = "test-session-secret-with-at-least-thirty-two-bytes";
  const passwordHash = "stored-test-password-hash";
  const admin = { id: "admin-1", firstName: "Clinic", lastName: "Admin", email: "admin@example.com", role: "admin", active: true, passwordHash };
  const doctor = { id: "doctor-1", firstName: "Dr", lastName: "One", email: "doctor@example.com", role: "doctor", active: true, passwordHash };
  const otherDoctor = { id: "doctor-2", firstName: "Dr", lastName: "Two", email: "other@example.com", role: "doctor", active: true, passwordHash };
  const patient = { id: "patient-appt-complete", firstName: "Pat", lastName: "Patient", email: "patient@example.com", role: "patient", active: true, passwordHash };
  const appointment = (id, assignedDoctorId, status) => ({
    id,
    patientId: `patient-${id}`,
    doctorId: assignedDoctorId,
    serviceId: "svc-1",
    date: "2030-01-01",
    time: "09:00",
    notes: "",
    status,
    createdAt: "2029-12-01T00:00:00.000Z"
  });
  let storedData = {
    users: [admin, doctor, otherDoctor, patient],
    services: [],
    homepageTreatments: [{
      title: "Facial surgery",
      description: "Existing category",
      offers: [{ name: "Rhinoplasty", description: "Existing treatment" }]
    }],
    appointments: [
      appointment("appt-complete", doctor.id, "pending"),
      appointment("appt-cancel", doctor.id, "pending"),
      appointment("appt-cancel-confirmed", doctor.id, "confirmed"),
      appointment("appt-offline", doctor.id, "pending"),
      appointment("appt-other", otherDoctor.id, "pending")
    ],
    photos: [],
    contactInquiries: [],
    availability: {},
    clinicSchedule: { open: true, hours: "" },
    clinicInfo: {}
  };
  let revision = 1;
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  process.env.SESSION_SECRET = secret;

  const encodedHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify({
    sub: doctor.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    pwdv: createHash("sha256").update(passwordHash).digest("hex")
  })).toString("base64url");
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(unsignedToken).digest("base64url");
  const cookie = `mune_session=${unsignedToken}.${signature}`;
  const patientPayload = Buffer.from(JSON.stringify({
    sub: patient.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    pwdv: createHash("sha256").update(passwordHash).digest("hex")
  })).toString("base64url");
  const patientUnsignedToken = `${encodedHeader}.${patientPayload}`;
  const patientSignature = createHmac("sha256", secret).update(patientUnsignedToken).digest("base64url");
  const patientCookie = `mune_session=${patientUnsignedToken}.${patientSignature}`;

  global.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/clinic_app_state" && options.method === "GET") {
      return new Response(JSON.stringify([{ payload: storedData, revision }]), { status: 200 });
    }
    if (url.pathname === "/rest/v1/rpc/mune_save_state" && options.method === "POST") {
      const request = JSON.parse(options.body);
      assert.equal(request.p_expected_revision, revision);
      storedData = request.p_payload;
      revision += 1;
      return new Response(JSON.stringify(revision), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${options.method} ${url.pathname}`);
  };

  const statusRequest = (id, status) => handleSupabaseApi({
    method: "PATCH",
    route: `appointments/${id}/status`,
    headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
    body: Buffer.from(JSON.stringify({ status }))
  });

  try {
    assert.equal((await statusRequest("appt-complete", "confirmed")).status, 200);
    assert.equal((await statusRequest("appt-complete", "completed")).status, 200);
    assert.equal(storedData.appointments.find((item) => item.id === "appt-complete").status, "completed");
    const patientNotifications = await handleSupabaseApi({
      method: "GET",
      route: "notifications",
      headers: { cookie: patientCookie, host: "clinic.test" }
    });
    const visiblePatientNotifications = JSON.parse(patientNotifications.body.toString("utf8")).notifications;
    assert.equal(visiblePatientNotifications.length, 2);
    assert.ok(visiblePatientNotifications.every((item) => item.recipientId === patient.id));
    const doctorNotifications = await handleSupabaseApi({
      method: "GET",
      route: "notifications",
      headers: { cookie, host: "clinic.test" }
    });
    assert.deepEqual(JSON.parse(doctorNotifications.body.toString("utf8")).notifications, []);
    assert.equal((await statusRequest("appt-cancel", "cancelled")).status, 200);
    assert.equal((await statusRequest("appt-cancel-confirmed", "cancelled")).status, 200);
    assert.equal((await statusRequest("appt-other", "confirmed")).status, 403);
    assert.equal(storedData.appointments.find((item) => item.id === "appt-other").status, "pending");

    const offlineData = structuredClone(storedData);
    offlineData.appointments = offlineData.appointments.filter((item) => item.doctorId === doctor.id);
    offlineData.appointments.find((item) => item.id === "appt-offline").status = "confirmed";
    offlineData.homepageTreatments[0].title = "Doctor changed category";
    offlineData.homepageTreatments[0].description = "Doctor changed description";
    offlineData.homepageTreatments[0].offers[0].description = "Doctor changed an existing treatment";
    offlineData.homepageTreatments[0].offers.push({ name: "New treatment", description: "Added by doctor" });
    offlineData.availability[doctor.id] = {
      leaveDates: ["2099-12-31", "2099-01-02", "2099-12-31"],
      schedule: "  Clinic hours  "
    };
    const offlineSave = await handleSupabaseApi({
      method: "PUT",
      route: "state",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ data: offlineData, version: revision }))
    });
    assert.equal(offlineSave.status, 200);
    assert.equal(storedData.appointments.find((item) => item.id === "appt-offline").status, "confirmed");
    assert.equal(storedData.homepageTreatments[0].title, "Facial surgery");
    assert.equal(storedData.homepageTreatments[0].description, "Existing category");
    assert.equal(storedData.homepageTreatments[0].offers[0].description, "Existing treatment");
    assert.deepEqual(storedData.homepageTreatments[0].offers[1], { name: "New treatment", description: "Added by doctor" });
    assert.deepEqual(storedData.availability[doctor.id], {
      leaveDates: ["2099-01-02", "2099-12-31"],
      schedule: "Clinic hours"
    });

    const invalidAvailabilityData = structuredClone(storedData);
    invalidAvailabilityData.availability[doctor.id].leaveDates = ["2099-02-31"];
    const invalidAvailabilitySave = await handleSupabaseApi({
      method: "PUT",
      route: "state",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ data: invalidAvailabilityData, version: revision }))
    });
    assert.equal(invalidAvailabilitySave.status, 400);
    assert.deepEqual(storedData.availability[doctor.id].leaveDates, ["2099-01-02", "2099-12-31"]);

    const forgedData = structuredClone(storedData);
    forgedData.appointments.find((item) => item.id === "appt-other").status = "confirmed";
    const forgedSave = await handleSupabaseApi({
      method: "PUT",
      route: "state",
      headers: { cookie, host: "clinic.test", origin: "https://clinic.test" },
      body: Buffer.from(JSON.stringify({ data: forgedData, version: revision }))
    });
    assert.equal(forgedSave.status, 403);
    assert.equal(storedData.appointments.find((item) => item.id === "appt-other").status, "pending");
  } finally {
    global.fetch = savedFetch;
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("photo uploads create the storage bucket when Supabase reports it missing", async () => {
  const savedFetch = global.fetch;
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET
  };
  const secret = "test-session-secret-with-at-least-thirty-two-bytes";
  const passwordHash = "stored-test-password-hash";
  const admin = {
    id: "admin-1",
    email: "admin@example.com",
    role: "admin",
    active: true,
    passwordHash
  };
  const data = { users: [admin], photos: [] };
  const encodedHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify({
    sub: admin.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    pwdv: createHash("sha256").update(passwordHash).digest("hex")
  })).toString("base64url");
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac("sha256", secret).update(unsignedToken).digest("base64url");
  let objectUploadAttempts = 0;
  let bucketCreationAttempts = 0;

  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  process.env.SESSION_SECRET = secret;
  global.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.pathname === "/rest/v1/clinic_app_state" && options.method === "GET") {
      return new Response(JSON.stringify([{ payload: data, revision: 1 }]), { status: 200 });
    }
    if (url.pathname === "/storage/v1/object/clinic-media/photo-1" && options.method === "POST") {
      objectUploadAttempts += 1;
      if (objectUploadAttempts === 1) {
        return new Response(JSON.stringify({ message: "Bucket not found" }), { status: 400 });
      }
      return new Response(JSON.stringify({ Key: "clinic-media/photo-1" }), { status: 200 });
    }
    if (url.pathname === "/storage/v1/bucket" && options.method === "POST") {
      bucketCreationAttempts += 1;
      return new Response(JSON.stringify({ name: "clinic-media" }), { status: 200 });
    }
    throw new Error(`Unexpected Supabase request: ${options.method} ${url.pathname}`);
  };

  try {
    const result = await handleSupabaseApi({
      method: "PUT",
      route: "media/photo-1",
      headers: {
        cookie: `mune_session=${unsignedToken}.${signature}`,
        host: "clinic.test",
        origin: "https://clinic.test",
        "content-type": "image/jpeg",
        "x-media-slot": "homepage-hero"
      },
      body: Buffer.from([0xff, 0xd8, 0xff])
    });

    assert.equal(result.status, 200);
    assert.equal(bucketCreationAttempts, 1);
    assert.equal(objectUploadAttempts, 2);
  } finally {
    global.fetch = savedFetch;
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
