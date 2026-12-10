"use strict";

const { createHash, createHmac, randomBytes, randomUUID, scrypt: scryptCallback, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(scryptCallback);
const COOKIE_NAME = "mune_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_SIZE = 3 * 1024 * 1024;
const MEDIA_BUCKET = "clinic-media";
const USER_ROLES = new Set(["admin", "doctor", "secretary", "patient"]);
const APPOINTMENT_STATUSES = new Set(["pending", "confirmed", "completed", "cancelled"]);
const APPOINTMENT_PAYMENT_METHODS = new Set(["gcash", "cash"]);
const CONSULTATION_FEE_PHP = 800;
const AFTERCARE_STATUSES = new Set(["Awaiting Aftercare", "Under Monitoring", "Follow-up Required", "Recovery Completed"]);

function apiError(message, status) {
  return Object.assign(new Error(message), { status });
}

function validDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addNotification(data, recipientId, type, title, body, appointmentId) {
  if (!recipientId) return;
  if (!Array.isArray(data.notifications)) data.notifications = [];
  data.notifications.push({
    id: `notification-${randomUUID()}`,
    recipientId,
    appointmentId,
    type,
    title,
    body,
    createdAt: new Date().toISOString()
  });
}

function notifyDoctorOfAppointment(data, appointment) {
  if (!appointment.doctorId) return;
  const patient = data.users.find((item) => item.id === appointment.patientId);
  const service = data.services.find((item) => item.id === appointment.serviceId);
  const patientName = patient ? `${patient.firstName} ${patient.lastName}`.trim() : "A patient";
  addNotification(
    data,
    appointment.doctorId,
    "new-appointment",
    "New appointment request",
    `${patientName} requested ${service ? service.name : "an appointment"} for ${appointment.date} at ${appointment.time}.`,
    appointment.id
  );
}

function notifyDoctorOfAftercareAssignment(data, appointment) {
  const patient = data.users.find((item) => item.id === appointment.patientId);
  const doctor = data.users.find((item) => item.id === appointment.doctorId);
  const patientName = patient ? `${patient.firstName} ${patient.lastName}`.trim() : "A patient";
  const doctorName = doctor ? `Dr. ${doctor.firstName} ${doctor.lastName}`.trim() : "Your doctor";
  addNotification(data, appointment.doctorId, "aftercare-assigned", "Patient assigned for aftercare", `${patientName} has been added to your aftercare list.`);
  addNotification(data, appointment.patientId, "aftercare-assigned", "Your doctor was assigned", `${doctorName} will support your aftercare.`);
}

function notifyPatientOfAppointmentStatus(data, appointment) {
  const doctor = data.users.find((item) => item.id === appointment.doctorId);
  const service = data.services.find((item) => item.id === appointment.serviceId);
  const doctorName = doctor ? `Dr. ${doctor.firstName} ${doctor.lastName}`.trim() : "The clinic";
  addNotification(
    data,
    appointment.patientId,
    "appointment-status",
    `Appointment ${appointment.status}`,
    `${doctorName} · ${service ? service.name : "Appointment"} · ${appointment.date} at ${appointment.time}.`,
    appointment.id
  );
}

function assignedAftercarePair(data, patientId, doctorId) {
  return Array.isArray(data.appointments) && data.appointments.some((item) =>
    item.patientId === patientId && item.doctorId === doctorId && item.status !== "cancelled"
  );
}

function requireAftercarePair(data, user, patientId, doctorId) {
  if (!["patient", "doctor", "admin"].includes(user.role)) {
    throw apiError("You do not have permission to access aftercare conversations.", 403);
  }
  const users = Array.isArray(data.users) ? data.users : [];
  if (!users.some((item) => item.id === patientId && item.role === "patient")
    || !users.some((item) => item.id === doctorId && item.role === "doctor")) {
    throw apiError("Aftercare conversation not found.", 404);
  }
  if (user.role === "patient" && user.id !== patientId
    || user.role === "doctor" && user.id !== doctorId
    || user.role !== "admin" && !assignedAftercarePair(data, patientId, doctorId)) {
    throw apiError("You do not have permission to access this aftercare conversation.", 403);
  }
}

function visibleAftercare(data, user) {
  requireUser(user);
  if (!["patient", "doctor", "admin"].includes(user.role)) {
    throw apiError("You do not have permission to access aftercare conversations.", 403);
  }
  const canSeePair = (item) => user.role === "admin"
    || user.role === "patient" && item.patientId === user.id
    || user.role === "doctor" && item.doctorId === user.id;
  const assigned = (item) => user.role === "admin" || assignedAftercarePair(data, item.patientId, item.doctorId);
  const pairs = new Map();
  for (const appointment of Array.isArray(data.appointments) ? data.appointments : []) {
    if (!appointment.doctorId || appointment.status === "cancelled") continue;
    if (user.role === "patient" && appointment.patientId !== user.id
      || user.role === "doctor" && appointment.doctorId !== user.id) continue;
    const patient = data.users.find((item) => item.id === appointment.patientId && item.role === "patient");
    const doctor = data.users.find((item) => item.id === appointment.doctorId && item.role === "doctor");
    if (!patient || !doctor) continue;
    const key = `${appointment.patientId}::${appointment.doctorId}`;
    const existing = pairs.get(key);
    if (!existing || `${appointment.date}${appointment.time}` > `${existing.date}${existing.time}`) {
      pairs.set(key, {
        patientId: appointment.patientId,
        doctorId: appointment.doctorId,
        date: appointment.date,
        time: appointment.time,
        patient: { id: patient.id, firstName: patient.firstName, lastName: patient.lastName, email: patient.email },
        doctor: { id: doctor.id, firstName: doctor.firstName, lastName: doctor.lastName, specialty: doctor.specialty || "" }
      });
    }
  }
  return {
    pairs: [...pairs.values()],
    cases: (Array.isArray(data.aftercareCases) ? data.aftercareCases : [])
      .filter((item) => canSeePair(item) && assigned(item))
      .map((item) => {
        if (user.role !== "patient") return item;
        const { followUpNotes, ...patientCase } = item;
        return patientCase;
      }),
    messages: (Array.isArray(data.aftercareMessages) ? data.aftercareMessages : []).filter((item) => canSeePair(item) && assigned(item))
  };
}

function getAftercareCase(data, patientId, doctorId) {
  if (!Array.isArray(data.aftercareCases)) data.aftercareCases = [];
  let item = data.aftercareCases.find((entry) => entry.patientId === patientId && entry.doctorId === doctorId);
  if (!item) {
    item = {
      id: `aftercare-${randomUUID()}`,
      patientId,
      doctorId,
      status: "Awaiting Aftercare",
      instructions: "",
      followUpNotes: [],
      updatedAt: new Date().toISOString()
    };
    data.aftercareCases.push(item);
  }
  if (!Array.isArray(item.followUpNotes)) item.followUpNotes = [];
  return item;
}

async function loadAftercare(user) {
  requireRole(user, ["patient", "doctor", "admin"]);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 503);
    const pairs = new Map();
    for (const appointment of snapshot.data.appointments || []) {
      if (!appointment.doctorId || appointment.status === "cancelled") continue;
      if (user.role === "patient" && appointment.patientId !== user.id) continue;
      if (user.role === "doctor" && appointment.doctorId !== user.id) continue;
      pairs.set(`${appointment.patientId}::${appointment.doctorId}`, {
        patientId: appointment.patientId,
        doctorId: appointment.doctorId
      });
    }
    let changed = false;
    for (const pair of pairs.values()) {
      if (!(snapshot.data.aftercareCases || []).some((item) =>
        item.patientId === pair.patientId && item.doctorId === pair.doctorId
      )) {
        getAftercareCase(snapshot.data, pair.patientId, pair.doctorId);
        changed = true;
      }
    }
    let version = snapshot.version;
    if (changed) {
      try {
        version = await saveSnapshot(snapshot.data, snapshot.version);
      } catch (error) {
        if (error.status !== 409 || attempt === 2) throw error;
        continue;
      }
    }
    return { ...visibleAftercare(snapshot.data, user), version };
  }
  throw apiError("Aftercare information changed online. Please try again.", 409);
}

