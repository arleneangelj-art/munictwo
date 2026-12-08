"use strict";

require("dotenv").config();
require("dotenv").config({ path: ".env.supabase", override: true });

const localUrl = process.env.LOCAL_API_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function required(name, value) {
  if (!value) throw new Error(`Set ${name} in this terminal before running the migration.`);
}

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Request failed with status ${response.status}: ${body.slice(0, 300)}`);
  }
  return response;
}

async function main() {
  required("SUPABASE_URL", supabaseUrl);
  required("SUPABASE_SERVICE_ROLE_KEY", supabaseKey);
  const base = new URL(supabaseUrl);
  if (base.protocol !== "https:") throw new Error("SUPABASE_URL must use HTTPS.");

  const localResponse = await request(`${localUrl}/api/state`);
  const localState = await localResponse.json();
  if (!localState.data) throw new Error("The local MySQL database has no clinic state to migrate.");
  const data = localState.data;
  const photos = Array.isArray(data.photos) ? data.photos : [];
  const headers = { apikey: supabaseKey };
  if (!supabaseKey.startsWith("sb_secret_")) headers.Authorization = `Bearer ${supabaseKey}`;

  const existing = await request(
    `${base.origin}/rest/v1/clinic_app_state?select=singleton_id&singleton_id=eq.1`,
    { headers: { ...headers, Accept: "application/json" } }
  );
  if ((await existing.json()).length) {
    throw new Error("The Supabase clinic_app_state table already has data. Migration stopped to avoid overwriting it.");
  }

  let uploadedPhotos = 0;
  for (const photo of photos) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(photo.id)) throw new Error("A photo identifier is not valid for cloud storage.");
    const response = await fetch(`${localUrl}/api/media/${encodeURIComponent(photo.id)}`);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`Could not read local photo ${photo.id} (HTTP ${response.status}).`);
    const contentType = response.headers.get("content-type") || photo.mimeType || "application/octet-stream";
    await request(`${base.origin}/storage/v1/object/clinic-media/${encodeURIComponent(photo.id)}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": contentType, "x-upsert": "true" },
      body: Buffer.from(await response.arrayBuffer())
    });
    uploadedPhotos += 1;
  }

  await request(`${base.origin}/rest/v1/clinic_app_state`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: JSON.stringify({
      singleton_id: 1,
      payload: data,
      revision: 1
    })
  });
  console.log(`Migration complete. Copied ${Array.isArray(data.users) ? data.users.length : 0} accounts and ${uploadedPhotos} photos.`);
  console.log("The local MySQL database was only read; no local records were changed.");
}

main().catch((error) => {
  console.error(`Migration stopped: ${error.message}`);
  process.exitCode = 1;
});
