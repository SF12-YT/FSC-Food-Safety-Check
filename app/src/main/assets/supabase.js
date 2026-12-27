/* FOSCH Supabase connection: the publishable key is public by design.
 * Privileged access is enforced by Postgres RLS and admin RPCs, never by this key.
 */
(function () {
  "use strict";

  const SUPABASE_URL = "https://mqgvagftvuybietazbdc.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_eQN_daectBMn-nbjDEcWsg_mZDoO-95";
  const SESSION_KEY = "fosch-supabase-session";
  const BUCKET = "fosch-submission-photos";
  const PUBLIC_MEDIA_BUCKET = "fosch-public-product-media";
  let session = null;
  let requestCounter = 0;
  const pending = Object.create(null);
  const R2_PUBLIC_ORIGIN_KEY = "fosch-r2-public-origin";

  function rememberR2PublicOrigin(value) {
    try {
      const parsed = new URL(String(value || ""));
      if (parsed.protocol !== "https:" || parsed.username || parsed.password ||
          parsed.search || parsed.hash ||
          !(parsed.pathname === "/" || parsed.pathname.startsWith("/products/") || parsed.pathname.startsWith("/brands/"))) return;
      window.FOSCHR2PublicUrl = parsed.origin;
      localStorage.setItem(R2_PUBLIC_ORIGIN_KEY, parsed.origin);
    } catch (ignored) {}
  }

  try { rememberR2PublicOrigin(localStorage.getItem(R2_PUBLIC_ORIGIN_KEY)); } catch (ignored) {}

  try {
    const cached = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (cached && cached.access_token && cached.refresh_token) session = cached;
  } catch (ignored) {}

  function saveSession(value) {
    session = value || null;
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      else localStorage.removeItem(SESSION_KEY);
    } catch (ignored) {}
  }

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }

  function createStatusToken() {
    const bytes = new Uint8Array(32);
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(bytes);
    } else {
      const fallback = (uuid() + uuid()).replace(/-/g, "");
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(fallback.slice(i * 2, i * 2 + 2), 16) || 0;
    }
    return Array.from(bytes, function (value) { return value.toString(16).padStart(2, "0"); }).join("");
  }

  function decodeJwt(token) {
    try {
      const part = String(token || "").split(".")[1];
      if (!part) return {};
      const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(base64 + "===".slice((base64.length + 3) % 4)));
    } catch (ignored) { return {}; }
  }

  function isAdmin() {
    if (!session || !session.access_token) return false;
    const claims = decodeJwt(session.access_token);
    const appMeta = (session.user && session.user.app_metadata) || claims.app_metadata || {};
    return appMeta.role === "admin";
  }

  function nativeRequest(method, path, headers, body, base64Body) {
    return new Promise(function (resolve, reject) {
      if (!window.FOSCHBridge || typeof window.FOSCHBridge.supabaseRequest !== "function") {
        reject(new Error("Supabase networking is available in the installed FOSCH Android app."));
        return;
      }
      const id = "sb-" + (++requestCounter) + "-" + Date.now().toString(36);
      pending[id] = { resolve: resolve, reject: reject };
      try {
        window.FOSCHBridge.supabaseRequest(id, method, path, JSON.stringify(headers || {}), body == null ? "" : String(body), !!base64Body);
      } catch (error) {
        delete pending[id];
        reject(error);
      }
    });
  }

  window.onFOSCHSupabaseResponse = function (requestId, statusCode, responseBody) {
    const entry = pending[String(requestId || "")];
    if (!entry) return;
    delete pending[String(requestId || "")];
    entry.resolve({ status: Number(statusCode || 0), body: String(responseBody || "") });
  };

  function parseResponse(response) {
    if (!response.body) return null;
    try { return JSON.parse(response.body); }
    catch (ignored) { return { message: response.body }; }
  }

  async function rawRequest(method, path, body, options) {
    const opts = options || {};
    const headers = {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Accept: "application/json"
    };
    if (opts.accessToken) headers.Authorization = "Bearer " + opts.accessToken;
    else if (opts.usePublicKeyBearer !== false) headers.Authorization = "Bearer " + SUPABASE_PUBLISHABLE_KEY;
    if (opts.contentType) headers["Content-Type"] = opts.contentType;
    else if (body !== undefined && body !== null && !opts.base64Body) headers["Content-Type"] = "application/json";
    // Supabase reads are live state, not static assets. Explicitly bypass any
    // intermediary/native HTTP cache so the admin revision poll sees contributor edits.
    if (String(method || "").toUpperCase() === "GET") {
      headers["Cache-Control"] = "no-cache, no-store, max-age=0";
      headers.Pragma = "no-cache";
    }
    if (opts.prefer) headers.Prefer = opts.prefer;
    if (opts.upsert !== undefined) headers["x-upsert"] = opts.upsert ? "true" : "false";

    let response;
    try {
      response = await nativeRequest(method, path, headers,
        body === undefined || body === null ? "" : body,
        !!opts.base64Body);
    } catch (requestError) {
      const requestMessage = String(requestError && requestError.message || requestError || "");
      if (/unable to resolve host|unknownhost|name or service not known|failed to connect|network is unreachable|no route to host|connection timed out|network request failed/i.test(requestMessage)) {
        const friendly = new Error("Internet not connected, please try again");
        friendly.status = 0;
        friendly.cause = requestError;
        throw friendly;
      }
      throw requestError;
    }
    const parsed = parseResponse(response);
    if (response.status < 200 || response.status >= 300) {
      const message = parsed && (parsed.msg || parsed.message || parsed.error_description || parsed.error) ||
        ("Supabase returned HTTP " + response.status);
      if (Number(response.status) === 0 || /unable to resolve host|unknownhost|name or service not known|failed to connect|network is unreachable|no route to host|connection timed out|network request failed/i.test(String(message))) {
        const friendly = new Error("Internet not connected, please try again");
        friendly.status = 0;
        friendly.details = parsed;
        throw friendly;
      }
      const error = new Error(String(message));
      error.status = response.status;
      error.details = parsed;
      throw error;
    }
    return parsed;
  }

  async function refreshSession() {
    if (!session || !session.refresh_token) return null;
    const refreshed = await rawRequest("POST", "/auth/v1/token?grant_type=refresh_token",
      JSON.stringify({ refresh_token: session.refresh_token }), { usePublicKeyBearer: true });
    if (refreshed && refreshed.access_token) {
      if (!refreshed.expires_at && refreshed.expires_in) refreshed.expires_at = Math.floor(Date.now() / 1000) + refreshed.expires_in;
      saveSession(refreshed);
      return refreshed;
    }
    saveSession(null);
    return null;
  }

  async function api(method, path, body, options) {
    const opts = options || {};
    if (!opts.publicOnly && session && session.access_token) {
      const expiry = Number(session.expires_at || 0);
      if (expiry && expiry < Math.floor(Date.now() / 1000) + 45) {
        try { await refreshSession(); } catch (ignored) { saveSession(null); }
      }
    }
    const token = !opts.publicOnly && session && session.access_token ? session.access_token : null;
    try {
      return await rawRequest(method, path, body, Object.assign({}, opts, {
        accessToken: token,
        usePublicKeyBearer: !token
      }));
    } catch (error) {
      if (!opts.publicOnly && error.status === 401 && session && session.refresh_token && !opts.didRetry) {
        await refreshSession();
        return api(method, path, body, Object.assign({}, opts, { didRetry: true }));
      }
      throw error;
    }
  }

  function persistLocalRecord(record, storageKey) {
    try {
      const list = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (!Array.isArray(list)) return;
      const index = list.findIndex(function (entry) { return String(entry.id || "") === String(record.id || ""); });
      if (index >= 0) list[index] = record;
      localStorage.setItem(storageKey, JSON.stringify(list));
    } catch (ignored) {}
  }

  function dataUrlParts(value) {
    const match = String(value || "").match(/^data:image\/(jpeg|jpg|png|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) throw new Error("Choose a JPEG, PNG, WebP or SVG image.");
    const type = match[1].toLowerCase();
    const ext = type === "jpg" ? "jpeg" : (type === "svg+xml" ? "svg" : type);
    const mime = type === "svg+xml" ? "image/svg+xml" : (ext === "jpeg" ? "image/jpeg" : "image/" + ext);
    return { mime: mime, extension: ext, base64: match[2] };
  }

  function photoContentKey(base64) {
    // A deterministic non-security fingerprint keeps the same photo path stable
    // across retries, while changed photo bytes receive a fresh immutable path.
    let first = 2166136261;
    let second = 0x9e3779b9;
    const value = String(base64 || "");
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      first = Math.imul(first ^ code, 16777619);
      second = Math.imul(second ^ code, 0x85ebca6b);
    }
    return (first >>> 0).toString(16).padStart(8, "0") +
      (second >>> 0).toString(16).padStart(8, "0");
  }

  function isAlreadyExistingStorageObject(error) {
    const details = error && error.details && typeof error.details === "object" ? error.details : {};
    const code = String(details.code || details.error || error && error.code || "");
    const message = String(details.message || error && error.message || "");
    const status = Number(error && (error.status || error.statusCode) ||
      details.statusCode || details.httpStatusCode || 0);
    return /^(ResourceAlreadyExists|KeyAlreadyExists|already_exists|Duplicate)$/i.test(code) ||
      (status === 409 && /resource already exists|already exists/i.test(message));
  }

  async function uploadSubmissionPhotos(submissionId, photos) {
    const paths = [];
    const source = Array.isArray(photos) ? photos : [];
    for (let i = 0; i < source.length && i < 5; i++) {
      const image = String(source[i] || "");
      if (!image.startsWith("data:image/")) continue;
      const parsed = dataUrlParts(image);
      const path = "submissions/" + submissionId + "/" + (i + 1) + "-" +
        photoContentKey(parsed.base64) + "." + parsed.extension;
      try {
        await api("POST", "/storage/v1/object/" + BUCKET + "/" + path, parsed.base64, {
          contentType: parsed.mime,
          base64Body: true,
          upsert: false
        });
      } catch (error) {
        // A matching content-addressed object means an earlier retry already stored
        // these exact bytes. Do not mistake other 409/conflict errors for success.
        if (!isAlreadyExistingStorageObject(error)) throw error;
      }
      paths.push(path);
    }
    return paths;
  }

  async function findExistingSubmission(record, submissionType) {
    const lookup = {
      client_record_id: String(record.id || ""),
      submission_type: String(submissionType || ""),
      submission_id: String(record.cloudSubmissionId || "")
    };
    if (/^[0-9a-fA-F]{64}$/.test(String(record.cloudStatusToken || ""))) {
      lookup.status_token = String(record.cloudStatusToken);
    }
    const rows = await api("POST", "/rest/v1/rpc/get_fosch_submission_statuses",
      JSON.stringify({ p_lookups: [lookup] }));
    if (!Array.isArray(rows)) return null;
    return rows.find(function (row) {
      return String(row.client_record_id || "") === String(record.id || "") &&
        String(row.submission_type || "") === String(submissionType || "");
    }) || null;
  }

  function adoptExistingSubmission(record, row, storageKey) {
    if (!record || !row || !["pending", "approved", "rejected"].includes(String(row.status || ""))) {
      return false;
    }
    record.cloudSyncStatus = "synced";
    record.cloudSyncError = "";
    record.cloudReviewStatus = row.status;
    record.status = row.status === "approved" ? "approved-cloud" :
      (row.status === "rejected" ? "rejected-cloud" : "pending-cloud");
    record.cloudReviewRejectionReason = String(row.rejection_reason || "");
    record.cloudReviewAt = String(row.reviewed_at || row.updated_at || "");
    persistLocalRecord(record, storageKey);
    if (row.status === "approved" && typeof window.FOSCHApplyCloudApproval === "function") {
      try { window.FOSCHApplyCloudApproval(record); }
      catch (error) { console.warn("FOSCH could not promote an already-approved product:", error); }
    }
    return true;
  }

  async function queueSubmission(record, kind) {
    if (!record || !record.id) return { ok: false, queued: true, message: "The local record has no ID." };
    if (record.cloudSyncStatus === "synced" && record.cloudSubmissionId) return { ok: true, id: record.cloudSubmissionId };
    const storageKey = kind === "product" ? "fosch-contrib" : "fosch-corrections";
    const submissionType = kind === "product" ? "product" :
      (kind === "product_correction" ? "product_correction" : "correction");
    const hadSubmissionId = !!record.cloudSubmissionId;
    const submissionId = record.cloudSubmissionId || uuid();
    record.cloudSubmissionId = submissionId;
    record.cloudStatusToken = record.cloudStatusToken || createStatusToken();
    record.cloudReviewStatus = record.cloudReviewStatus || "pending";
    record.cloudSyncStatus = "syncing";
    record.cloudSyncError = "";
    persistLocalRecord(record, storageKey);
    try {
      // A previous attempt may have created the database row but lost its response.
      // Check the private receipt first so we don't upload the same evidence again.
      if (hadSubmissionId) {
        try {
          const existing = await findExistingSubmission(record, submissionType);
          if (adoptExistingSubmission(record, existing, storageKey)) {
            return { ok: true, id: submissionId, alreadyExists: true };
          }
        } catch (lookupError) {
          // Older projects may not yet have the receipt RPC installed. Continue with
          // the normal upload path and preserve the original upload error if it fails.
          console.warn("FOSCH existing-submission check was unavailable:", lookupError);
        }
      }

      const photos = Array.isArray(record.photos) ? record.photos : (record.photo ? [record.photo] : []);
      const photoPaths = await uploadSubmissionPhotos(submissionId, photos);
      record.cloudPhotoPaths = photoPaths;
      const payload = JSON.parse(JSON.stringify(record));
      delete payload.photo;
      delete payload.cloudStatusToken;
      delete payload.cloudPhotoPaths;
      payload.photos = photoPaths;
      payload.photoPaths = photoPaths;
      const product = payload.suggestedProduct || payload;
      const body = {
        id: submissionId,
        client_record_id: String(record.id),
        submission_type: submissionType,
        brand: product.brand || record.brand || null,
        product_name: product.name || record.name || record.target || null,
        barcode: product.barcode || record.barcode || null,
        package_size: product.sizeLabel || product.size || record.sizeLabel || null,
        country_code: String(product.country || record.country || "").toUpperCase().slice(0, 2) || null,
        ingredients: product.ingredients || record.ingredients || null,
        target: record.target || null,
        message: record.message || null,
        source: record.source || null,
        payload: payload,
        photo_paths: photoPaths,
        status_token: record.cloudStatusToken,
        status: "pending",
        submitted_by: null,
        submitted_at: record.date || new Date().toISOString()
      };
      // Submit through a narrowly-scoped SECURITY DEFINER RPC instead of
      // relying on direct INSERT privileges for the mobile anon/authenticated role.
      // The RPC accepts only public submission fields and always forces pending status.
      const inserted = await api("POST",
        "/rest/v1/rpc/submit_fosch_product_submission",
        JSON.stringify({ p_submission: body }));
      if (inserted !== true) {
        // The client reference already exists. Treat it as success only when the
        // private receipt proves this exact local draft created that row.
        const existing = await findExistingSubmission(record, submissionType);
        if (!adoptExistingSubmission(record, existing, storageKey)) {
          throw new Error("A submission with this draft reference already exists, but its private receipt did not match. Your local draft has been retained.");
        }
        return { ok: true, id: submissionId, alreadyExists: true };
      }
      record.cloudSyncStatus = "synced";
      record.cloudSyncError = "";
      persistLocalRecord(record, storageKey);
      return { ok: true, id: submissionId };
    } catch (error) {
      record.cloudSyncStatus = "queued";
      record.cloudSyncError = String(error && error.message || error).slice(0, 240);
      persistLocalRecord(record, storageKey);
      return { ok: false, queued: true, message: record.cloudSyncError };
    }
  }

  async function updatePendingSubmission(record, kind) {
    if (!record || !record.id || !record.cloudSubmissionId) return { ok: false, message: "This submission has no confirmed server record." };
    if (String(record.cloudReviewStatus || "").toLowerCase() !== "pending") return { ok: false, message: "Only submissions still pending review can be edited." };
    const statusToken = String(record.cloudStatusToken || "").trim();
    if (statusToken && !/^[0-9a-fA-F]{64}$/.test(statusToken)) return { ok: false, message: "The private edit receipt is invalid. This submission cannot be edited remotely." };
    const storageKey = kind === "product" ? "fosch-contrib" : "fosch-corrections";
    const submissionType = kind === "product" ? "product" : (kind === "product_correction" ? "product_correction" : "correction");
    record.cloudEditSyncStatus = "queued";
    record.cloudEditQueuedAt = record.cloudEditQueuedAt || new Date().toISOString();
    persistLocalRecord(record, storageKey);
    try {
      const photos = Array.isArray(record.photos) ? record.photos : (record.photo ? [record.photo] : []);
      const photoPaths = await uploadSubmissionPhotos(String(record.cloudSubmissionId), photos);
      const payload = JSON.parse(JSON.stringify(record));
      ["photo","cloudStatusToken","cloudPhotoPaths","cloudSyncError","cloudSyncStatus","cloudEditError","cloudEditSyncStatus","cloudEditQueuedAt"].forEach(function (key) { delete payload[key]; });
      payload.photos = photoPaths;
      payload.photoPaths = photoPaths;
      const nestedProduct = payload.suggestedProduct && typeof payload.suggestedProduct === "object"
        ? payload.suggestedProduct
        : (payload.suggested_product && typeof payload.suggested_product === "object"
          ? payload.suggested_product
          : (payload.product && typeof payload.product === "object" ? payload.product : null));
      const product = nestedProduct || payload;
      function readIngredientText(value, depth) {
        if (value === null || value === undefined || depth > 5) return "";
        if (typeof value === "string" || typeof value === "number") return String(value).trim();
        if (Array.isArray(value)) return value.map(function (part) {
          return readIngredientText(part, (depth || 0) + 1);
        }).filter(Boolean).join(", ");
        if (typeof value !== "object") return "";
        const keys = ["ingredients", "ingredientList", "ingredient_list", "ingredientsText",
          "ingredients_text", "ingredientText", "ingredient_text", "fullIngredientList",
          "full_ingredient_list", "rawIngredients", "raw_ingredients", "text", "rawText",
          "raw_text", "raw", "value", "display", "content", "ingredient", "name", "items", "entries", "list"];
        for (let i = 0; i < keys.length; i++) {
          if (!Object.prototype.hasOwnProperty.call(value, keys[i])) continue;
          const text = readIngredientText(value[keys[i]], (depth || 0) + 1);
          if (text) return text;
        }
        return "";
      }
      const ingredients = readIngredientText(
        product.ingredients !== undefined ? product.ingredients : product.ingredientList, 0
      ) || readIngredientText(payload.ingredients, 0) ||
        readIngredientText(record.ingredients, 0);
      // Keep the current edited wording in both the JSON product and the
      // denormalised Supabase column. A stale top-level/original copy must
      // not overwrite the submitter's latest edit.
      payload.ingredients = ingredients;
      if (nestedProduct) nestedProduct.ingredients = ingredients;
      record.ingredients = ingredients;
      const changes = {
        brand: product.brand || record.brand || null,
        product_name: product.name || record.name || record.target || null,
        barcode: product.barcode || record.barcode || null,
        package_size: product.sizeLabel || product.size || record.sizeLabel || null,
        country_code: String(product.country || record.country || "").toUpperCase().slice(0, 2) || null,
        ingredients: ingredients,
        target: record.target || null, message: record.message || null, source: record.source || null,
        payload: payload, photo_paths: photoPaths
      };
      await api("POST", "/rest/v1/rpc/edit_fosch_pending_submission", JSON.stringify({
        p_submission_id: String(record.cloudSubmissionId), p_client_record_id: String(record.id),
        p_submission_type: submissionType, p_status_token: statusToken, p_changes: changes
      }));
      record.cloudPhotoPaths = photoPaths;
      record.cloudSyncStatus = "synced";
      record.cloudSyncError = "";
      record.cloudEditError = "";
      record.cloudEditSyncStatus = "synced";
      record.cloudEditQueuedAt = "";
      persistLocalRecord(record, storageKey);
      return { ok: true, id: record.cloudSubmissionId };
    } catch (error) {
      const message = String(error && error.message || error).slice(0, 300);
      record.cloudEditSyncStatus = "queued";
      record.cloudEditError = message;
      persistLocalRecord(record, storageKey);
      return { ok: false, queued: true, message: message };
    }
  }

  let syncPendingInFlight = false;
  async function syncPending() {
    if (syncPendingInFlight) return [];
    syncPendingInFlight = true;
    try {
      const jobs = [];
      [["fosch-contrib", "product"], ["fosch-corrections", "correction"]].forEach(function (spec) {
        try {
          const rows = JSON.parse(localStorage.getItem(spec[0]) || "[]");
          if (!Array.isArray(rows)) return;
          rows.forEach(function (record) {
            if (!record) return;
            const type = record.kind === "product-correction" ? "product_correction" : spec[1];
            if (record.cloudSubmissionId && (record.cloudEditSyncStatus === "queued" || record.cloudEditError)) {
              if (String(record.cloudReviewStatus || "").toLowerCase() === "pending") jobs.push(updatePendingSubmission(record, type));
            } else if (!record.cloudSubmissionId || record.cloudSyncStatus !== "synced") {
              jobs.push(queueSubmission(record, type));
            }
          });
        } catch (ignored) {}
      });
      return await Promise.all(jobs);
    } finally { syncPendingInFlight = false; }
  }

  async function signIn(email, password) {
    const data = await rawRequest("POST", "/auth/v1/token?grant_type=password",
      JSON.stringify({ email: String(email || "").trim(), password: String(password || "") }),
      { usePublicKeyBearer: true });
    if (!data || !data.access_token || !data.refresh_token) throw new Error("Supabase did not return an authenticated session.");
    if (!data.expires_at && data.expires_in) data.expires_at = Math.floor(Date.now() / 1000) + data.expires_in;
    saveSession(data);
    if (!isAdmin()) {
      try { await rawRequest("POST", "/auth/v1/logout", "", { accessToken: session.access_token }); } catch (ignored) {}
      saveSession(null);
      throw new Error("This account is not assigned the FOSCH administrator role. Ask the project owner to grant it in Supabase.");
    }
    return data.user || null;
  }

  async function signOut() {
    try {
      if (session && session.access_token) await api("POST", "/auth/v1/logout", "");
    } finally {
      saveSession(null);
    }
  }

  async function listSubmissions() {
    const rows = await api("GET", "/rest/v1/product_submissions?select=*&order=submitted_at.desc&limit=500");
    return Array.isArray(rows) ? rows : [];
  }

  async function getSubmissionPhotoUrls(paths) {
    if (!isAdmin()) throw new Error("Administrator sign-in is required to view submitted evidence photos.");
    const unique = [];
    (Array.isArray(paths) ? paths : []).forEach(function (value) {
      const path = String(value || "");
      const valid = /^submissions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[1-5]-[0-9a-f]{16}\.(?:jpeg|png|webp)$/i.test(path);
      if (valid && unique.indexOf(path) < 0 && unique.length < 2500) unique.push(path);
    });
    if (!unique.length) return [];
    const signed = [];
    // Storage accepts multiple paths in one request. Chunk large admin queues so
    // a busy review session cannot exceed a single request's body limits.
    for (let offset = 0; offset < unique.length; offset += 100) {
      const batch = unique.slice(offset, offset + 100);
      const rows = await api("POST", "/storage/v1/object/sign/" + BUCKET, JSON.stringify({
        expiresIn: 3600,
        paths: batch
      }));
      if (!Array.isArray(rows)) continue;
      rows.forEach(function (row) {
        if (!row || row.error || !row.path) return;
        let url = String(row.signedURL || row.signedUrl || "");
        if (url.charAt(0) === "/") url = SUPABASE_URL + "/storage/v1" + url;
        if (url.indexOf(SUPABASE_URL + "/storage/v1/object/sign/" + BUCKET + "/") !== 0) return;
        signed.push({ path: String(row.path), url: url });
      });
    }
    return signed;
  }

  async function syncSubmissionStatuses() {
    const storageKey = "fosch-contrib";
    let records;
    try {
      records = JSON.parse(localStorage.getItem(storageKey) || "[]");
    } catch (ignored) { return 0; }
    if (!Array.isArray(records)) return 0;
    // cloudSubmissionId is also a high-entropy UUID. It permits status retrieval
    // for rows created before receipt-token support, but only when the database
    // has no token hash. Newer rows still require the private 256-bit receipt.
    const eligible = records.filter(function (record) {
      return record && record.id && record.cloudSubmissionId && record.cloudSyncStatus === "synced";
    });
    if (!eligible.length) return 0;
    let changed = 0;
    for (let offset = 0; offset < eligible.length; offset += 60) {
      const batch = eligible.slice(offset, offset + 60);
      const lookups = batch.map(function (record) {
        const lookup = {
          client_record_id: String(record.id),
          submission_type: "product",
          submission_id: String(record.cloudSubmissionId)
        };
        if (/^[0-9a-fA-F]{64}$/.test(String(record.cloudStatusToken || ""))) {
          lookup.status_token = String(record.cloudStatusToken);
        }
        return lookup;
      });
      const rows = await api("POST", "/rest/v1/rpc/get_fosch_submission_statuses",
        JSON.stringify({ p_lookups: lookups }));
      if (!Array.isArray(rows)) continue;
      rows.forEach(function (row) {
        const record = batch.find(function (entry) { return String(entry.id) === String(row.client_record_id); });
        if (!record || !["pending", "approved", "rejected"].includes(String(row.status || ""))) return;
        const reason = String(row.rejection_reason || "");
        const reviewedAt = String(row.reviewed_at || row.updated_at || "");
        const previousReviewStatus = String(record.cloudReviewStatus || "").toLowerCase();
        const wasPending = previousReviewStatus === "pending" || String(record.status || "").toLowerCase() === "pending-cloud";
        const nextLocalStatus = row.status === "approved" ? "approved-cloud" :
          (row.status === "rejected" ? "rejected-cloud" : "pending-cloud");
        const localStatusChanged = String(record.status || "") !== nextLocalStatus;
        const reviewChanged = record.cloudReviewStatus !== row.status ||
          String(record.cloudReviewRejectionReason || "") !== reason ||
          String(record.cloudReviewAt || "") !== reviewedAt;

        // Keep the authoritative review result in the record's main status field as well
        // as the submitter-facing review metadata. The UI and product lookup code read
        // the main status field when deciding whether a contribution is approved.
        record.cloudReviewStatus = row.status;
        record.status = nextLocalStatus;
        record.cloudReviewRejectionReason = reason;
        record.cloudReviewAt = reviewedAt;
        if (row.status === "approved") {
          // Private label-evidence photos are not retained in the contributor's local view.
          record.photos = [];
          record.photo = "";
          record.cloudPhotoPaths = [];
        }

        // Approval must also promote the product into this device's approved market
        // index. This is idempotent, so it is safe to run on every status refresh.
        if (row.status === "approved" && typeof window.FOSCHApplyCloudApproval === "function") {
          try {
            window.FOSCHApplyCloudApproval(record);
          } catch (error) {
            console.warn("FOSCH could not update the local approved product index:", error);
          }
        }

        if (reviewChanged || localStatusChanged) {
          persistLocalRecord(record, storageKey);
          changed++;
        }
        if (wasPending && previousReviewStatus !== row.status && row.status !== "pending" &&
            typeof window.FOSCHNotifySubmissionReview === "function") {
          try { window.FOSCHNotifySubmissionReview(record, row.status); }
          catch (notificationError) { console.warn("FOSCH could not display the submission review notification:", notificationError); }
        }
      });
    }
    return changed;
  }
  async function listAuditLog() {
    const rows = await api("GET", "/rest/v1/admin_audit_log?select=*&order=created_at.desc&limit=500");
    return Array.isArray(rows) ? rows : [];
  }

  // Small revision check used by the admin dashboard's background poll. It avoids
  // downloading every full submission payload unless something has changed.
  async function getAdminRevision() {
    const results = await Promise.all([
      api("GET", "/rest/v1/product_submissions?select=id,updated_at,status,rejection_reason,admin_note&order=submitted_at.desc&limit=500"),
      api("GET", "/rest/v1/admin_audit_log?select=id,created_at&order=created_at.desc&limit=500")
    ]);
    const rows = Array.isArray(results[0]) ? results[0] : [];
    const audit = Array.isArray(results[1]) ? results[1] : [];
    return JSON.stringify([
      rows.map(function (row) { return [row.id, row.updated_at, row.status, row.rejection_reason, row.admin_note]; }),
      audit.map(function (entry) { return [entry.id, entry.created_at]; })
    ]);
  }

  function encodeStoragePath(path){return String(path||"").split("/").filter(Boolean).map(encodeURIComponent).join("/");}
  function publicMediaUrl(path){return SUPABASE_URL+"/storage/v1/object/public/"+PUBLIC_MEDIA_BUCKET+"/"+encodeStoragePath(path);}
  function normalisePublicBrandKey(brand){return String(brand||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g,"-");}
  function brandLogoPath(brand){const key=normalisePublicBrandKey(brand);if(!key)throw new Error("A brand name is required before uploading its logo.");return "brands/"+key+".jpeg";}
  async function uploadPublicMedia(path,dataUrl){
    if(!isAdmin())throw new Error("Administrator sign-in is required to publish product media.");
    const rawPath=String(path||"").replace(/^[/]+|[/]+$/g,"");
    const parts=rawPath.split("/");
    if(!rawPath||parts.some(function(part){return !part||part==="."||part===".."||part.indexOf("\\")>=0||part.indexOf("%")>=0}))throw new Error("Invalid public media path.");
    const cleanPath=parts.join("/");
    const validProduct=/^products[/](?:[A-Z]{2}|INT)[/][A-Za-z0-9_-]{1,80}[/][0-9a-f]{16}[.](?:jpeg|png|webp|svg)$/.test(cleanPath);
    const validBrand=/^brands[/][a-z0-9]+(?:-[a-z0-9]+)*[.]jpeg$/.test(cleanPath);
    if(!validProduct&&!validBrand)throw new Error("Only FOSCH product photos and brand logos can be uploaded.");
    const parsed=dataUrlParts(dataUrl);
    const result=await api("POST","/functions/v1/fosch-media",JSON.stringify({action:"upload",path:cleanPath,contentType:parsed.mime,base64:parsed.base64}));
    if(!result||typeof result.publicUrl!=="string"||result.publicUrl.indexOf("https://")!==0)throw new Error("R2 did not return a valid public image URL.");
    rememberR2PublicOrigin(result.publicUrl);
    return result.publicUrl;
  }
  function productPhotoPathFromPublicUrl(value){
    const raw=String(value||"").split("?")[0];
    const legacyPrefix=SUPABASE_URL+"/storage/v1/object/public/"+PUBLIC_MEDIA_BUCKET+"/";
    let encodedPath="",provider="";
    if(raw.indexOf(legacyPrefix)===0){encodedPath=raw.slice(legacyPrefix.length);provider="supabase";}
    else{
      let parsed;
      try{parsed=new URL(raw)}catch(error){throw new Error("The official image URL is malformed.");}
      if(parsed.protocol!=="https:")throw new Error("Only secure official image URLs can be deleted.");
      encodedPath=parsed.pathname.charAt(0)==="/" ? parsed.pathname.slice(1) : parsed.pathname;
      provider="r2";
    }
    let path;
    try{path=encodedPath.split("/").map(function(part){return decodeURIComponent(part)}).join("/");}
    catch(error){throw new Error("The official image path is malformed.");}
    if(!/^products[/](?:[A-Z]{2}|INT)[/][A-Za-z0-9_-]{1,80}[/][0-9a-f]{16}[.](?:jpeg|png|webp|svg)$/.test(path))throw new Error("Only official product images can be deleted here.");
    return {path:path,provider:provider};
  }
  async function deleteProductPhoto(publicUrl){
    if(!isAdmin())throw new Error("Administrator sign-in is required to delete product media.");
    const target=productPhotoPathFromPublicUrl(publicUrl);
    if(target.provider==="supabase"){
      await api("DELETE","/storage/v1/object/"+PUBLIC_MEDIA_BUCKET,JSON.stringify({prefixes:[target.path]}));
    }else{
      await api("POST","/functions/v1/fosch-media",JSON.stringify({action:"delete",path:target.path}));
    }
    return true;
  }
  async function uploadProductPhoto(dataUrl,country,barcode){
    const parsed=dataUrlParts(dataUrl),market=/^[A-Z]{2}$/i.test(String(country||""))?String(country).toUpperCase():"INT";
    const code=String(barcode||"unbarcoded").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,80)||"unbarcoded";
    return uploadPublicMedia("products/"+market+"/"+code+"/"+photoContentKey(parsed.base64)+"."+parsed.extension,dataUrl);
  }
  async function registerBrandLogo(brand,objectPath){
    if(!isAdmin())throw new Error("Administrator sign-in is required to register a brand logo.");
    const key=normalisePublicBrandKey(brand),path=String(objectPath||brandLogoPath(brand));
    if(!key||path!=="brands/"+key+".jpeg")throw new Error("The brand logo reference is invalid.");
    await api("POST","/rest/v1/rpc/admin_set_fosch_brand_logo",JSON.stringify({p_brand_key:key,p_brand_name:String(brand||"").trim(),p_object_path:path}));
    return publicMediaUrl(path);
  }
  async function getPublishedBrandLogo(brand){
    const key=normalisePublicBrandKey(brand);if(!key)return "";
    const value=await api("POST","/rest/v1/rpc/get_fosch_public_brand_logo",JSON.stringify({p_brand_key:key}),{publicOnly:true});
    if(typeof value!=="string"||!value)return "";
    if(value.indexOf("https://")===0){
      const legacyPrefix=SUPABASE_URL+"/storage/v1/object/public/"+PUBLIC_MEDIA_BUCKET+"/";
      if(value.indexOf(legacyPrefix)!==0){
        rememberR2PublicOrigin(value);
      }
      return value;
    }
    return publicMediaUrl(value);
  }
  async function getPublishedProductMedia(barcode,country,brand){
    const code=String(barcode||"").trim(),market=String(country||"").trim().toUpperCase();if(!code||!/^[A-Z]{2}$/.test(market))return null;
    const response=await api("POST","/rest/v1/rpc/get_fosch_public_product_media",JSON.stringify({p_barcode:code,p_country:market}),{publicOnly:true});
    const value=Array.isArray(response)?(response[0]||{}):(response&&typeof response==="object"?response:{});
    const r2Base=String(value.r2PublicUrl||"").trim();
    if(r2Base.indexOf("https://")===0){
      rememberR2PublicOrigin(r2Base);
    }
    const resolvedBrand=String(value.brand||brand||"").trim();
    if(!String(value.brand||"").trim()&&resolvedBrand)value.brand=resolvedBrand;
    if(resolvedBrand){
      // The public-media RPC already supplies the R2 origin. Brand logo paths
      // are deterministic, so do not make a second serial RPC just to resolve
      // the URL; the browser can fetch/cache it alongside the product photos.
      const path=brandLogoPath(resolvedBrand);
      const base=String(window.FOSCHR2PublicUrl||"").replace(/\/+$/,"");
      value.brandLogoUrl=base?base+"/"+path.split("/").map(encodeURIComponent).join("/"):publicMediaUrl(path);
    }
    return value;
  }

  async function adminUpdateSubmission(id, changes, reason) {
    return api("POST", "/rest/v1/rpc/admin_update_product_submission", JSON.stringify({
      p_submission_id: id,
      p_changes: changes || {},
      p_reason: String(reason || "")
    }));
  }

  async function adminDeleteSubmission(id, reason) {
    return api("POST", "/rest/v1/rpc/admin_delete_product_submission", JSON.stringify({
      p_submission_id: id,
      p_reason: String(reason || "")
    }));
  }

  async function cleanupApprovedSubmissionPhotos(id) {
    if (!isAdmin()) throw new Error("Administrator sign-in is required to clean up submitted photos.");
    const submissionId = String(id || "");
    if (!/^[0-9a-f-]{36}$/i.test(submissionId)) throw new Error("The submission ID is invalid.");
    const result = await api("POST", "/functions/v1/fosch-submission-photo-cleanup",
      JSON.stringify({ submission_id: submissionId }));
    if (!result || result.ok !== true) throw new Error("The server did not confirm deletion of the submitted photos.");
    return result;
  }

  async function logAdminEvent(action, details) {
    return api("POST", "/rest/v1/rpc/admin_log_event", JSON.stringify({
      p_action: String(action || ""),
      p_details: details || {}
    }));
  }

  window.FOSCHCloud = {
    isConfigured: function () { return true; },
    isAdmin: isAdmin,
    signIn: signIn,
    signOut: signOut,
    queueSubmission: queueSubmission,
    updatePendingSubmission: updatePendingSubmission,
    syncPending: syncPending,
    syncSubmissionStatuses: syncSubmissionStatuses,
    listSubmissions: listSubmissions,
    getSubmissionPhotoUrls: getSubmissionPhotoUrls,
    listAuditLog: listAuditLog,
    getAdminRevision: getAdminRevision,
    adminUpdateSubmission: adminUpdateSubmission,
    uploadPublicMedia: uploadPublicMedia,
    uploadProductPhoto: uploadProductPhoto,
    deleteProductPhoto: deleteProductPhoto,
    publicMediaUrl: publicMediaUrl,
    brandLogoPath: brandLogoPath,
    registerBrandLogo: registerBrandLogo,
    getPublishedBrandLogo: getPublishedBrandLogo,
    publicBrandLogoUrl: function (brand) { try { const path=brandLogoPath(brand),base=String(window.FOSCHR2PublicUrl||"").replace(/\/+$/,""); return base?base+"/"+path:publicMediaUrl(path); } catch (ignored) { return ""; } },
    getPublishedProductMedia: getPublishedProductMedia,
    adminDeleteSubmission: adminDeleteSubmission,
    cleanupApprovedSubmissionPhotos: cleanupApprovedSubmissionPhotos,
    logAdminEvent: logAdminEvent
  };

  if (window.foschInternetOnline === true || navigator.onLine !== false) syncPending();
  window.addEventListener("online", function () { syncPending(); });
  window.addEventListener("focus", function () { if (navigator.onLine !== false) syncPending(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && navigator.onLine !== false) syncPending(); });
  window.setInterval(function () { if (!document.hidden && navigator.onLine !== false) syncPending(); }, 30000);
  if (window.foschAppForegroundSyncPending || !document.hidden) {
    window.foschAppForegroundSyncPending = false;
    if (typeof window.onFOSCHAppForeground === "function") window.onFOSCHAppForeground();
  }
})();