async function updateAftercareCase(input, user) {
  requireRole(user, ["doctor", "admin"]);
  const patientId = String(input.patientId || "");
  const doctorId = String(input.doctorId || "");
  if (!patientId || !doctorId) throw apiError("Choose a patient and doctor.", 400);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    requireAftercarePair(snapshot.data, user, patientId, doctorId);
    const careCase = getAftercareCase(snapshot.data, patientId, doctorId);
    let patientVisibleUpdate = false;
    if (Object.prototype.hasOwnProperty.call(input, "status")) {
      if (!AFTERCARE_STATUSES.has(input.status)) throw apiError("Choose a valid aftercare status.", 400);
      patientVisibleUpdate = patientVisibleUpdate || careCase.status !== input.status;
      careCase.status = input.status;
    }
    if (Object.prototype.hasOwnProperty.call(input, "instructions")) {
      if (typeof input.instructions !== "string" || input.instructions.length > 5000) {
        throw apiError("Aftercare instructions must be 5,000 characters or fewer.", 400);
      }
      const instructions = input.instructions.trim();
      patientVisibleUpdate = patientVisibleUpdate || careCase.instructions !== instructions;
      careCase.instructions = instructions;
    }
    if (Object.prototype.hasOwnProperty.call(input, "followUpNote")) {
      const text = typeof input.followUpNote === "string" ? input.followUpNote.trim() : "";
      const noteId = String(input.noteId || "");
      if (!text || text.length > 3000 || !/^note-[A-Za-z0-9_-]{1,100}$/.test(noteId)) {
        throw apiError("Enter a follow-up note of up to 3,000 characters.", 400);
      }
      const existingNote = careCase.followUpNotes.find((item) => item.id === noteId);
      if (existingNote && (existingNote.doctorId !== user.id || existingNote.text !== text)) {
        throw apiError("That follow-up note identifier has already been used.", 409);
      }
      if (!existingNote) {
        careCase.followUpNotes.push({
          id: noteId,
          doctorId: user.id,
          text,
          createdAt: new Date().toISOString()
        });
      }
    }
    careCase.updatedAt = new Date().toISOString();
    if (patientVisibleUpdate) {
      addNotification(
        snapshot.data,
        patientId,
        "aftercare-update",
        "Your aftercare plan was updated",
        "Your care team has updated your recovery information."
      );
    }
    try {
      const version = await saveSnapshot(snapshot.data, snapshot.version);
      return { ...visibleAftercare(snapshot.data, user), version };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Aftercare information changed online. Please try again.", 409);
}

async function createAftercareMessage(input, user) {
  requireRole(user, ["patient", "doctor"]);
  const patientId = String(input.patientId || "");
  const doctorId = String(input.doctorId || "");
  const id = String(input.id || "");
  const text = typeof input.text === "string" ? input.text.trim() : "";
  const attachmentId = input.attachment && String(input.attachment.id || "");
  const attachmentName = input.attachment && String(input.attachment.fileName || "").trim();
  const attachmentType = input.attachment && String(input.attachment.mimeType || "").toLowerCase();
  if (!patientId || !doctorId || !/^msg-[A-Za-z0-9_-]{1,100}$/.test(id)) {
    throw apiError("Invalid aftercare message.", 400);
  }
  if (!text && !attachmentId) throw apiError("Write a message or attach a recovery photo.", 400);
  if (text.length > 5000) throw apiError("Messages must be 5,000 characters or fewer.", 400);
  if (attachmentId && user.role !== "patient") throw apiError("Only patients can attach recovery photos.", 403);
  if (attachmentId && (!/^aftercare-[A-Za-z0-9_-]{1,100}$/.test(attachmentId)
    || !attachmentName || attachmentName.length > 255 || !IMAGE_TYPES.has(attachmentType))) {
    throw apiError("The recovery photo details are invalid.", 400);
  }
  if (user.role === "patient" && user.id !== patientId
    || user.role === "doctor" && user.id !== doctorId) {
    throw apiError("You do not have permission to send this aftercare message.", 403);
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    requireAftercarePair(snapshot.data, user, patientId, doctorId);
    if (!Array.isArray(snapshot.data.aftercareMessages)) snapshot.data.aftercareMessages = [];
    const duplicate = snapshot.data.aftercareMessages.find((item) => item.id === id);
    if (duplicate) {
      if (duplicate.senderId !== user.id || duplicate.patientId !== patientId || duplicate.doctorId !== doctorId) {
        throw apiError("This message identifier has already been used.", 409);
      }
      return { ...visibleAftercare(snapshot.data, user), version: snapshot.version };
    }
    getAftercareCase(snapshot.data, patientId, doctorId);
    const message = {
      id,
      patientId,
      doctorId,
      senderId: user.id,
      text,
      attachment: attachmentId ? { id: attachmentId, fileName: attachmentName, mimeType: attachmentType } : null,
      createdAt: new Date().toISOString(),
      readAt: null
    };
    snapshot.data.aftercareMessages.push(message);
    const recipientId = user.role === "patient" ? doctorId : patientId;
    addNotification(
      snapshot.data,
      recipientId,
      "aftercare-message",
      user.role === "patient" ? "New aftercare message" : "Your doctor replied",
      user.role === "patient" ? "A patient sent you an aftercare message." : "Your doctor sent you an aftercare message."
    );
    try {
      const version = await saveSnapshot(snapshot.data, snapshot.version);
      return { ...visibleAftercare(snapshot.data, user), version };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Aftercare messages changed online. Please try again.", 409);
}

async function markAftercareRead(input, user) {
  requireRole(user, ["patient", "doctor"]);
  const patientId = String(input.patientId || "");
  const doctorId = String(input.doctorId || "");
  if (!patientId || !doctorId) throw apiError("Choose a patient and doctor.", 400);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    requireAftercarePair(snapshot.data, user, patientId, doctorId);
    if (!Array.isArray(snapshot.data.aftercareMessages)) snapshot.data.aftercareMessages = [];
    const readAt = new Date().toISOString();
    let changed = false;
    for (const message of snapshot.data.aftercareMessages) {
      if (message.patientId === patientId && message.doctorId === doctorId
        && message.senderId !== user.id && !message.readAt) {
        message.readAt = readAt;
        changed = true;
      }
    }
    if (!changed) return { ...visibleAftercare(snapshot.data, user), version: snapshot.version };
    try {
      const version = await saveSnapshot(snapshot.data, snapshot.version);
      return { ...visibleAftercare(snapshot.data, user), version };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Aftercare messages changed online. Please try again.", 409);
}

function notificationsForUser(data, user) {
  return user && Array.isArray(data && data.notifications)
    ? data.notifications.filter((item) => item.recipientId === user.id)
    : [];
}

function configuration() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.SESSION_SECRET;
  if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("SUPABASE_URL must use HTTPS.");
  return { url: parsed.origin, key, secret };
}

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signSession(user) {
  const { secret } = configuration();
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({
    sub: user.id,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
    pwdv: createHash("sha256").update(user.passwordHash).digest("hex")
  }));
  const unsigned = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");
  return `${unsigned}.${signature}`;
}

function parseCookies(headers) {
  const value = headers.cookie || headers.Cookie || "";
  const pair = String(value).split(";").map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE_NAME}=`));
  return pair ? pair.slice(COOKIE_NAME.length + 1) : "";
}

function secureEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

function verifySession(token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const unsigned = `${parts[0]}.${parts[1]}`;
  const expected = createHmac("sha256", configuration().secret).update(unsigned).digest("base64url");
  if (!secureEqual(parts[2], expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!claims.sub || !claims.pwdv || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

function cookie(token, request) {
  const secure = request.headers["x-forwarded-proto"] === "https" || process.env.VERCEL === "1" ? "; Secure" : "";
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`;
}

function expiredCookie(request) {
  const secure = request.headers["x-forwarded-proto"] === "https" || process.env.VERCEL === "1" ? "; Secure" : "";
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === String(request.headers.host || "");
  } catch {
    return false;
  }
}

