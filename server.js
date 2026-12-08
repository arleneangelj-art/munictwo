"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
require("dotenv").config();
require("dotenv").config({ path: path.join(__dirname, ".env.supabase") });

const root = __dirname;
const port = Number(process.env.PORT || 3000);
const useLocalMysql = process.env.LOCAL_DATABASE === "mysql";
const pool = useLocalMysql
  ? require("mysql2/promise").createPool({
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "mune_clinic",
      waitForConnections: true,
      connectionLimit: 5,
      charset: "utf8mb4",
      dateStrings: true
    })
  : null;
if (!useLocalMysql && (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY
  || !process.env.SESSION_SECRET || Buffer.byteLength(process.env.SESSION_SECRET) < 32)) {
  throw new Error("Configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and a 32-byte SESSION_SECRET in .env.supabase, or set LOCAL_DATABASE=mysql to use the isolated legacy database.");
}
const handleSupabaseApi = useLocalMysql ? null : require("./lib/supabase-api").handleSupabaseApi;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp"
};
const mediaTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) reject(Object.assign(new Error("Request body is too large."), { status: 413 }));
      else resolve(Buffer.concat(chunks));
    });
    request.on("error", reject);
  });
}

function mysqlDateTime(value) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 19).replace("T", " ");
  return date.toISOString().slice(0, 19).replace("T", " ");
}

