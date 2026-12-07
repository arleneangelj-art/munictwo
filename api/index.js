"use strict";

const { handleSupabaseApi } = require("../lib/supabase-api");

module.exports = async function handler(request, response) {
  try {
    let body;
    if (Buffer.isBuffer(request.body)) body = request.body;
    else if (typeof request.body === "string") body = Buffer.from(request.body);
    else if (request.body && typeof request.body === "object") body = Buffer.from(JSON.stringify(request.body));
    else {
      const bodyChunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) throw Object.assign(new Error("Request body is too large."), { status: 413 });
        bodyChunks.push(chunk);
      }
      body = Buffer.concat(bodyChunks);
    }
    const url = new URL(request.url, `https://${request.headers.host || "localhost"}`);
    const route = request.query && request.query.route || url.searchParams.get("route") || "";
    const result = await handleSupabaseApi({
      method: request.method,
      route: String(route).replace(/^\/+/, ""),
      headers: request.headers,
      body
    });
    response.statusCode = result.status;
    for (const [name, value] of Object.entries(result.headers || {})) response.setHeader(name, value);
    response.end(result.body);
  } catch (error) {
    console.error("Vercel API handler failed:", error);
    if (!response.headersSent) {
      response.writeHead(error.status || 500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error.status ? error.message : "The online clinic API could not complete the request." }));
    } else {
      response.destroy();
    }
  }
};