async function supabaseFetch(path, options) {
  const { url, key } = configuration();
  const headers = {
    apikey: key,
    ...(options && options.headers || {})
  };
  if (!key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}${path}`, {
    ...options,
    headers
  });
  let result = null;
  if (options && options.raw) {
    result = null;
  } else {
    const text = await response.text();
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        result = text;
      }
    }
  }
  if (!response.ok) {
    const message = result && typeof result === "object" ? result.message || result.details || result.error : "";
    const error = apiError(message || "Supabase could not complete the request.", response.status);
    if (response.status === 409 || result && result.code === "40001") error.status = 409;
    throw error;
  }
  return { result, response };
}

async function readSnapshot() {
  const { result } = await supabaseFetch(
    "/rest/v1/clinic_app_state?select=payload,revision&singleton_id=eq.1",
    { method: "GET", headers: { Accept: "application/json" } }
  );
  return result && result.length ? { data: result[0].payload, version: Number(result[0].revision) } : { data: null, version: null };
}

async function saveSnapshot(data, expectedVersion) {
  const { result } = await supabaseFetch("/rest/v1/rpc/mune_save_state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_payload: data, p_expected_revision: expectedVersion })
  });
  return Number(result);
}

async function registerSnapshot(user, initialData) {
  const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL;
  const { result } = await supabaseFetch("/rest/v1/rpc/mune_register_user", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ p_user: user, p_initial_payload: initialData, p_initial_admin_email: initialAdminEmail || null })
  });
  return { data: result.payload, version: Number(result.revision), role: result.role };
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

function publicDoctor(user) {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    active: user.active !== false,
    specialty: user.specialty || "",
    journey: user.journey || "",
    awards: user.awards || ""
  };
}

function visibleData(source, user) {
  if (!source) return null;
  const data = structuredClone(source);
  delete data.aftercareCases;
  delete data.aftercareMessages;
  data.notifications = notificationsForUser(data, user);
  const doctors = data.users.filter((item) => item.role === "doctor" && item.active !== false);
  if (!user) {
    data.notifications = [];
    data.users = doctors.map(publicDoctor);
    data.appointments = [];
    data.contactInquiries = [];
    data.photos = data.photos.filter((item) => !String(item.slot).startsWith("profile-"));
  } else if (user.role === "patient") {
    const assignedDoctorIds = new Set(source.appointments
      .filter((item) => item.patientId === user.id && item.doctorId && item.status !== "cancelled")
      .map((item) => item.doctorId));
    data.users = [...doctors, ...source.users.filter((item) => item.role === "doctor" && assignedDoctorIds.has(item.id))]
      .filter((item, index, list) => list.findIndex((entry) => entry.id === item.id) === index)
      .map(publicDoctor);
    data.users.push(publicUser(source.users.find((item) => item.id === user.id)));
    data.appointments = data.appointments.filter((item) => item.patientId === user.id);
    data.contactInquiries = [];
    data.photos = data.photos.filter((item) => !String(item.slot).startsWith("profile-") || item.slot === `profile-${user.id}`);
  } else if (user.role === "doctor") {
    const appointments = data.appointments.filter((item) => item.doctorId === user.id);
    const patientIds = new Set(appointments.map((item) => item.patientId));
    data.users = [...doctors, ...source.users.filter((item) => patientIds.has(item.id)), source.users.find((item) => item.id === user.id)]
      .filter(Boolean)
      .filter((item, index, list) => list.findIndex((entry) => entry.id === item.id) === index)
      .map((item) => item.role === "doctor" ? publicDoctor(item) : publicUser(item));
    data.appointments = appointments;
    data.contactInquiries = [];
    data.photos = data.photos.filter((item) => !String(item.slot).startsWith("profile-") || item.slot === `profile-${user.id}`);
  } else {
    data.users = data.users.map(publicUser);
    if (user.role !== "admin") {
      data.contactInquiries = [];
      data.photos = data.photos.filter((item) => !String(item.slot).startsWith("profile-") || item.slot === `profile-${user.id}`);
    }
  }
  return data;
}

function canCreateInitialAdmin(data) {
  return !data || !Array.isArray(data.users) || data.users.length === 0;
}

function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

async function verifyPassword(password, hash) {
  if (typeof hash !== "string") return false;
  if (/^[a-f0-9]{64}$/i.test(hash)) {
    return secureEqual(createHash("sha256").update(password).digest("hex"), hash.toLowerCase());
  }
  const parts = hash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" || !/^[a-f0-9]{32}$/i.test(parts[1]) || !/^[a-f0-9]{128}$/i.test(parts[2])) return false;
  const calculated = await scrypt(password, Buffer.from(parts[1], "hex"), 64);
  return secureEqual(calculated.toString("hex"), parts[2]);
}

function requireUser(user) {
  if (!user) throw apiError("Please sign in to continue.", 401);
  return user;
}

function requireRole(user, roles) {
  requireUser(user);
  if (!roles.includes(user.role)) throw apiError("You do not have permission to do that.", 403);
}

async function currentUser(request, snapshot) {
  const token = parseCookies(request.headers);
  const claims = verifySession(token);
  if (!claims || !snapshot.data) return null;
  const found = snapshot.data.users.find((item) => item.id === claims.sub && item.active !== false);
  if (!found || !secureEqual(claims.pwdv, createHash("sha256").update(found.passwordHash || "").digest("hex"))) return null;
  return found;
}

function cleanInitialData(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw apiError("Clinic setup data is required for the first account.", 400);
  const data = structuredClone(value);
  data.users = [];
  data.appointments = [];
  data.notifications = [];
  data.contactInquiries = [];
  data.services = Array.isArray(data.services) ? data.services : [];
  data.photos = Array.isArray(data.photos) ? data.photos.filter((photo) => photo && !String(photo.slot).startsWith("profile-")) : [];
  return data;
}

async function login(input) {
  const email = String(input.email || "").trim().toLowerCase();
  if (!validEmail(email) || typeof input.password !== "string") throw apiError("Enter a valid email address and password.", 400);
  const snapshot = await readSnapshot();
  const user = snapshot.data && snapshot.data.users.find((item) => item.email.toLowerCase() === email && item.active !== false);
  if (!user || !await verifyPassword(input.password, user.passwordHash)) throw apiError("We couldn’t verify those details. Please try again.", 401);
  if (/^[a-f0-9]{64}$/i.test(user.passwordHash)) {
    user.passwordHash = await hashPassword(input.password);
    snapshot.version = await saveSnapshot(snapshot.data, snapshot.version);
  }
  return { snapshot, user, token: signSession(user) };
}

async function register(input) {
  const firstName = String(input.firstName || "").trim();
  const lastName = String(input.lastName || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const password = input.password;
  if (!firstName || firstName.length > 100 || !lastName || lastName.length > 100 || !validEmail(email)
    || typeof password !== "string" || password.length < 8 || password.length > 200) {
    throw apiError("Enter your name, a valid email address, and a password of at least 8 characters.", 400);
  }
  const snapshot = await readSnapshot();
  const user = {
    id: `user-${randomUUID()}`,
    firstName,
    lastName,
    email,
    role: "patient",
    active: true,
    phone: String(input.phone || "").trim().slice(0, 40),
    specialty: "",
    journey: "",
    awards: "",
    passwordHash: await hashPassword(password)
  };
  const initialData = snapshot.data ? null : cleanInitialData(input.initialData);
  const result = await registerSnapshot(user, initialData);
  user.role = result.role;
  return { snapshot: { data: result.data, version: result.version }, user, token: signSession(user) };
}

function replaceArrayById(current, incoming) {
  if (!Array.isArray(incoming)) return current;
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const candidate of incoming) {
    const old = byId.get(candidate.id);
    if (!old) continue;
    byId.set(candidate.id, { ...old, ...candidate });
  }
  return Array.from(byId.values());
}

function validateStaffAppointmentTransitions(current, incoming) {
  const existingById = new Map(current.map((item) => [item.id, item]));
  for (const candidate of incoming) {
    const existing = existingById.get(candidate.id);
    if (!existing) {
      if (candidate.status !== "pending") {
        throw apiError("New appointments must be pending.", 400);
      }
      continue;
    }
    if (candidate.status === existing.status) continue;
    const valid = existing.status === "pending" && ["confirmed", "cancelled"].includes(candidate.status)
      || existing.status === "confirmed" && ["completed", "cancelled"].includes(candidate.status)
      || existing.status === "cancelled" && candidate.status === "pending";
    if (!valid) {
      throw apiError("This appointment status changed online and cannot be applied automatically. Review the saved offline changes.", 409);
    }
  }
}

function mergeStaffAppointments(data, incoming) {
  validateStaffAppointmentTransitions(data.appointments, incoming);
  const existingById = new Map(data.appointments.map((item) => [item.id, item]));
  for (const candidate of incoming) {
    const existing = existingById.get(candidate.id);
    if (!existing) {
      notifyDoctorOfAppointment(data, candidate);
    } else if (existing.status !== candidate.status
      && ["confirmed", "completed", "cancelled"].includes(candidate.status)) {
      notifyPatientOfAppointmentStatus(data, { ...existing, ...candidate });
    }
  }
  data.appointments = incoming;
}

function mergeAdminState(current, incoming) {
  const next = structuredClone(current);
  for (const key of ["homepageTreatments", "announcements", "availability", "clinicSchedule", "clinicInfo", "photos"]) {
    if (Object.prototype.hasOwnProperty.call(incoming, key)) next[key] = incoming[key];
  }
  if (Array.isArray(incoming.services)) next.services = incoming.services;
  if (Array.isArray(incoming.users)) {
    const oldById = new Map(current.users.map((item) => [item.id, item]));
    const nextUsers = incoming.users.map((candidate) => {
      const old = oldById.get(candidate.id);
      if (!old) throw apiError("Create new accounts through the account form.", 400);
      if (!USER_ROLES.has(candidate.role)) throw apiError("Invalid user role.", 400);
      return { ...old, ...candidate, passwordHash: old.passwordHash };
    });
    const emails = new Set();
    for (const item of nextUsers) {
      const email = String(item.email || "").toLowerCase();
      if (!validEmail(email) || emails.has(email)) throw apiError("Each user must have a unique, valid email address.", 409);
      emails.add(email);
    }
    const requestedIds = new Set(nextUsers.map((item) => item.id));
    const deletedDoctorWithAppointments = current.users.some((item) =>
      item.role === "doctor" && !requestedIds.has(item.id)
      && current.appointments.some((appointment) => appointment.doctorId === item.id)
    );
    if (deletedDoctorWithAppointments) throw apiError("Doctors with appointment history cannot be deleted; deactivate the account instead.", 409);
    next.users = nextUsers;
  }
  if (Array.isArray(incoming.appointments)) {
    mergeStaffAppointments(next, incoming.appointments);
  }
  if (Array.isArray(incoming.contactInquiries)) {
    const statuses = new Map(incoming.contactInquiries.map((item) => [item.id, item.status]));
    next.contactInquiries = current.contactInquiries.map((item) => ({
      ...item,
      status: statuses.get(item.id) === "resolved" ? "resolved" : item.status
    }));
  }
  return next;
}

function mergeDoctorTreatmentAdditions(currentCategories, incomingCategories) {
  if (!Array.isArray(incomingCategories)) return;
  if (!Array.isArray(currentCategories)) throw apiError("Treatment categories are unavailable.", 409);

  const knownNames = new Set();
  for (const category of currentCategories) {
    for (const offer of Array.isArray(category.offers) ? category.offers : []) {
      const name = typeof offer === "string" ? offer.split("|", 1)[0].trim() : String(offer && offer.name || "").trim();
      if (name) knownNames.add(name.toLowerCase());
    }
  }

  for (let index = 0; index < Math.min(currentCategories.length, incomingCategories.length); index += 1) {
    const category = currentCategories[index];
    const incomingCategory = incomingCategories[index];
    if (!incomingCategory || !Array.isArray(incomingCategory.offers)) continue;
    if (!Array.isArray(category.offers)) category.offers = [];

    for (const offer of incomingCategory.offers) {
      const name = typeof offer === "string" ? offer.split("|", 1)[0].trim() : String(offer && offer.name || "").trim();
      const description = typeof offer === "string"
        ? offer.split("|").slice(1).join("|").trim()
        : String(offer && offer.description || "").trim();
      if (!name) {
        throw apiError("Enter a valid treatment name and description.", 400);
      }
      const key = name.toLowerCase();
      if (knownNames.has(key)) continue;
      if (name.length > 100 || description.length > 260) {
        throw apiError("Enter a valid treatment name and description.", 400);
      }
      category.offers.push({ name, description });
      knownNames.add(key);
    }
  }
}

function mergeUserState(current, incoming, user, allowStale = false) {
  const next = structuredClone(current);
  const candidate = Array.isArray(incoming.users) && incoming.users.find((item) => item.id === user.id);
  if (candidate) {
    const existing = next.users.find((item) => item.id === user.id);
    if (Object.prototype.hasOwnProperty.call(candidate, "birthDate")
      && candidate.birthDate !== "" && !validDateOnly(candidate.birthDate)) {
      throw apiError("Enter a valid date of birth.", 400);
    }
    for (const field of ["firstName", "lastName", "email", "phone", "birthDate"]) {
      if (Object.prototype.hasOwnProperty.call(candidate, field)) existing[field] = candidate[field];
    }
    if (!validEmail(existing.email) || next.users.some((item) => item.id !== user.id && item.email.toLowerCase() === existing.email.toLowerCase())) {
      throw apiError("That email address is invalid or already in use.", 409);
    }
  }
  if (Array.isArray(incoming.photos)) {
    const own = incoming.photos.filter((photo) => photo.slot === `profile-${user.id}`);
    next.photos = [...next.photos.filter((photo) => photo.slot !== `profile-${user.id}`), ...own];
  }
  if (user.role === "patient") {
    if (Array.isArray(incoming.appointments)) {
      const byId = new Map(next.appointments.map((item) => [item.id, item]));
      for (const item of incoming.appointments) {
        if (item.patientId !== user.id) throw apiError("Patients may only manage their own appointments.", 403);
        const old = byId.get(item.id);
        if (!old) {
          if (item.status !== "pending") throw apiError("New appointments must be pending.", 400);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date) || item.date < new Date().toISOString().slice(0, 10)
            || !/^\d{2}:\d{2}$/.test(item.time)) throw apiError("Choose a valid future appointment date and time.", 400);
          const doctor = item.doctorId && next.users.find((entry) => entry.id === item.doctorId && entry.role === "doctor" && entry.active !== false);
          if (item.doctorId && !doctor) throw apiError("Choose an available doctor.", 400);
          let service = next.services.find((entry) => entry.id === item.serviceId);
          if (!service) {
            const websiteServices = websiteBookingServices(current.homepageTreatments);
            service = websiteServices.find((entry) => entry.id === item.serviceId);
            if (service) next.services.push(service);
          }
          if (!service) throw apiError("Choose a treatment listed on the website.", 400);
          item.notes = String(item.notes || "").slice(0, 5000);
          byId.set(item.id, item);
          notifyDoctorOfAppointment(next, item);
        } else {
          if (item.serviceId !== old.serviceId || item.doctorId !== old.doctorId || item.patientId !== old.patientId) {
            throw apiError("Patients cannot change the treatment, doctor, or patient on an existing appointment.", 403);
          }
          const cancelling = ["pending", "confirmed"].includes(old.status) && item.status === "cancelled";
          const rescheduling = old.status === "cancelled" && item.status === "pending"
            && (!allowStale || item.date !== old.date || item.time !== old.time);
          if (!cancelling && !rescheduling) {
            if (!allowStale && (item.status !== old.status || item.date !== old.date || item.time !== old.time)) {
              throw apiError("Patients may only cancel or reschedule their own appointments.", 403);
            }
            continue;
          }
          if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date) || item.date < new Date().toISOString().slice(0, 10)
            || !/^\d{2}:\d{2}$/.test(item.time)) throw apiError("Choose a valid future appointment date and time.", 400);
          Object.assign(old, { status: item.status, date: item.date, time: item.time });
        }
      }
      next.appointments = Array.from(byId.values());
    }
  } else if (user.role === "doctor") {
    mergeDoctorTreatmentAdditions(next.homepageTreatments, incoming.homepageTreatments);
    if (incoming.availability && Object.prototype.hasOwnProperty.call(incoming.availability, user.id)) {
      const availability = incoming.availability[user.id];
      if (!availability || typeof availability !== "object" || Array.isArray(availability)) {
        throw apiError("Doctor availability must be a valid object.", 400);
      }
      if (Object.prototype.hasOwnProperty.call(availability, "leaveDates")) {
        if (!Array.isArray(availability.leaveDates) || availability.leaveDates.some((date) => !validDateOnly(date))) {
          throw apiError("Choose valid leave dates.", 400);
        }
        next.availability[user.id] = {
          ...availability,
          leaveDates: [...new Set(availability.leaveDates)].sort(),
          schedule: typeof availability.schedule === "string" ? availability.schedule.trim().slice(0, 220) : ""
        };
      } else {
        next.availability[user.id] = availability;
      }
    }
    const assigned = new Map(next.appointments
      .filter((item) => item.doctorId === user.id)
      .map((item) => [item.id, item]));
    for (const candidate of Array.isArray(incoming.appointments) ? incoming.appointments : []) {
      const old = assigned.get(candidate.id);
      if (!old || candidate.doctorId !== user.id || candidate.patientId !== old.patientId) {
        throw apiError("Doctors may only manage appointments assigned to them.", 403);
      }
      if (candidate.status === old.status) continue;
      const validTransition = old.status === "pending" && ["confirmed", "cancelled"].includes(candidate.status)
        || old.status === "confirmed" && ["completed", "cancelled"].includes(candidate.status);
      if (!validTransition) {
        if (allowStale) continue;
        throw apiError("This appointment status has changed. Reload the schedule and try again.", 409);
      }
      old.status = candidate.status;
      if (["confirmed", "completed", "cancelled"].includes(candidate.status)) {
        notifyPatientOfAppointmentStatus(next, old);
      }
    }
  } else if (user.role === "secretary") {
    if (Array.isArray(incoming.appointments)) {
      mergeStaffAppointments(next, incoming.appointments);
    }
  }
  return next;
}

function websiteBookingServices(categories) {
  const seen = new Set();
  return (Array.isArray(categories) ? categories : []).flatMap((category, categoryIndex) => {
    const offers = (Array.isArray(category.offers) ? category.offers : [])
      .map((offer) => typeof offer === "object" && offer !== null
        ? { name: String(offer.name || "").trim(), description: String(offer.description || "").trim() }
        : { name: String(offer).split("|")[0].trim(), description: String(offer).split("|").slice(1).join("|").trim() })
      .filter((offer) => offer.name);
    return offers.flatMap((offer, offerIndex) => {
      const key = offer.name.toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      const slug = key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/g, "")
        || `${categoryIndex + 1}-${offerIndex + 1}`;
      return [{
        id: `svc-website-${categoryIndex + 1}-${offerIndex + 1}-${slug}`,
        name: offer.name,
        category: category.title,
        duration: 60,
        description: offer.description || category.description || ""
      }];
    });
  });
}

async function saveData(input, user) {
  requireUser(user);
  if (!input || !input.data || !Number.isInteger(Number(input.version))) throw apiError("Invalid clinic data update.", 400);
  const canMergeConcurrentChanges = ["patient", "doctor"].includes(user.role);
  for (let attempt = 0; attempt < (canMergeConcurrentChanges ? 3 : 1); attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    const isStale = Number(input.version) !== snapshot.version;
    if (isStale && !canMergeConcurrentChanges) {
      throw apiError("Clinic data changed online. Reload before syncing your offline changes.", 409);
    }
    const next = user.role === "admin"
      ? mergeAdminState(snapshot.data, input.data)
      : mergeUserState(snapshot.data, input.data, user, isStale);
    if (!next.users.some((item) => item.role === "admin" && item.active !== false)) {
      throw apiError("At least one active administrator must remain.", 400);
    }
    try {
      const revision = await saveSnapshot(next, snapshot.version);
      return {
        data: visibleData(next, user),
        version: revision,
        user: publicUser(next.users.find((item) => item.id === user.id))
      };
    } catch (error) {
      if (!canMergeConcurrentChanges || error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Clinic data changed online. Please try again.", 409);
}

async function createAppointment(input, user) {
  requireRole(user, ["admin", "secretary", "patient"]);
  const id = String(input.id || "");
  const serviceId = String(input.serviceId || "");
  const doctorId = String(input.doctorId || "");
  const patientId = ["admin", "secretary"].includes(user.role) ? String(input.patientId || "") : user.id;
  const date = String(input.date || "");
  const time = String(input.time || "");
  const notes = String(input.notes || "").trim().slice(0, 5000);
  const paymentMethod = String(input.paymentMethod || "").toLowerCase();
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!/^appt-[A-Za-z0-9_-]{1,100}$/.test(id)) throw apiError("Invalid appointment request.", 400);
  if (!patientId) throw apiError("Select a registered patient before booking.", 400);
  if (!APPOINTMENT_PAYMENT_METHODS.has(paymentMethod)) throw apiError("Choose GCash or cash as your payment method.", 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime())
    || parsedDate.toISOString().slice(0, 10) !== date || date < new Date().toISOString().slice(0, 10)
    || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw apiError("Choose a valid future appointment date and time.", 400);
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    const patient = snapshot.data.users.find((item) => item.id === patientId && item.role === "patient" && item.active !== false);
    if (!patient) throw apiError("Select a registered patient before booking.", 400);
    if (doctorId && !snapshot.data.users.some((item) => item.id === doctorId && item.role === "doctor" && item.active !== false)) {
      throw apiError("Choose an available doctor.", 400);
    }

    const websiteService = websiteBookingServices(snapshot.data.homepageTreatments).find((item) => item.id === serviceId);
    const services = Array.isArray(snapshot.data.services) ? snapshot.data.services : [];
    const appointments = Array.isArray(snapshot.data.appointments) ? snapshot.data.appointments : [];
    const service = services.find((item) => item.id === serviceId) || websiteService;
    if (!service) throw apiError("Choose a treatment listed on the website.", 400);

    const existing = appointments.find((item) => item.id === id);
    if (existing) {
      if (existing.patientId !== patientId || existing.serviceId !== serviceId
        || existing.doctorId !== doctorId || existing.date !== date || existing.time !== time
        || existing.notes !== notes || existing.paymentMethod !== paymentMethod) {
        throw apiError("This appointment request has already been used.", 409);
      }
      return {
        data: visibleData(snapshot.data, user),
        version: snapshot.version,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    }

    if (!Array.isArray(snapshot.data.services)) snapshot.data.services = [];
    if (websiteService && !services.some((item) => item.id === serviceId)) {
      snapshot.data.services.push(websiteService);
    }
    if (!Array.isArray(snapshot.data.appointments)) snapshot.data.appointments = [];
    snapshot.data.appointments.push({
      id,
      patientId,
      doctorId,
      serviceId,
      date,
      time,
      notes,
      paymentMethod,
      consultationFee: CONSULTATION_FEE_PHP,
      status: "pending",
      createdAt: new Date().toISOString()
    });
    notifyDoctorOfAppointment(snapshot.data, snapshot.data.appointments[snapshot.data.appointments.length - 1]);

    try {
      const revision = await saveSnapshot(snapshot.data, snapshot.version);
      return {
        data: visibleData(snapshot.data, user),
        version: revision,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Clinic data changed online. Please try requesting your consultation again.", 409);
}

async function updateAppointmentStatus(id, status, user) {
  requireUser(user);
  if (!APPOINTMENT_STATUSES.has(status)) throw apiError("Choose a valid appointment status.", 400);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    const appointment = snapshot.data.appointments.find((item) => item.id === id);
    if (!appointment) throw apiError("Appointment not found.", 404);

    if (user.role === "patient") {
      if (appointment.patientId !== user.id || status !== "cancelled") {
        throw apiError("Patients may only cancel their own appointments.", 403);
      }
    } else if (user.role === "doctor") {
      if (appointment.doctorId !== user.id || !["confirmed", "completed", "cancelled"].includes(status)) {
        throw apiError("Doctors may only manage appointments assigned to them.", 403);
      }
    } else if (["admin", "secretary"].includes(user.role)) {
      if (!["confirmed", "completed", "cancelled"].includes(status)) {
        throw apiError("You do not have permission to make that appointment change.", 403);
      }
    } else {
      throw apiError("You do not have permission to make that appointment change.", 403);
    }

    if (appointment.status === status) {
      return {
        data: visibleData(snapshot.data, user),
        version: snapshot.version,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    }

    const validTransition = status === "confirmed" && appointment.status === "pending"
      || status === "completed" && appointment.status === "confirmed"
      || status === "cancelled" && ["pending", "confirmed"].includes(appointment.status);
    if (!validTransition) {
      throw apiError("This appointment status has changed. Reload the schedule and try again.", 409);
    }

    appointment.status = status;
    if (user.role !== "patient" && ["confirmed", "completed", "cancelled"].includes(status)) {
      notifyPatientOfAppointmentStatus(snapshot.data, appointment);
    }
    try {
      const revision = await saveSnapshot(snapshot.data, snapshot.version);
      return {
        data: visibleData(snapshot.data, user),
        version: revision,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Clinic data changed online. Please try the appointment update again.", 409);
}

async function assignAppointmentDoctor(id, doctorId, user) {
  requireRole(user, ["admin", "secretary"]);
  if (!doctorId) throw apiError("Choose a doctor to assign.", 400);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
    const appointment = snapshot.data.appointments.find((item) => item.id === id);
    if (!appointment) throw apiError("Appointment not found.", 404);
    if (appointment.status === "cancelled") throw apiError("Reschedule this appointment before assigning a doctor.", 409);
    const doctor = snapshot.data.users.find((item) => item.id === doctorId && item.role === "doctor" && item.active !== false);
    if (!doctor) throw apiError("Choose an active doctor.", 400);
    if (appointment.doctorId) {
      if (appointment.doctorId !== doctorId) {
        throw apiError("This appointment already has an assigned doctor.", 409);
      }
      return {
        data: visibleData(snapshot.data, user),
        version: snapshot.version,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    }

    appointment.doctorId = doctorId;
    notifyDoctorOfAftercareAssignment(snapshot.data, appointment);
    try {
      const version = await saveSnapshot(snapshot.data, snapshot.version);
      return {
        data: visibleData(snapshot.data, user),
        version,
        user: publicUser(snapshot.data.users.find((item) => item.id === user.id))
      };
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
  throw apiError("Clinic data changed online. Please try assigning the doctor again.", 409);
}

async function createUser(input, actor) {
  requireRole(actor, ["admin", "secretary"]);
  const firstName = String(input.firstName || "").trim();
  const lastName = String(input.lastName || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  if (!firstName || !lastName || !validEmail(email) || typeof input.password !== "string" || input.password.length < 8) {
    throw apiError("Enter a name, valid email address, and password of at least 8 characters.", 400);
  }
  let role = input.role;
  if (actor.role === "secretary") role = "patient";
  if (actor.role === "admin" && !["doctor", "secretary", "patient"].includes(role)) throw apiError("Invalid account type.", 400);
  const snapshot = await readSnapshot();
  if (!snapshot.data) throw apiError("Clinic data is not initialized.", 409);
  if (snapshot.data.users.some((item) => item.email.toLowerCase() === email)) throw apiError("An account with that email already exists.", 409);
  const user = {
    id: `user-${randomUUID()}`, firstName, lastName, email, role, active: true,
    phone: String(input.phone || "").trim().slice(0, 40),
    specialty: role === "doctor" ? String(input.specialty || "").trim().slice(0, 100) : "",
    journey: role === "doctor" ? String(input.journey || "").trim().slice(0, 1200) : "",
    awards: role === "doctor" ? String(input.awards || "").trim().slice(0, 1200) : "",
    passwordHash: await hashPassword(input.password)
  };
  snapshot.data.users.push(user);
  const version = await saveSnapshot(snapshot.data, snapshot.version);
  return { user: publicUser(user), version };
}

async function changePassword(input, user) {
  requireUser(user);
  if (typeof input.newPassword !== "string" || input.newPassword.length < 8 || input.newPassword.length > 200) {
    throw apiError("Your new password must be between 8 and 200 characters.", 400);
  }
  if (input.newPassword !== input.confirmPassword) throw apiError("The new passwords do not match.", 400);
  if (!await verifyPassword(input.currentPassword, user.passwordHash)) throw apiError("Your current password is incorrect.", 403);
  const snapshot = await readSnapshot();
  const stored = snapshot.data.users.find((item) => item.id === user.id);
  stored.passwordHash = await hashPassword(input.newPassword);
  const version = await saveSnapshot(snapshot.data, snapshot.version);
  return { token: signSession(stored), version };
}

async function contact(input) {
  const name = String(input.name || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  if (!name || name.length > 200 || !validEmail(email)) throw apiError("Enter your name and a valid email address.", 400);
  const snapshot = await readSnapshot();
  if (!snapshot.data) throw apiError("Clinic contact form is not initialized yet.", 503);
  snapshot.data.contactInquiries = Array.isArray(snapshot.data.contactInquiries) ? snapshot.data.contactInquiries : [];
  const id = typeof input.id === "string" && /^enquiry-[A-Za-z0-9_-]{1,100}$/.test(input.id)
    ? input.id
    : `enquiry-${randomUUID()}`;
  if (snapshot.data.contactInquiries.some((item) => item.id === id)) return;
  snapshot.data.contactInquiries.push({
    id, name, email,
    interest: String(input.interest || "").trim().slice(0, 160),
    message: String(input.message || "").trim().slice(0, 5000),
    status: "new", createdAt: new Date().toISOString()
  });
  await saveSnapshot(snapshot.data, snapshot.version);
}

function encodedStoragePath(id) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw apiError("Invalid photo identifier.", 400);
  return `/storage/v1/object/${MEDIA_BUCKET}/${encodeURIComponent(id)}`;
}

async function ensureMediaBucket() {
  try {
    await supabaseFetch("/storage/v1/bucket", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: MEDIA_BUCKET,
        name: MEDIA_BUCKET,
        public: false,
        file_size_limit: MAX_IMAGE_SIZE,
        allowed_mime_types: [...IMAGE_TYPES]
      })
    });
  } catch (error) {
    if (error.status !== 409) throw error;
    const { result } = await supabaseFetch("/storage/v1/bucket", {
      method: "GET",
      headers: { Accept: "application/json" }
    });
    if (!Array.isArray(result) || !result.some((bucket) => bucket && bucket.id === MEDIA_BUCKET)) {
      throw error;
    }
  }
}

async function media(request, route, user) {
  const id = route.split("/")[1] || "";
  const key = encodedStoragePath(id);
  const snapshot = await readSnapshot();
  const photo = snapshot.data && snapshot.data.photos.find((item) => item.id === id);
  if (request.method === "GET") {
    if (!photo) throw apiError("Photo not found.", 404);
    const isProfile = String(photo.slot).startsWith("profile-");
    if (isProfile && (!user || user.role !== "admin" && photo.slot !== `profile-${user.id}`)) {
      throw apiError("You do not have permission to view this photo.", 403);
    }
    const { response } = await supabaseFetch(key, { method: "GET", raw: true });
    const image = Buffer.from(await response.arrayBuffer());
    return { status: 200, headers: { "Content-Type": response.headers.get("content-type") || "application/octet-stream", "Cache-Control": isProfile ? "private, no-store" : "public, max-age=3600", "X-Content-Type-Options": "nosniff" }, body: image };
  }
  requireUser(user);
  const slot = String(request.headers["x-media-slot"] || "");
  if (request.method === "PUT") {
    const isProfile = slot === `profile-${user.id}`;
    if (!isProfile && user.role !== "admin") throw apiError("Only an administrator can upload website photos.", 403);
    const contentType = String(request.headers["content-type"] || "").split(";")[0].toLowerCase();
    if (!IMAGE_TYPES.has(contentType)) throw apiError("Only JPG, PNG, or WEBP images are supported.", 415);
    if (request.body.length > MAX_IMAGE_SIZE) throw apiError("Choose an image smaller than 3 MB.", 413);
    const upload = () => supabaseFetch(key, {
      method: "POST",
      headers: { "Content-Type": contentType, "x-upsert": "true" },
      body: request.body
    });
    try {
      await upload();
    } catch (error) {
      if (!/bucket not found/i.test(error.message)) throw error;
      await ensureMediaBucket();
      await upload();
    }
    return { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: Buffer.from(JSON.stringify({ ok: true })) };
  }
  if (request.method === "DELETE") {
    const storedSlot = photo ? photo.slot : slot;
    if (!storedSlot) throw apiError("Photo not found.", 404);
    const isProfile = String(storedSlot).startsWith("profile-");
    if (isProfile && storedSlot !== `profile-${user.id}`) requireRole(user, ["admin"]);
    if (!isProfile) requireRole(user, ["admin"]);
    await supabaseFetch(`/storage/v1/object/${MEDIA_BUCKET}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: [id] })
    });
    return { status: 204, headers: {}, body: Buffer.alloc(0) };
  }
  throw apiError("Method not allowed.", 405);
}