async function getState() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [settings] = await connection.query("SELECT payload, revision FROM clinic_app_state WHERE singleton_id = 1");
    if (!settings.length) {
      await connection.commit();
      return { data: null, version: null };
    }
    const [users] = await connection.query("SELECT id, first_name, last_name, email, role, active, password_hash, profile FROM clinic_users");
    const [services] = await connection.query("SELECT id, name, category, duration, description FROM clinic_services");
    const [appointments] = await connection.query("SELECT id, patient_id, doctor_id, service_id, appointment_date, appointment_time, status, notes, created_at FROM clinic_appointments");
    const [inquiries] = await connection.query("SELECT id, name, email, interest, message, status, created_at FROM clinic_contact_inquiries");
    const data = typeof settings[0].payload === "string" ? JSON.parse(settings[0].payload) : settings[0].payload;
    data.users = users.map((user) => ({
      ...(typeof user.profile === "string" ? JSON.parse(user.profile) : user.profile),
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      role: user.role,
      active: Boolean(user.active),
      passwordHash: user.password_hash
    }));
    data.services = services.map((service) => ({
      ...service,
      duration: Number(service.duration)
    }));
    data.appointments = appointments.map((item) => ({
      id: item.id,
      patientId: item.patient_id,
      doctorId: item.doctor_id || "",
      serviceId: item.service_id,
      date: item.appointment_date,
      time: String(item.appointment_time).slice(0, 5),
      status: item.status,
      notes: item.notes,
      createdAt: String(item.created_at).replace(" ", "T")
    }));
    data.contactInquiries = inquiries.map((item) => ({
      id: item.id,
      name: item.name,
      email: item.email,
      interest: item.interest,
      message: item.message,
      status: item.status,
      createdAt: String(item.created_at).replace(" ", "T")
    }));
    await connection.commit();
    return { data, version: Number(settings[0].revision) };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function replaceState(data, expectedVersion) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw Object.assign(new Error("Expected a clinic data object."), { status: 400 });
  }
  const users = Array.isArray(data.users) ? data.users : [];
  const services = Array.isArray(data.services) ? data.services : [];
  const appointments = Array.isArray(data.appointments) ? data.appointments : [];
  const inquiries = Array.isArray(data.contactInquiries) ? data.contactInquiries : [];
  const settings = { ...data };
  delete settings.users;
  delete settings.services;
  delete settings.appointments;
  delete settings.contactInquiries;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [currentRows] = await connection.query("SELECT revision FROM clinic_app_state WHERE singleton_id = 1 FOR UPDATE");
    const currentVersion = currentRows.length ? Number(currentRows[0].revision) : null;
    if (currentVersion !== expectedVersion) {
      throw Object.assign(new Error("Clinic data changed in another session. Reload the page before saving again."), { status: 409 });
    }
    await connection.query("DELETE FROM clinic_appointments");
    await connection.query("DELETE FROM clinic_contact_inquiries");
    await connection.query("DELETE FROM clinic_services");
    await connection.query("DELETE FROM clinic_users");
    const nextVersion = (currentVersion || 0) + 1;
    await connection.query(
      "INSERT INTO clinic_app_state (singleton_id, payload, revision) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), revision = VALUES(revision)",
      [JSON.stringify(settings), nextVersion]
    );
    for (const user of users) {
      const { id, firstName, lastName, email, role, active, passwordHash, ...profile } = user;
      await connection.query(
        "INSERT INTO clinic_users (id, first_name, last_name, email, role, active, password_hash, profile) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [id, firstName, lastName, email, role, active === false ? 0 : 1, passwordHash || "", JSON.stringify(profile)]
      );
    }
    for (const service of services) {
      await connection.query(
        "INSERT INTO clinic_services (id, name, category, duration, description) VALUES (?, ?, ?, ?, ?)",
        [service.id, service.name, service.category, Number(service.duration) || 0, service.description || ""]
      );
    }
    for (const item of appointments) {
      await connection.query(
        "INSERT INTO clinic_appointments (id, patient_id, doctor_id, service_id, appointment_date, appointment_time, status, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [item.id, item.patientId, item.doctorId || null, item.serviceId, item.date, item.time, item.status, item.notes || "", mysqlDateTime(item.createdAt)]
      );
    }
    for (const item of inquiries) {
      await connection.query(
        "INSERT INTO clinic_contact_inquiries (id, name, email, interest, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [item.id, item.name, item.email, item.interest || "", item.message || "", item.status || "new", mysqlDateTime(item.createdAt)]
      );
    }
    await connection.commit();
    return nextVersion;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function serveStatic(request, response, pathname) {
  const relativePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  if (relativePath.split(/[\\/]+/).some((part) => part.startsWith("."))) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(root + path.sep)) {
    sendJson(response, 403, { error: "Forbidden." });
    return;
  }
  try {
    const content = await fs.promises.readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(content);
  } catch (error) {
    if (error.code === "ENOENT") {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    throw error;
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    if (!useLocalMysql && url.pathname.startsWith("/api/")) {
      const body = ["GET", "HEAD"].includes(request.method)
        ? Buffer.alloc(0)
        : await readBody(request, 5 * 1024 * 1024);
      const result = await handleSupabaseApi({
        method: request.method,
        route: url.pathname.slice("/api/".length),
        headers: request.headers,
        body
      });
      response.writeHead(result.status, result.headers || {});
      response.end(result.body);
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/state") {
      sendJson(response, 200, await getState());
      return;
    }
    if (request.method === "PUT" && url.pathname === "/api/state") {
      const body = await readBody(request, 5 * 1024 * 1024);
      const requestData = JSON.parse(body.toString("utf8"));
      const version = await replaceState(requestData.data, requestData.version);
      sendJson(response, 200, { ok: true, version });
      return;
    }
    const mediaMatch = url.pathname.match(/^\/api\/media\/([A-Za-z0-9_-]+)$/);
    if (mediaMatch && request.method === "PUT") {
      const contentType = String(request.headers["content-type"] || "").split(";")[0].toLowerCase();
      if (!mediaTypes.has(contentType)) {
        sendJson(response, 415, { error: "Only JPG, PNG, or WEBP images are supported." });
        return;
      }
      const image = await readBody(request, 3 * 1024 * 1024);
      const encodedFileName = String(request.headers["x-file-name"] || mediaMatch[1]);
      const fileName = decodeURIComponent(encodedFileName).replace(/[\\/\0]/g, "_").slice(0, 255);
      await pool.execute(
        "REPLACE INTO clinic_media (id, file_name, content_type, image_data) VALUES (?, ?, ?, ?)",
        [mediaMatch[1], fileName, contentType, image]
      );
      sendJson(response, 200, { ok: true });
      return;
    }
    if (mediaMatch && request.method === "GET") {
      const [rows] = await pool.query("SELECT content_type, image_data FROM clinic_media WHERE id = ?", [mediaMatch[1]]);
      if (!rows.length) {
        sendJson(response, 404, { error: "Photo not found." });
        return;
      }
      response.writeHead(200, { "Content-Type": rows[0].content_type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      response.end(rows[0].image_data);
      return;
    }
    if (mediaMatch && request.method === "DELETE") {
      await pool.query("DELETE FROM clinic_media WHERE id = ?", [mediaMatch[1]]);
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    await serveStatic(request, response, url.pathname);
  } catch (error) {
    console.error("Request failed:", error);
    if (!response.headersSent) {
      const isDuplicate = error.code === "ER_DUP_ENTRY";
      const status = error.status || (isDuplicate ? 409 : error instanceof SyntaxError ? 400 : 500);
      const message = isDuplicate
        ? "That email or record is already in use. Check the details and try again."
        : status === 500 ? "The database request failed." : error.message;
      sendJson(response, status, { error: message });
    } else {
      response.destroy();
    }
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`MUNÉ Clinic running at http://127.0.0.1:${port}`);
});

async function shutdown() {
  server.close();
  if (pool) await pool.end();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