async function aftercareMedia(request, route, user) {
  const match = route.match(/^aftercare\/media\/(aftercare-[A-Za-z0-9_-]{1,100})$/);
  if (!match) throw apiError("Invalid aftercare photo identifier.", 400);
  const id = match[1];
  const key = encodedStoragePath(id);
  const snapshot = await readSnapshot();
  if (!snapshot.data) throw apiError("Clinic data is not initialized.", 503);
  const messages = Array.isArray(snapshot.data && snapshot.data.aftercareMessages) ? snapshot.data.aftercareMessages : [];
  if (request.method === "GET") {
    requireUser(user);
    const message = messages.find((item) => item.attachment && item.attachment.id === id);
    if (!message) throw apiError("Recovery photo not found.", 404);
    requireAftercarePair(snapshot.data, user, message.patientId, message.doctorId);
    const { response: imageResponse } = await supabaseFetch(key, { method: "GET", raw: true });
    const image = Buffer.from(await imageResponse.arrayBuffer());
    return {
      status: 200,
      headers: {
        "Content-Type": imageResponse.headers.get("content-type") || "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      },
      body: image
    };
  }

  requireUser(user);
  const patientId = String(request.headers["x-aftercare-patient"] || "");
  const doctorId = String(request.headers["x-aftercare-doctor"] || "");
  requireAftercarePair(snapshot.data, user, patientId, doctorId);
  if (request.method === "PUT") {
    if (user.role !== "patient" || user.id !== patientId) {
      throw apiError("Only the patient can upload a recovery photo.", 403);
    }
    const contentType = String(request.headers["content-type"] || "").split(";")[0].toLowerCase();
    if (!IMAGE_TYPES.has(contentType)) throw apiError("Only JPG, PNG, or WEBP images are supported.", 415);
    if (request.body.length > MAX_IMAGE_SIZE) throw apiError("Choose an image smaller than 3 MB.", 413);
    if (messages.some((item) => item.attachment && item.attachment.id === id)) {
      throw apiError("That recovery photo identifier is already in use.", 409);
    }
    const upload = () => supabaseFetch(key, {
      method: "POST",
      headers: { "Content-Type": contentType, "x-upsert": "true" },
      body: request.body
    });
    try {
      await upload();
    } catch (error) {
      if (!/bucket not found/i.test(error.message)) throw error;
      await ensureMediaBucket();
      await upload();
    }
    return response(200, { ok: true });
  }
  if (request.method === "DELETE") {
    if (user.role !== "admin" && (user.role !== "patient" || user.id !== patientId)) {
      throw apiError("Only the patient or an administrator can remove an unshared recovery photo.", 403);
    }
    if (messages.some((item) => item.attachment && item.attachment.id === id)) {
      throw apiError("A photo shared in a conversation cannot be removed.", 409);
    }
    await supabaseFetch(`/storage/v1/object/${MEDIA_BUCKET}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: [id] })
    });
    return { status: 204, headers: {}, body: Buffer.alloc(0) };
  }
  throw apiError("Method not allowed.", 405);
}

function response(status, value, headers) {
  return {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...(headers || {}) },
    body: Buffer.from(value == null ? "" : JSON.stringify(value))
  };
}

function parseBody(buffer) {
  try {
    return buffer.length ? JSON.parse(buffer.toString("utf8")) : {};
  } catch {
    throw apiError("Request body must be valid JSON.", 400);
  }
}

async function handleSupabaseApi(request) {
  try {
    configuration();
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && !sameOrigin(request)) {
      throw apiError("Request origin is not allowed.", 403);
    }
    const route = request.route.replace(/^\/+|\/+$/g, "");
    let snapshot = await readSnapshot();
    let user = await currentUser(request, snapshot);

    if (route === "state" && request.method === "GET") {
      return response(200, {
        authMode: "server",
        data: visibleData(snapshot.data, user),
        version: snapshot.version,
        user: publicUser(user),
        canCreateInitialAdmin: canCreateInitialAdmin(snapshot.data)
      });
    }
    if (route === "notifications" && request.method === "GET") {
      requireUser(user);
      return response(200, { notifications: notificationsForUser(snapshot.data, user) });
    }
    if (route === "aftercare" && request.method === "GET") {
      return response(200, await loadAftercare(user));
    }
    if (route === "aftercare/messages" && request.method === "POST") {
      return response(201, await createAftercareMessage(parseBody(request.body), user));
    }
    if (route === "aftercare/case" && request.method === "PATCH") {
      return response(200, await updateAftercareCase(parseBody(request.body), user));
    }
    if (route === "aftercare/read" && request.method === "PATCH") {
      return response(200, await markAftercareRead(parseBody(request.body), user));
    }
    if (route === "auth/login" && request.method === "POST") {
      const result = await login(parseBody(request.body));
      return response(200, {
        authMode: "server", data: visibleData(result.snapshot.data, result.user),
        version: result.snapshot.version, user: publicUser(result.user),
        canCreateInitialAdmin: canCreateInitialAdmin(result.snapshot.data)
      }, { "Set-Cookie": cookie(result.token, request) });
    }
    if (route === "auth/register" && request.method === "POST") {
      const result = await register(parseBody(request.body));
      return response(201, {
        authMode: "server", data: visibleData(result.snapshot.data, result.user),
        version: result.snapshot.version, user: publicUser(result.user),
        canCreateInitialAdmin: canCreateInitialAdmin(result.snapshot.data)
      }, { "Set-Cookie": cookie(result.token, request) });
    }
    if (route === "auth/logout" && request.method === "POST") {
      return response(200, { ok: true }, { "Set-Cookie": expiredCookie(request) });
    }
    if (route === "auth/password" && request.method === "POST") {
      const result = await changePassword(parseBody(request.body), user);
      return response(200, { ok: true, version: result.version }, { "Set-Cookie": cookie(result.token, request) });
    }
    if (route === "state" && request.method === "PUT") {
      const result = await saveData(parseBody(request.body), user);
      return response(200, { ...result, authMode: "server" });
    }
    if (route === "appointments" && request.method === "POST") {
      const result = await createAppointment(parseBody(request.body), user);
      return response(201, { ...result, authMode: "server" });
    }
    const appointmentStatusRoute = route.match(/^appointments\/([A-Za-z0-9_-]+)\/status$/);
    if (appointmentStatusRoute && request.method === "PATCH") {
      const input = parseBody(request.body);
      const result = await updateAppointmentStatus(appointmentStatusRoute[1], String(input.status || ""), user);
      return response(200, { ...result, authMode: "server" });
    }
    const appointmentDoctorRoute = route.match(/^appointments\/([A-Za-z0-9_-]+)\/doctor$/);
    if (appointmentDoctorRoute && request.method === "PATCH") {
      const input = parseBody(request.body);
      const result = await assignAppointmentDoctor(appointmentDoctorRoute[1], String(input.doctorId || ""), user);
      return response(200, { ...result, authMode: "server" });
    }
    if (route === "users" && request.method === "POST") {
      const result = await createUser(parseBody(request.body), user);
      return response(201, result);
    }
    if (route === "contact" && request.method === "POST") {
      await contact(parseBody(request.body));
      return response(201, { ok: true });
    }
    if (route.startsWith("aftercare/media/")) return await aftercareMedia(request, route, user);
    if (route.startsWith("media/")) return await media(request, route, user);
    throw apiError("API route not found.", 404);
  } catch (error) {
    console.error("Supabase API request failed:", error);
    const status = error.status || (error.code === "23505" ? 409 : error instanceof TypeError ? 503 : 500);
    const message = status === 500
      ? "The online database request failed. Check the Supabase setup and Vercel environment variables."
      : error.message;
    return response(status, { error: message });
  }
}

module.exports = { handleSupabaseApi };
