(function () {
  "use strict";

  const STORE_KEY = "mune-clinic-data-v1";
  const SESSION_KEY = "mune-clinic-session-v1";
  const OFFLINE_CACHE_KEY = "mune-clinic-online-cache-v1";
  const OFFLINE_QUEUE_KEY = "mune-clinic-offline-queue-v1";
  const OFFLINE_CONTACT_KEY = "mune-clinic-offline-contacts-v1";
  const OFFLINE_MEDIA_DELETE_KEY = "mune-clinic-offline-media-deletes-v1";
  const NOTIFICATION_READ_KEY = "mune-clinic-read-notifications-v1";
  const CLINIC_TIME_ZONE = "Asia/Manila";
  const CONSULTATION_FEE_PHP = 800;
  const LEGACY_OFFLINE_BASELINE_MESSAGE = "This older offline backup has no complete merge baseline, so it cannot be safely synced automatically. Your changes remain saved on this device. Download and keep the backup, then contact your clinic administrator for manual recovery. Do not clear browser data or replace the online data.";
  const HOSTED_APP = !["localhost", "127.0.0.1", ""].includes(location.hostname);
  const MAX_IMAGE_SIZE = 3 * 1024 * 1024;
  const IMAGE_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp"
  };
  const imageUrls = {};
  let databaseVersion = null;
  let serverAuthMode = HOSTED_APP;
  let offlineMode = false;
  let offlineConflict = false;
  let offlineConflictMessage = "";
  let offlineBannerDismissed = false;
  let canCreateInitialAdmin = false;
  const today = new Date();
  const dateInput = (offset) => {
    const date = new Date(today);
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  const isValidDateOnly = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  function isWithinClinicHours(date = new Date()) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: CLINIC_TIME_ZONE,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date).map((part) => [part.type, part.value]));
    const minutes = Number(parts.hour) * 60 + Number(parts.minute);
    return ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(parts.weekday)
      && minutes >= 9 * 60 && minutes < 17 * 60;
  }
  function clinicIsOpen() {
    return Boolean(data.clinicSchedule.open) && isWithinClinicHours();
  }
  const initialData = () => ({
    users: [],
    appointments: [],
    services: [
      { id: "svc-1", name: "Facial Rejuvenation", category: "Surgical", duration: 60, description: "Personalized procedures to restore balance and a naturally refreshed appearance." },
      { id: "svc-2", name: "Rhinoplasty", category: "Surgical", duration: 90, description: "Thoughtful nose reshaping guided by facial harmony and your individual goals." },
      { id: "svc-3", name: "Non-surgical Treatments", category: "Aesthetic", duration: 45, description: "Subtle, non-surgical options, tailored to your features and comfort." },
      { id: "svc-4", name: "Eyelid Surgery", category: "Surgical", duration: 75, description: "Refined upper and lower eyelid procedures with a focus on natural expression." },
      { id: "svc-5", name: "Facial Contouring", category: "Surgical", duration: 90, description: "An individualized approach to enhancing facial definition and proportion." },
      { id: "svc-6", name: "Private Consultation", category: "Consultation", duration: 30, description: "A one-to-one conversation to understand your concerns and explore options." }
    ],
    homepageTreatments: [
      { title: "Facial surgery", description: "Thoughtful surgical care designed around facial balance, individuality, and your personal goals.", serviceName: "Facial Rejuvenation", offers: [
        { name: "Facelift", description: "A surgical procedure designed to lift and tighten the face and neck for a refreshed, natural-looking appearance." },
        { name: "Eyelid Surgery (Blepharoplasty)", description: "Upper or lower eyelid surgery that removes excess skin or fat and restores a brighter, rested look." },
        { name: "Chin Augmentation", description: "A personalized procedure to improve chin balance and enhance facial profile harmony." }
      ] },
      { title: "Nose & facial harmony", description: "A measured, personalized approach to facial proportions and natural-looking refinement.", serviceName: "Rhinoplasty", offers: [
        { name: "Rhinoplasty", description: "A customized procedure to reshape the nose and improve facial balance." },
        { name: "Revision Rhinoplasty", description: "Corrective nasal surgery for refining or improving a previous rhinoplasty result." },
        { name: "Nose Tip Refinement", description: "Focused reshaping of the nasal tip for improved definition and proportion." },
        { name: "Chin and Jawline Contouring", description: "An individualized approach to improving lower facial balance and jawline definition." }
      ] },
      { title: "Aesthetic treatments", description: "Gentle, non-surgical options for subtle enhancement and a refreshed appearance.", serviceName: "Non-surgical Treatments", offers: [
        { name: "Botox / Wrinkle Relaxers", description: "Injectable treatments that soften facial lines and help prevent wrinkles from becoming more noticeable." },
        { name: "Dermal Fillers", description: "Targeted volume restoration to enhance contours and soften facial folds." },
        { name: "Skin Rejuvenation", description: "Personalized treatments designed to improve skin texture, tone, and overall radiance." },
        { name: "Facial Treatments", description: "Carefully selected facial treatments tailored to the skin’s needs and comfort." },
        { name: "Collagen-Stimulating Treatments", description: "A series of treatments that encourage healthier-looking skin and gradual improvement in firmness and texture." }
      ] }
    ],
    announcements: [
      { id: "ann-1", title: "A considered first step", body: "Every treatment journey begins with a private consultation. Our team will take the time to understand your goals and answer your questions.", date: dateInput(0) },
      { id: "ann-2", title: "Your comfort comes first", body: "Please contact the clinic if you need to adjust your appointment. We are here to help make your visit as comfortable as possible.", date: dateInput(-1) }
    ],
    notifications: [],
    availability: {},
    clinicSchedule: {
      open: true,
      hours: "Monday – Friday, 9:00 AM – 5:00 PM"
    },
    clinicInfo: {
      hours: "Monday – Friday, 9:00 AM – 5:00 PM",
      phone: "",
      email: "",
      address: "",
      heroTitle: "Confidence,\nin your own\nreflection.",
      heroIntro: "Considered facial care, grounded in your individuality. Discover a more personal approach to aesthetic medicine.",
      aboutTitle: "Beauty is never\none-size-fits-all.",
      aboutParagraph1: "At MUNÉ®, we believe exceptional care begins with listening. Every face tells its own story, and every treatment plan should honor it.",
      aboutParagraph2: "From your first conversation to every step that follows, we bring together thoughtful expertise, a gentle touch, and a commitment to results that feel unmistakably you.",
      treatmentsTitle: "Expertise, guided by you.",
      treatmentsIntro: "Explore a considered range of facial procedures and aesthetic treatments. Your consultation is always tailored to your needs.",
      doctorsTitle: "Expert care, a human touch.",
      doctorsIntro: "Meet the people dedicated to making your experience thoughtful, comfortable, and entirely your own.",
      quote: "The most beautiful result is the one that still feels entirely like you.",
      contactTitle: "Let’s begin\na conversation.",
      contactIntro: "Whether you are exploring your options or ready to take the next step, our team is here to make the process feel simple and comfortable."
    },
    contactInquiries: [],
    photos: []
  });
  let data = loadData();
  let currentUser = serverAuthMode ? null : getSessionUser();
  let activeSection = "overview";
  let appointmentFilter = "all";
  let aftercareAssignments = null;
  let aftercareCases = [];
  let aftercareMessages = [];
  let activeAftercarePair = null;
  let lastRenderedClinicOpen = null;
  let toastTimer;

  function loadData() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (!saved) return initialData();
      const parsed = JSON.parse(saved);
      const base = initialData();
      return Object.assign(base, parsed, {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        appointments: Array.isArray(parsed.appointments) ? parsed.appointments : [],
        services: Array.isArray(parsed.services) ? parsed.services : base.services,
        homepageTreatments: Array.isArray(parsed.homepageTreatments)
          ? parsed.homepageTreatments.map((treatment, index) => ({
              ...base.homepageTreatments[index],
              ...treatment,
              offers: normalizeTreatmentOffers(Array.isArray(treatment.offers) ? treatment.offers : base.homepageTreatments[index]?.offers || [])
            }))
          : base.homepageTreatments,
        announcements: Array.isArray(parsed.announcements) ? parsed.announcements : base.announcements,
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        availability: parsed.availability || {},
        clinicSchedule: Object.assign({
          open: true,
          hours: "Monday – Friday, 9:00 AM – 5:00 PM"
        }, parsed.clinicSchedule || {}),
        clinicInfo: Object.assign(base.clinicInfo, parsed.clinicInfo || {}),
        contactInquiries: Array.isArray(parsed.contactInquiries) ? parsed.contactInquiries : [],
        photos: Array.isArray(parsed.photos) ? parsed.photos : []
      });
    } catch (error) {
      console.error("Unable to load clinic records.", error);
      return initialData();
    }
  }

  function saveData() {
    if (serverAuthMode && offlineConflict) {
      return Promise.reject(new Error("Your saved offline changes conflict with newer online data. Download the offline backup before making more changes."));
    }
    const queued = readOfflineQueue();
    if (serverAuthMode && queued && queued.userId && queued.userId !== currentUser?.id) {
      return Promise.reject(new Error("Sign in with the account that owns the saved offline changes before making more changes."));
    }
    if (serverAuthMode && offlineMode) {
      saveOfflineQueue();
      cacheOnlineState();
      return Promise.resolve(true);
    }
    const request = {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, version: databaseVersion })
    };
    if (!serverAuthMode) {
      return apiRequest("/api/state", request).then((result) => {
        databaseVersion = result.version;
        return true;
      });
    }
    return apiRequest("/api/state", request).then((result) => {
      applyServerState(result);
      offlineMode = false;
      cacheOnlineState();
      if (readOfflineQueue()) return syncOfflineChanges().then(() => true);
      offlineConflict = false;
      offlineConflictMessage = "";
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      return true;
    }).catch((error) => {
      if (isTemporaryNetworkError(error)) {
        saveOfflineQueue();
        offlineMode = true;
        cacheOnlineState();
        notify("Internet unavailable. Changes are saved on this device and will sync when reconnected.");
        return true;
      }
      if (error.status === 409) {
        saveOfflineQueue();
        return syncOfflineChanges().then(() => true);
      }
      throw error;
    });
  }

  async function initializeDatabase() {
    preserveLegacyOfflineBaseline();
    try {
      const result = await apiRequest("/api/state");
      serverAuthMode = result.authMode === "server";
      databaseVersion = result.version;
      canCreateInitialAdmin = result.canCreateInitialAdmin === true;
      if (serverAuthMode) {
        if (result.data) data = loadDataFrom(result.data);
        currentUser = result.user || null;
        offlineMode = false;
        cacheOnlineState();
      } else if (result.data) {
        localStorage.setItem(STORE_KEY, JSON.stringify(result.data));
        data = loadData();
      } else {
        await migrateLegacyMedia();
        await saveData();
      }
      if (serverAuthMode && result.data) {
        render();
        await loadMediaBlobs();
        await refreshAftercare();
        render();
        await syncOfflineChanges();
        return;
      }
    } catch (error) {
      const cached = readOfflineCache();
      if (!cached) throw error;
      if (!HOSTED_APP && cached.authMode !== "server") throw error;
      serverAuthMode = true;
      offlineMode = true;
      databaseVersion = cached.version;
      const queued = readOfflineQueue();
      const cachedData = queued && queued.userId === cached.user?.id ? queued.data : cached.data;
      data = loadDataFrom(cachedData);
      currentUser = cached.user || null;
      canCreateInitialAdmin = false;
    }
    render();
    await loadMediaBlobs();
    render();
    if (serverAuthMode && !offlineMode) await syncOfflineChanges();
  }

  async function apiRequest(path, options) {
    const response = await fetch(path, { ...options, credentials: "same-origin" });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Object.assign(new Error(result.error || `Database request failed (${response.status}).`), { status: response.status });
    }
    return response.status === 204 ? null : response.json();
  }

  function isTemporaryNetworkError(error) {
    return !error.status || [502, 503, 504].includes(error.status);
  }

  function loadDataFrom(savedData) {
    localStorage.setItem(STORE_KEY, JSON.stringify(savedData));
    return loadData();
  }

  function cacheOnlineState() {
    if (!serverAuthMode || offlineMode) return;
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({
      data,
      version: databaseVersion,
      user: currentUser ? { ...currentUser } : null,
      authMode: "server",
      cachedAt: new Date().toISOString()
    }));
  }

  function readStoredData() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.error("Unable to read the last saved clinic data.", error);
      return null;
    }
  }

  function readOfflineQueue() {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "null");
    } catch (error) {
      console.error("Unable to read pending offline changes.", error);
      return null;
    }
  }

  function saveOfflineQueue() {
    const previous = readOfflineQueue();
    const userId = previous?.userId || currentUser?.id || null;
    const storedData = readStoredData();
    let baseProfile = previous?.baseProfile || (userId
      ? window.MuneOfflineMerge.captureProfileBaseline(storedData, userId)
      : null);
    let queuedData = data;
    let baseData = previous ? previous.baseData : storedData;
    let version = previous ? previous.version : databaseVersion;
    if (previous && !previous.baseData) {
      throw new Error("An older offline backup must be resolved before saving more changes.");
    }
    if (previous && previous.baseData && !offlineMode) {
      const onlineWithQueuedChanges = window.MuneOfflineMerge.mergeOfflineChanges(
        previous.baseData,
        previous.data,
        storedData
      ).data;
      queuedData = window.MuneOfflineMerge.mergeOfflineChanges(
        storedData,
        data,
        onlineWithQueuedChanges
      ).data;
      baseData = storedData;
      baseProfile = userId
        ? window.MuneOfflineMerge.captureProfileBaseline(storedData, userId)
        : null;
      version = databaseVersion;
    }
    const queued = {
      data: queuedData,
      version,
      userId,
      ...(baseProfile ? { baseProfile } : {}),
      ...(baseData ? { baseData } : {}),
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queued));
  }

  function preserveLegacyOfflineBaseline() {
    const queued = readOfflineQueue();
    if (!queued || !queued.userId || queued.baseData) return;
    const cache = readOfflineCache();
    if (!cache || Number(cache.version) !== Number(queued.version)) return;
    const storedData = readStoredData();
    if (!storedData) return;
    let updated = false;
    if (!window.MuneOfflineMerge.sameSnapshot(storedData, queued.data)) {
      queued.baseData = storedData;
      updated = true;
    }
    if (!queued.baseProfile) {
      const baseProfile = window.MuneOfflineMerge.captureProfileBaseline(storedData, queued.userId);
      if (baseProfile && window.MuneOfflineMerge.hasOfflineProfileChanges(queued.data, baseProfile, queued.userId)) {
        queued.baseProfile = baseProfile;
        updated = true;
      }
    }
    if (!updated) return;
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queued));
  }

  function readOfflineCache() {
    try {
      const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.error("Unable to read offline clinic data.", error);
      return null;
    }
  }

  function applyServerState(result) {
    if (result.data) data = loadDataFrom(result.data);
    databaseVersion = result.version;
    if (Object.prototype.hasOwnProperty.call(result, "user")) currentUser = result.user;
    canCreateInitialAdmin = result.canCreateInitialAdmin === true;
  }

  async function syncOfflineChanges() {
    if (!serverAuthMode || !navigator.onLine || offlineMode) return;
    await syncOfflineContacts();
    const queued = readOfflineQueue();
    if (!queued) {
      await syncOfflineMediaDeletes();
      return;
    }
    try {
      let result = null;
      let mergedConflicts = [];
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const latest = await apiRequest("/api/state");
        if (!latest.user) {
          notify("Sign in again to sync the changes saved on this device.");
          return;
        }
        if (latest.user.id !== queued.userId) {
          offlineConflict = true;
          notify("The offline changes belong to a different account. Download the backup and sign in as that account to sync.");
          render();
          return;
        }

        let dataToSync = queued.data;
        let mediaIdsToSync;
        let versionToSync = queued.version;
        mergedConflicts = [];
        if (Number(latest.version) !== Number(queued.version)) {
          if (queued.baseData) {
            const merged = window.MuneOfflineMerge.mergeOfflineChanges(
              queued.baseData,
              queued.data,
              latest.data
            );
            dataToSync = merged.data;
            mediaIdsToSync = new Set(merged.mediaIdsToUpload);
            mergedConflicts = merged.conflicts;
            versionToSync = latest.version;
          } else if (["admin", "patient"].includes(latest.user.role) && queued.baseProfile) {
            if (latest.user.role === "admin" && (
              !window.MuneOfflineMerge.hasOfflineProfileChanges(queued.data, queued.baseProfile, queued.userId)
              || window.MuneOfflineMerge.hasOtherOfflineChanges(queued.data, queued.baseProfile, queued.userId)
            )) {
              offlineConflict = true;
              offlineConflictMessage = LEGACY_OFFLINE_BASELINE_MESSAGE;
              notify(LEGACY_OFFLINE_BASELINE_MESSAGE);
              render();
              return;
            }
            const merged = window.MuneOfflineMerge.mergeProfileChanges(
              latest.data,
              queued.data,
              queued.baseProfile,
              queued.userId
            );
            dataToSync = latest.user.role === "admin"
              ? window.MuneOfflineMerge.applyProfileChanges(latest.data, merged.data, queued.userId)
              : merged.data;
            mediaIdsToSync = new Set(merged.mediaIdsToUpload);
            mergedConflicts = merged.conflicts;
            if (latest.user.role === "admin") versionToSync = latest.version;
          } else {
            offlineConflict = true;
            offlineConflictMessage = LEGACY_OFFLINE_BASELINE_MESSAGE;
            notify(LEGACY_OFFLINE_BASELINE_MESSAGE);
            render();
            return;
          }
        }

        await syncQueuedMedia(dataToSync, mediaIdsToSync);
        try {
          result = await apiRequest("/api/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...queued, data: dataToSync, version: versionToSync })
          });
          break;
        } catch (error) {
          if (error.status !== 409 || attempt === 2) throw error;
        }
      }
      if (!result) throw new Error("The offline changes could not be confirmed by the server.");
      applyServerState(result);
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      await syncOfflineMediaDeletes();
      offlineMode = false;
      offlineConflict = false;
      offlineConflictMessage = "";
      cacheOnlineState();
      render();
      notify(mergedConflicts.length
        ? `Offline changes synced. Local values were kept for ${mergedConflicts.length} conflicting field${mergedConflicts.length === 1 ? "" : "s"}; unrelated online changes were preserved.`
        : "Your offline changes have been synced.");
    } catch (error) {
      if (isTemporaryNetworkError(error)) {
        offlineMode = true;
        return;
      }
      if (error.status === 409) {
        offlineConflict = true;
        render();
        notify(error.message || "Your offline changes are saved on this device, but newer online changes need review before syncing.");
        return;
      }
      console.error("Unable to sync offline changes.", error);
      notify(`Offline changes could not be synced: ${error.message}`);
    }
  }

  async function syncOfflineContacts() {
    let contacts;
    try {
      contacts = JSON.parse(localStorage.getItem(OFFLINE_CONTACT_KEY) || "[]");
    } catch (error) {
      console.error("Unable to read pending contact messages.", error);
      return;
    }
    if (!Array.isArray(contacts) || !contacts.length) return;
    const remaining = [];
    for (const contact of contacts) {
      try {
        await apiRequest("/api/contact", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(contact)
        });
      } catch (error) {
        remaining.push(contact);
        if (isTemporaryNetworkError(error)) {
          offlineMode = true;
          break;
        }
        console.error("Unable to sync a contact message.", error);
      }
    }
    if (remaining.length) localStorage.setItem(OFFLINE_CONTACT_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(OFFLINE_CONTACT_KEY);
  }

  async function syncQueuedMedia(queuedData, allowedPhotoIds) {
    const records = await getOfflineMediaRecords();
    const pendingIds = new Set((queuedData.photos || []).map((photo) => photo.id));
    for (const item of records) {
      if (!(item.blob instanceof Blob) || !pendingIds.has(item.id)
        || allowedPhotoIds && !allowedPhotoIds.has(item.id)) continue;
      const fileName = item.fileName || item.id;
      await apiRequest(`/api/media/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": item.blob.type || "application/octet-stream",
          "X-File-Name": encodeURIComponent(fileName),
          "X-Media-Slot": item.slot || ""
        },
        body: item.blob
      });
      await removeOfflineMedia(item.id);
    }
  }

  async function syncOfflineMediaDeletes() {
    let pending;
    try {
      pending = JSON.parse(localStorage.getItem(OFFLINE_MEDIA_DELETE_KEY) || "[]");
    } catch (error) {
      console.error("Unable to read pending photo removals.", error);
      return;
    }
    if (!Array.isArray(pending) || !pending.length) return;
    const remaining = [];
    for (const item of pending) {
      try {
        await apiRequest(`/api/media/${encodeURIComponent(item.id)}`, {
          method: "DELETE",
          headers: { "X-Media-Slot": item.slot }
        });
      } catch (error) {
        remaining.push(item);
        if (isTemporaryNetworkError(error)) break;
        console.error("Unable to sync a photo removal.", error);
      }
    }
    if (remaining.length) localStorage.setItem(OFFLINE_MEDIA_DELETE_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(OFFLINE_MEDIA_DELETE_KEY);
  }

  function openMediaDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error("This browser does not support offline photo storage."));
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("mune-clinic-media-v1", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open photo storage."));
    });
  }

  async function storeOfflineMedia(id, blob, fileName, slot) {
    const db = await openMediaDatabase();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("photos", "readwrite");
      transaction.objectStore("photos").put({ id, blob, fileName, slot });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Could not save this photo offline."));
      transaction.onabort = () => reject(transaction.error || new Error("Could not save this photo offline."));
    });
    db.close();
  }

  async function readOfflineMedia(id) {
    if (!window.indexedDB) return null;
    const db = await openMediaDatabase();
    const item = await new Promise((resolve, reject) => {
      const transaction = db.transaction("photos", "readonly");
      const request = transaction.objectStore("photos").get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("Could not read the offline photo."));
      transaction.oncomplete = () => db.close();
    });
    return item;
  }

  async function removeOfflineMedia(id) {
    if (!window.indexedDB) return;
    const db = await openMediaDatabase();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("photos", "readwrite");
      transaction.objectStore("photos").delete(id);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("Could not remove the offline photo."));
    });
    db.close();
  }

  async function getOfflineMediaRecords() {
    if (!window.indexedDB) return [];
    const db = await openMediaDatabase();
    const records = await new Promise((resolve, reject) => {
      const transaction = db.transaction("photos", "readonly");
      const request = transaction.objectStore("photos").getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("Could not read offline photos."));
      transaction.oncomplete = () => db.close();
    });
    return records;
  }

  async function putMediaBlob(id, blob, fileName, slot) {
    const fileNameValue = String(fileName || "");
    const extension = fileNameValue.slice(fileNameValue.lastIndexOf(".")).toLowerCase();
    const mediaSlot = slot || "";
    if (serverAuthMode && (offlineMode || !navigator.onLine)) {
      await storeOfflineMedia(id, blob, fileName, mediaSlot);
      offlineMode = true;
      return { offline: true };
    }
    try {
      return await apiRequest(`/api/media/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": blob.type || IMAGE_TYPES[extension] || "application/octet-stream",
          "X-File-Name": encodeURIComponent(fileName || id),
          ...(serverAuthMode ? { "X-Media-Slot": mediaSlot } : {})
        },
        body: blob
      });
    } catch (error) {
      if (!serverAuthMode || !isTemporaryNetworkError(error)) throw error;
      await storeOfflineMedia(id, blob, fileName, mediaSlot);
      offlineMode = true;
      return { offline: true };
    }
  }

  async function deleteMediaBlob(id, slot) {
    try {
      await apiRequest(`/api/media/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: serverAuthMode ? { "X-Media-Slot": slot || "" } : {}
      });
      await removeOfflineMedia(id);
    } catch (error) {
      if (!serverAuthMode || !isTemporaryNetworkError(error)) throw error;
      await removeOfflineMedia(id);
      const pending = JSON.parse(localStorage.getItem(OFFLINE_MEDIA_DELETE_KEY) || "[]");
      if (!pending.some((item) => item.id === id)) pending.push({ id, slot: slot || "" });
      localStorage.setItem(OFFLINE_MEDIA_DELETE_KEY, JSON.stringify(pending));
      offlineMode = true;
    }
  }

  async function migrateLegacyMedia() {
    if (!window.indexedDB) return;
    const records = await new Promise((resolve, reject) => {
      const request = indexedDB.open("mune-clinic-media-v1", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("photos")) {
          db.close();
          resolve([]);
          return;
        }
        const transaction = db.transaction("photos", "readonly");
        const getRequest = transaction.objectStore("photos").getAll();
        getRequest.onsuccess = () => resolve(getRequest.result);
        getRequest.onerror = () => reject(getRequest.error || new Error("Could not read locally saved photos."));
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => reject(transaction.error || new Error("Could not read locally saved photos."));
      };
      request.onerror = () => reject(request.error || new Error("Could not open existing photo storage."));
    });
    await Promise.all(records.filter((item) => item.blob instanceof Blob && data.photos.some((photo) => photo.id === item.id))
      .map((item) => {
        const photo = data.photos.find((entry) => entry.id === item.id);
        return putMediaBlob(item.id, item.blob, photo.fileName || item.id, photo.slot);
      }));
  }

  function loadMediaBlobs() {
    if (!data.photos.length) return Promise.resolve();
    return Promise.all(data.photos.map(async (photo) => {
      const local = await readOfflineMedia(photo.id);
      if (local && local.blob instanceof Blob) {
        imageUrls[photo.id] = URL.createObjectURL(local.blob);
        return;
      }
      try {
        const response = await fetch(`/api/media/${encodeURIComponent(photo.id)}`, { credentials: "same-origin" });
        if (response.status === 404) return;
        if (!response.ok) throw new Error(`Could not load photo ${photo.fileName || photo.id}.`);
        imageUrls[photo.id] = URL.createObjectURL(await response.blob());
      } catch (error) {
        if (!serverAuthMode) throw error;
        offlineMode = true;
      }
    }));
  }

  function photoForSlot(slot) {
    return data.photos.find((photo) => photo.slot === slot) || null;
  }

  function avatarMarkup(user, className) {
    const photo = photoForSlot(`profile-${user.id}`);
    const url = photo && imageUrls[photo.id];
    return `<span class="avatar ${className || ""}">${url ? `<img src="${esc(url)}" alt="" />` : esc(initials(user))}</span>`;
  }

  function photoStyle(slot) {
    const photo = photoForSlot(slot);
    const url = photo && imageUrls[photo.id];
    if (!photo) return "";
    return url ? `style="background-image:url(&quot;${esc(url)}&quot;)"` : `style="background-image:none"`;
  }

  function heroPhotoStyle() {
    const photo = photoForSlot("hero");
    const url = photo && imageUrls[photo.id];
    if (!photo) return "";
    return url ? `style="--hero-image:url(&quot;${esc(url)}&quot;)"` : `style="--hero-image:none"`;
  }

  function getSessionUser() {
    if (serverAuthMode) return currentUser || null;
    try {
      const id = localStorage.getItem(SESSION_KEY);
      return data.users.find((user) => user.id === id && user.active !== false) || null;
    } catch (error) {
      console.error("Unable to read clinic session.", error);
      return null;
    }
  }

  const escapeHtml = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const fullName = (user) => user ? [user.firstName, user.lastName].filter(Boolean).join(" ") : "Guest";
  const initials = (user) => fullName(user).split(/\s+/).map((part) => part[0] || "").slice(0, 2).join("").toUpperCase();
  const roleTitle = (role) => ({ admin: "Administrator", doctor: "Doctor", secretary: "Secretary", patient: "Patient" }[role] || "Patient");
  const dateLabel = (value, options) => {
    if (!value) return "—";
    const date = new Date(value + "T12:00:00");
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, options || { month: "short", day: "numeric", year: "numeric" });
  };
  const appointmentTime = (value) => {
    if (!value) return "";
    const [hour, minute] = value.split(":").map(Number);
    return new Date(2000, 0, 1, hour || 0, minute || 0).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };
  const serviceName = (id) => data.services.find((service) => service.id === id)?.name || "Consultation";
  const doctorName = (id) => id ? fullName(data.users.find((user) => user.id === id)) : "No doctor assigned";
  const patientName = (id) => fullName(data.users.find((user) => user.id === id)) || "Patient";
  const esc = escapeHtml;
  function normalizeTreatmentOffers(offers) {
    return (Array.isArray(offers) ? offers : []).map((offer) => {
    if (typeof offer === "object" && offer !== null) {
      return { name: String(offer.name || "").trim(), description: String(offer.description || "").trim() };
    }
    const parts = String(offer).split("|");
    return { name: parts.shift().trim(), description: parts.join("|").trim() };
    }).filter((offer) => offer.name);
  }
  const multiline = (value) => esc(value).replace(/\r?\n/g, "<br />");

  function notify(message) {
    const element = document.getElementById("toast");
    const messageElement = document.getElementById("toast-message");
    if (!element || !messageElement) return;
    messageElement.textContent = message;
    element.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("show"), 2800);
  }

  function render() {
    currentUser = getSessionUser();
    const banner = serverAuthMode && (offlineMode || offlineConflict) && !offlineBannerDismissed
      ? `<div class="offline-status-banner" role="status"><div>${offlineConflict ? "Offline changes conflict with newer online data. Your changes remain saved on this device. " : "You are offline. Changes are saved on this device and will sync when reconnected. "}${offlineConflictMessage ? `<span class="offline-status-details">${esc(offlineConflictMessage)}</span>` : ""}${offlineConflict ? `<button type="button" class="text-link" data-action="download-offline">Download offline backup</button>` : ""}</div><button type="button" class="offline-status-close" data-action="dismiss-offline-banner" aria-label="Close offline notice">&times;</button></div>`
      : "";
    document.getElementById("app").innerHTML = `${banner}${currentUser ? renderPortal() : renderHome()}`;
    if (currentUser && activeSection === "aftercare") {
      const aftercareChat = document.getElementById("aftercare-chat");
      if (aftercareChat) aftercareChat.scrollTop = aftercareChat.scrollHeight;
    }
    lastRenderedClinicOpen = currentUser ? clinicIsOpen() : null;
    if (location.hash && !currentUser) {
      const target = document.querySelector(location.hash);
      if (target) target.scrollIntoView({ behavior: "smooth" });
    }
  }

  function publicHeader(hasGallery) {
    return `<header class="site-header">
      <a class="brand" href="#" aria-label="MUNÉ home"><span class="brand-name">MUNÉ<sup style="font:9px var(--sans);vertical-align:top;letter-spacing:0">®</sup></span><span class="brand-sub">FACIAL COSMETIC SURGERY</span></a>
      <nav class="site-nav" id="site-nav" aria-label="Main navigation">
        <a href="#about">Our philosophy</a><a href="#services">Treatments</a><a href="#doctors">Our doctors</a>${hasGallery ? `<a href="#gallery">Gallery</a>` : ""}<a href="#contact">Contact</a>
      </nav>
      <div class="header-actions"><button class="button button-outline" data-action="auth" data-mode="login">Sign in</button><button class="button button-light" data-action="auth" data-mode="register">Book a consultation</button></div>
      <button class="icon-button menu-toggle" data-action="menu" aria-label="Toggle navigation">☰</button>
    </header>`;
  }

  function renderHome() {
    const contactDetails = [
      ["Private consultations", data.clinicInfo.hours],
      data.clinicInfo.phone && ["Call us", data.clinicInfo.phone],
      data.clinicInfo.email && ["Email", data.clinicInfo.email],
      data.clinicInfo.address && ["Visit the clinic", data.clinicInfo.address]
    ].filter(Boolean);
    const publicDoctors = data.users.filter((user) => user.role === "doctor" && user.active !== false);
    const doctorProfiles = publicDoctors.length
      ? publicDoctors.map((doctor) => `<article class="doctor-card"><button type="button" class="doctor-profile-button" data-action="doctor-profile" data-id="${esc(doctor.id)}" aria-label="View profile for ${esc(fullName(doctor))}"><div class="doctor-image" ${photoStyle(`doctor-${doctor.id}`)} role="img" aria-label="Portrait of ${esc(fullName(doctor))}"></div><h3>${esc(fullName(doctor))}</h3><p>${esc(doctor.specialty || "Facial Aesthetic Specialist")}</p><span>View journey</span></button></article>`).join("")
      : `<article class="doctor-card"><div class="doctor-image" ${photoStyle("doctor-default-1")} role="img" aria-label="Portrait of a woman physician"></div><h3>Dr. Elena Reyes</h3><p>Facial Plastic Surgeon</p></article><article class="doctor-card"><div class="doctor-image" ${photoStyle("doctor-default-2")} role="img" aria-label="Portrait of a man physician"></div><h3>Dr. Adrian Cruz</h3><p>Aesthetic Physician</p></article><article class="doctor-card"><div class="doctor-image" ${photoStyle("doctor-default-3")} role="img" aria-label="Portrait of a woman physician"></div><h3>Dr. Sofia Lim</h3><p>Facial Aesthetic Specialist</p></article>`;
    const galleryPhotos = data.photos.filter((photo) => photo.slot === "gallery" && imageUrls[photo.id]);
    const gallerySection = galleryPhotos.length ? `<section class="section gallery-section" id="gallery"><div class="section-inner"><div class="section-heading"><span class="eyebrow">Inside MUNÉ®</span><h2>Our clinic & care</h2><p>A closer look at the MUNÉ® experience.</p></div><div class="public-gallery-grid">${galleryPhotos.map((photo) => `<figure class="public-gallery-item"><img src="${esc(imageUrls[photo.id])}" alt="${esc(photo.caption || "MUNÉ® clinic gallery")}"/>${photo.caption ? `<figcaption>${esc(photo.caption)}</figcaption>` : ""}</figure>`).join("")}</div></div></section>` : "";
    return `${publicHeader(galleryPhotos.length > 0)}
      <main>
        <section class="hero" id="home" ${heroPhotoStyle()}><div class="hero-inner"><div class="hero-copy">
          <span class="eyebrow">MUNÉ® Facial Cosmetic Surgery</span>
          <h1>${multiline(data.clinicInfo.heroTitle)}</h1>
          <p>${esc(data.clinicInfo.heroIntro || "Considered facial care, grounded in your individuality. Discover a more personal approach to aesthetic medicine.")}</p>
          <div class="hero-cta"><button class="button button-light" data-action="auth" data-mode="register">Begin your journey <span aria-hidden="true">→</span></button><a class="button button-outline" href="#services" style="border-color:rgba(255,255,255,.5);color:white">Explore treatments</a></div>
        </div></div><div class="hero-note">Care that feels as considered as it looks.</div></section>
        <section class="section" id="about"><div class="section-inner intro-grid">
          <div class="intro-image" ${photoStyle("introduction")} role="img" aria-label="A calm, light-filled treatment room"></div>
          <div class="intro-copy"><span class="eyebrow">A more personal approach</span><h2>${multiline(data.clinicInfo.aboutTitle)}</h2>
            <p>${esc(data.clinicInfo.aboutParagraph1)}</p>
            <p>${esc(data.clinicInfo.aboutParagraph2)}</p>
            <div class="signature">Care, with intention.<small>The MUNÉ® philosophy</small></div>
          </div>
        </div></section>
        <section class="section services-section" id="services"><div class="section-inner">
          <div class="section-heading"><span class="eyebrow">Our treatments</span><h2>${multiline(data.clinicInfo.treatmentsTitle)}</h2><p>${esc(data.clinicInfo.treatmentsIntro)}</p></div>
          <div class="cards">
            ${data.homepageTreatments.map((item, index) => `<article class="service-card"><button type="button" class="service-image-button" data-action="treatment-details" data-index="${index}" aria-label="View ${esc(item.title)} treatments"><div class="service-image" ${photoStyle(`service-${index + 1}`)} role="img" aria-label="${esc(item.title)}"></div></button><div class="service-info"><h3><button type="button" class="service-title-button" data-action="treatment-details" data-index="${index}">${esc(item.title)}</button></h3><p>${esc(item.description)}</p><button class="text-link" data-action="treatment-details" data-index="${index}">Discover treatment&nbsp; →</button></div></article>`).join("")}
          </div>
        </div></section>
        <section class="section" id="doctors"><div class="section-inner">
          <div class="section-heading"><span class="eyebrow">Your care team</span><h2>${multiline(data.clinicInfo.doctorsTitle)}</h2><p>${esc(data.clinicInfo.doctorsIntro)}</p></div>
          <div class="doctor-grid ${publicDoctors.length <= 2 ? "doctor-grid-centered" : ""}">${doctorProfiles}</div>
        </div></section>
        ${gallerySection}
        <section class="quote-section"><span class="eyebrow">The MUNÉ® difference</span><blockquote>“${esc(data.clinicInfo.quote)}”</blockquote><span>Our approach to care</span></section>
        <section class="section" id="contact"><div class="section-inner contact-grid">
          <div class="contact-copy"><span class="eyebrow">We’re here for you</span><h2>${multiline(data.clinicInfo.contactTitle)}</h2><p>${esc(data.clinicInfo.contactIntro)}</p>
            <div class="contact-details">${contactDetails.map(([label, detail]) => `<div class="contact-item"><span class="gold">✦</span><div><b>${esc(label)}</b>${esc(detail)}</div></div>`).join("")}</div>
          </div>
          <form class="contact-form" data-form="contact"><div class="form-row"><label class="field">Your name<input required name="name" autocomplete="name" placeholder="How should we address you?" /></label><label class="field">Email address<input required type="email" name="email" autocomplete="email" placeholder="you@example.com" /></label></div>
            <label class="field">What would you like to discuss?<select name="interest"><option>Facial surgery</option><option>Nose &amp; facial harmony</option><option>Aesthetic treatments</option></select></label>
            <label class="field">A note for our team<textarea name="message" placeholder="Tell us a little about what brings you here"></textarea></label>
            <button class="button button-dark" type="submit">Send an enquiry&nbsp; →</button>
          </form>
        </div></section>
      </main>
      <footer class="site-footer"><div class="footer-inner"><a class="brand" href="#home"><span class="brand-name">MUNÉ<sup style="font:9px var(--sans);vertical-align:top;letter-spacing:0">®</sup></span><span class="brand-sub" style="color:#b7ad99">FACIAL COSMETIC SURGERY</span></a><p>© ${today.getFullYear()} MUNÉ® Facial Cosmetic Surgery. All rights reserved.</p><div class="footer-links"><a href="#about">Our philosophy</a><a href="#services">Treatments</a><a href="#contact">Contact</a></div></div></footer>`;
  }

  const navByRole = {
    admin: [["overview", "Overview", "⌂"], ["appointments", "Appointments", "◷"], ["patients", "Patients", "♙"], ["doctors", "Doctors & specialties", "♧"], ["team", "Team & access", "♧"], ["services", "Treatments", "✧"], ["schedule", "Clinic schedule", "▦"], ["content", "Website & news", "▤"]],
    doctor: [["overview", "Overview", "⌂"], ["appointments", "Appointments", "◷"], ["patients", "Patient records", "♙"], ["aftercare", "Aftercare messages", "✉"], ["schedule", "Availability", "▦"], ["profile", "My profile", "○"]],
    secretary: [["overview", "Overview", "⌂"], ["appointments", "Appointments", "◷"], ["patients", "Patients", "♙"], ["schedule", "Daily schedule", "▦"], ["profile", "My profile", "○"]],
    patient: [["overview", "My overview", "⌂"], ["appointments", "My appointments", "◷"], ["aftercare", "Aftercare", "✉"], ["services", "Treatments", "✧"], ["doctors", "Our doctors", "♧"], ["profile", "My profile", "○"]]
  };

  function renderPortal() {
    const roleNav = navByRole[currentUser.role] || navByRole.patient;
    const sectionTitle = roleNav.find((item) => item[0] === activeSection)?.[1] || "Overview";
    const unreadCount = unreadNotifications().length;
    return `<div class="portal"><aside class="sidebar" id="sidebar">
        <a class="brand" href="#" data-action="navigate" data-section="overview"><span class="brand-name">MUNÉ<sup style="font:8px var(--sans);vertical-align:top;letter-spacing:0">®</sup></span><span class="brand-sub">FACIAL COSMETIC SURGERY</span></a>
        <div class="side-label">Workspace</div><nav class="side-nav">${roleNav.map(([id, label, icon]) => `<button class="${activeSection === id ? "active" : ""}" data-action="navigate" data-section="${id}"><span class="side-icon">${icon}</span>${label}${id === "aftercare" && unreadAftercareCount() ? `<span class="nav-unread-count">${unreadAftercareCount()}</span>` : ""}</button>`).join("")}</nav>
        <div class="sidebar-bottom"><div class="user-chip">${avatarMarkup(currentUser)}<div><strong>${esc(fullName(currentUser))}</strong><small>${esc(roleTitle(currentUser.role))}</small></div></div><button class="logout-button" data-action="logout">↗&nbsp; Sign out</button></div>
      </aside><div class="mobile-overlay" id="mobile-overlay" data-action="close-menu"></div>
      <div class="portal-main"><header class="topbar"><div class="topbar-left"><button class="icon-button menu-toggle" data-action="portal-menu" aria-label="Open menu">☰</button><h1>${esc(sectionTitle)}</h1><span class="topbar-date">${today.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span></div><div class="topbar-right"><button class="icon-button notification ${unreadCount ? "has-notifications" : ""}" id="notification-button" data-action="notifications" aria-label="${unreadCount ? `${unreadCount} unread notifications` : "Notifications"}">♧</button>${avatarMarkup(currentUser)}</div></header>
        <main class="portal-content">${renderSection(activeSection)}</main></div></div>`;
  }

  function appointmentsForCurrent() {
    if (!currentUser) return [];
    if (currentUser.role === "patient") return data.appointments.filter((item) => item.patientId === currentUser.id);
    if (currentUser.role === "doctor") return data.appointments.filter((item) => item.doctorId === currentUser.id);
    return data.appointments;
  }
  function upcomingAppointments(items) {
    return items.filter((item) => item.status !== "cancelled" && item.date >= dateInput(0)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  }
  function availabilityText(id) {
    const schedule = data.availability[id];
    if (!schedule) return "No leave dates scheduled; available every day.";
    if (typeof schedule === "object" && Array.isArray(schedule.leaveDates)) {
      const dates = doctorLeaveDates(id).map((date) =>
        new Date(`${date}T00:00:00`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })
      );
      const notes = String(schedule.schedule || "").trim();
      if (!dates.length) return notes || "No leave dates scheduled; available every day.";
      return `${notes ? `${notes} · ` : ""}Leave: ${dates.join(", ")}`;
    }
    return typeof schedule === "string" ? schedule : schedule.schedule || schedule.status || "Available";
  }
  function doctorLeaveDates(id) {
    const schedule = data.availability[id];
    if (!schedule || typeof schedule !== "object" || !Array.isArray(schedule.leaveDates)) return [];
    return [...new Set(schedule.leaveDates.filter(isValidDateOnly))].sort();
  }
  function doctorOnLeave(id, date = dateInput(0)) {
    const schedule = data.availability[id];
    if (schedule && typeof schedule === "object" && Array.isArray(schedule.leaveDates)) {
      return doctorLeaveDates(id).includes(date);
    }
    return Boolean(schedule && (
      typeof schedule === "object" && schedule.status === "On leave"
      || typeof schedule === "string" && /^on leave\b/i.test(schedule)
    ));
  }
  function renderSection(section) {
    if (section === "overview") return renderOverview();
    if (section === "appointments") return renderAppointments();
    if (section === "patients") return renderPatients();
    if (section === "aftercare") return renderAftercare();
    if (section === "team") return renderTeam();
    if (section === "services") return renderServices();
    if (section === "schedule") return renderSchedule();
    if (section === "content") return renderContent();
    if (section === "doctors") return currentUser.role === "admin" ? renderDoctorsAdmin() : renderDoctorsPortal();
    if (section === "profile") return renderProfile();
    return renderOverview();
  }

  const aftercareStatusOptions = ["Awaiting Aftercare", "Under Monitoring", "Follow-up Required", "Recovery Completed"];
  function aftercarePairs() {
    if (Array.isArray(aftercareAssignments)) return aftercareAssignments;
    const pairs = new Map();
    for (const appointment of data.appointments) {
      if (!appointment.doctorId || appointment.status === "cancelled") continue;
      if (currentUser.role === "patient" && appointment.patientId !== currentUser.id) continue;
      if (currentUser.role === "doctor" && appointment.doctorId !== currentUser.id) continue;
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
          patient,
          doctor
        });
      }
    }
    return [...pairs.values()];
  }
  function aftercarePairMessages(pair) {
    return aftercareMessages.filter((item) => item.patientId === pair.patientId && item.doctorId === pair.doctorId)
      .sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  }
  function aftercareUnreadCount(pair) {
    return aftercareMessages.filter((item) => item.senderId !== currentUser.id && !item.readAt
      && (!pair || item.patientId === pair.patientId && item.doctorId === pair.doctorId)).length;
  }
  function unreadAftercareCount() {
    return currentUser ? aftercareUnreadCount() : 0;
  }
  function aftercareTimestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function renderAftercare() {
    if (!["patient", "doctor", "admin"].includes(currentUser.role)) {
      return `<div class="empty-state">Aftercare conversations are available to patients, their assigned doctors, and authorized administrators.</div>`;
    }
    const pairs = aftercarePairs().sort((a, b) => {
      const unreadDifference = aftercareUnreadCount(b) - aftercareUnreadCount(a);
      return unreadDifference || `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`);
    });
    const selected = pairs.find((item) => item.patientId === activeAftercarePair?.patientId && item.doctorId === activeAftercarePair?.doctorId)
      || pairs[0];
    if (selected) activeAftercarePair = { patientId: selected.patientId, doctorId: selected.doctorId };
    const list = pairs.length ? pairs.map((pair) => {
      const patient = pair.patient || data.users.find((item) => item.id === pair.patientId);
      const doctor = pair.doctor || data.users.find((item) => item.id === pair.doctorId);
      const careCase = aftercareCases.find((item) => item.patientId === pair.patientId && item.doctorId === pair.doctorId);
      const latest = aftercarePairMessages(pair).slice(-1)[0];
      const unread = aftercareUnreadCount(pair);
      const title = currentUser.role === "patient" ? doctor ? `Dr. ${fullName(doctor)}` : doctorName(pair.doctorId) : patient ? fullName(patient) : patientName(pair.patientId);
      const secondary = currentUser.role === "patient" ? (doctor?.specialty || "Your assigned doctor") : doctor ? `Dr. ${fullName(doctor)}` : doctorName(pair.doctorId);
      const isSelected = selected && selected.patientId === pair.patientId && selected.doctorId === pair.doctorId;
      return `<button type="button" class="aftercare-contact ${isSelected ? "active" : ""}" data-action="select-aftercare" data-patient-id="${esc(pair.patientId)}" data-doctor-id="${esc(pair.doctorId)}"><span class="aftercare-contact-avatar">${esc(initials(currentUser.role === "patient" ? doctor || { firstName: "Dr", lastName: "MUNÉ" } : patient || { firstName: "M", lastName: "Patient" }))}</span><span class="aftercare-contact-copy"><strong>${esc(title)}</strong><small>${esc(latest ? latest.text || "Recovery photo" : secondary)}</small><small class="aftercare-contact-status">${esc(careCase?.status || "Awaiting Aftercare")}</small></span>${unread ? `<span class="nav-unread-count" aria-label="${unread} unread messages">${unread}</span>` : ""}</button>`;
    }).join("") : `<div class="empty-state">${currentUser.role === "patient" ? "No doctor is assigned to an active appointment yet. Once the clinic assigns your doctor, your aftercare conversation will appear here." : currentUser.role === "doctor" ? "No patients are assigned to your aftercare list yet. Ask the clinic administrator or secretary to assign you to a patient’s appointment." : "No assigned patients need aftercare monitoring yet."}</div>`;
    const thread = selected ? renderAftercareConversation(selected) : `<div class="aftercare-empty-thread"><span class="eyebrow">MUNÉ® Aftercare</span><h3>Your recovery, supported.</h3><p>Select an assigned patient to review their conversation and aftercare plan.</p></div>`;
    return `<div class="toolbar"><div><span class="eyebrow">${currentUser.role === "patient" ? "Your recovery" : "Patient recovery"}</span><h2>${currentUser.role === "doctor" ? "Aftercare messages" : "Aftercare"}</h2></div><div class="toolbar-actions"><span class="muted aftercare-privacy-note">Private care conversation</span></div></div><div class="aftercare-layout"><aside class="aftercare-list" aria-label="Aftercare conversations">${list}</aside><section class="aftercare-thread">${thread}</section></div>`;
  }
  function renderAftercareConversation(pair) {
    const patient = pair.patient || data.users.find((item) => item.id === pair.patientId);
    const doctor = pair.doctor || data.users.find((item) => item.id === pair.doctorId);
    const careCase = aftercareCases.find((item) => item.patientId === pair.patientId && item.doctorId === pair.doctorId)
      || { status: "Awaiting Aftercare", instructions: "", followUpNotes: [] };
    const isPatient = currentUser.role === "patient";
    const title = isPatient ? doctor ? `Dr. ${fullName(doctor)}` : doctorName(pair.doctorId) : patient ? fullName(patient) : patientName(pair.patientId);
    const messages = aftercarePairMessages(pair);
    const chat = messages.length ? messages.map((message) => {
      const own = message.senderId === currentUser.id;
      const isDoctor = message.senderId === pair.doctorId;
      const sender = own ? (isPatient ? "You" : "You") : isDoctor ? "Doctor" : "Patient";
      const image = message.attachment
        ? `<a class="aftercare-attachment-link" href="/api/aftercare/media/${encodeURIComponent(message.attachment.id)}" target="_blank" rel="noopener"><img src="/api/aftercare/media/${encodeURIComponent(message.attachment.id)}" alt="Recovery photo: ${esc(message.attachment.fileName)}" loading="lazy" /><span>${esc(message.attachment.fileName)}</span></a>`
        : "";
      return `<article class="aftercare-message ${own ? "own" : ""}"><div class="aftercare-bubble">${message.text ? `<p>${multiline(message.text)}</p>` : ""}${image}</div><div class="aftercare-message-meta"><span>${sender} · ${esc(aftercareTimestamp(message.createdAt))}</span>${own ? `<span>${message.readAt ? `Read · ${esc(aftercareTimestamp(message.readAt))}` : "Sent"}</span>` : ""}</div></article>`;
    }).join("") : `<div class="empty-state">Start a private conversation about your recovery.</div>`;
    const instructions = `<section class="aftercare-plan"><div><span class="eyebrow">Recovery plan</span><span class="status ${careCase.status === "Recovery Completed" ? "completed" : careCase.status === "Follow-up Required" ? "pending" : "confirmed"}">${esc(careCase.status)}</span></div>${careCase.instructions ? `<p>${multiline(careCase.instructions)}</p>` : `<p class="muted">${isPatient ? "Your doctor has not added instructions yet." : "Add recovery instructions and recommendations for this patient."}</p>`}</section>`;
    const clinicalControls = !isPatient && (currentUser.role === "doctor" || currentUser.role === "admin")
      ? `<section class="aftercare-clinical"><form class="aftercare-plan-form" data-form="aftercare-case" data-patient-id="${esc(pair.patientId)}" data-doctor-id="${esc(pair.doctorId)}"><label class="field">Aftercare status<select name="status">${aftercareStatusOptions.map((status) => `<option ${status === careCase.status ? "selected" : ""}>${status}</option>`).join("")}</select></label><label class="field">Recovery instructions<textarea name="instructions" maxlength="5000" placeholder="Share care instructions, reminders, and follow-up recommendations">${esc(careCase.instructions || "")}</textarea></label><button class="button button-outline button-sm" type="submit">Save recovery plan</button></form><form class="aftercare-note-form" data-form="aftercare-note" data-patient-id="${esc(pair.patientId)}" data-doctor-id="${esc(pair.doctorId)}"><label class="field">Clinical follow-up note<textarea name="followUpNote" required maxlength="3000" placeholder="Document an observation or follow-up action"></textarea></label><button class="button button-dark button-sm" type="submit">Add follow-up note</button></form>${careCase.followUpNotes?.length ? `<div class="aftercare-notes"><h4>Follow-up notes</h4>${careCase.followUpNotes.slice().reverse().map((note) => `<article><p>${multiline(note.text)}</p><small>${esc(aftercareTimestamp(note.createdAt))}</small></article>`).join("")}</div>` : ""}</section>`
      : "";
    const canMessage = serverAuthMode && !offlineMode && navigator.onLine;
    const composer = !canMessage
      ? `<p class="user-notice">Aftercare messaging requires an active internet connection. Previously loaded messages remain available in this session.</p>`
      : currentUser.role === "patient"
      ? `<form class="aftercare-composer" data-form="aftercare-message" data-patient-id="${esc(pair.patientId)}" data-doctor-id="${esc(pair.doctorId)}"><label class="sr-only" for="aftercare-message-text">Message your doctor</label><textarea id="aftercare-message-text" name="text" maxlength="5000" placeholder="Write a message to your doctor…" rows="2"></textarea><div class="aftercare-composer-actions"><label class="button button-outline button-sm">Add recovery photo<input type="file" name="attachment" data-aftercare-photo accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" /></label><small data-aftercare-file-name>JPG, PNG, or WEBP · Up to 3 MB</small><button class="button button-dark button-sm" type="submit">Send message&nbsp; →</button></div></form>`
      : currentUser.role === "doctor"
        ? `<form class="aftercare-composer" data-form="aftercare-message" data-patient-id="${esc(pair.patientId)}" data-doctor-id="${esc(pair.doctorId)}"><label class="sr-only" for="aftercare-message-text">Reply to patient</label><textarea id="aftercare-message-text" name="text" maxlength="5000" placeholder="Reply to ${esc(title)}…" rows="2"></textarea><div class="aftercare-composer-actions"><span class="muted">Recovery photos are shared by patients.</span><button class="button button-dark button-sm" type="submit">Send reply&nbsp; →</button></div></form>`
        : `<p class="user-notice">Authorized administrator review · Messaging is read-only.</p>`;
    return `<header class="aftercare-thread-header"><div><span class="eyebrow">${isPatient ? "Assigned doctor" : currentUser.role === "admin" ? "Authorized review" : "Assigned patient"}</span><h3>${esc(title)}</h3>${!isPatient && patient ? `<small>${esc(patient.email || "")}</small>` : ""}</div>${aftercareUnreadCount(pair) ? `<span class="status pending">${aftercareUnreadCount(pair)} unread</span>` : ""}</header>${instructions}<div class="aftercare-chat" id="aftercare-chat" aria-live="polite">${chat}</div>${composer}${clinicalControls}`;
  }

  function renderOverview() {
    const allAppointments = appointmentsForCurrent();
    const upcoming = upcomingAppointments(allAppointments);
    const todays = allAppointments.filter((item) => item.date === dateInput(0) && item.status !== "cancelled");
    const patients = data.users.filter((user) => user.role === "patient" && user.active !== false);
    const staff = data.users.filter((user) => ["doctor", "secretary"].includes(user.role) && user.active !== false);
    const stats = currentUser.role === "admin"
      ? [["Appointments today", todays.length, "Across all clinicians"], ["Total patients", patients.length, "In the clinic directory"], ["Care team", staff.length, "Doctors & secretaries"], ["Treatments", data.services.length, "Available services"]]
      : currentUser.role === "secretary"
        ? [["Today’s visits", todays.length, "Across the clinic"], ["To confirm", allAppointments.filter((item) => item.status === "pending").length, "Awaiting confirmation"], ["Patients", patients.length, "Registered with MUNÉ"], ["This week", upcoming.filter((item) => item.date <= dateInput(7)).length, "Upcoming appointments"]]
        : currentUser.role === "doctor"
          ? [["Today’s consultations", todays.length, "On your schedule"], ["Upcoming visits", upcoming.length, "All future appointments"], ["Assigned patients", new Set(allAppointments.map((item) => item.patientId)).size, "Your patient records"], ["Availability", availabilityText(currentUser.id), "Your current schedule"]]
          : [["Upcoming visits", upcoming.length, "Your scheduled appointments"], ["Awaiting confirmation", allAppointments.filter((item) => item.status === "pending").length, "We’ll be in touch"], ["Treatments", data.services.length, "Explore your options"], ["Care team", data.users.filter((user) => user.role === "doctor" && user.active !== false).length || 3, "Meet our specialists"]];
    const isPatient = currentUser.role === "patient";
    return `<div class="welcome-row"><div><span class="eyebrow">${esc(roleTitle(currentUser.role))} workspace</span><h2>${isPatient ? "Welcome back, " : "Good "}${isPatient ? esc(currentUser.firstName) : greeting()}, ${isPatient ? "" : esc(currentUser.firstName)}${isPatient ? "" : "."}</h2><p>${isPatient ? "Your care journey, thoughtfully organized." : "Here’s what’s happening at MUNÉ today."}</p></div>${isPatient ? `<button class="button button-gold" data-action="book">Book a consultation&nbsp; →</button>` : ""}</div>
      <div class="stat-grid">${stats.map(([label, value, note]) => `<article class="stat-card ${label === "Availability" ? "stat-card-detail" : ""}"><span class="stat-label">${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("")}</div>
      <div class="content-grid"><section class="panel"><div class="panel-header"><h3>${currentUser.role === "patient" ? "Your upcoming appointments" : "Today’s schedule"}</h3><button class="text-link" data-action="navigate" data-section="appointments">View all&nbsp; →</button></div><div class="panel-body">${renderAppointmentList(upcoming.slice(0, 5), currentUser.role === "patient")}</div></section>
      <section class="panel"><div class="panel-header"><h3>Clinic today</h3><span class="clinic-status ${clinicIsOpen() ? "open" : "closed"}">${clinicIsOpen() ? "Open" : "Closed"}</span></div><div class="panel-body">${renderClinicSnapshot(upcoming, allAppointments)}</div></section></div>
      ${isPatient ? `<div class="quick-actions"><button class="quick-action" data-action="book"><span>＋</span><div><strong>Book a visit</strong><small>Choose a treatment and time</small></div></button><button class="quick-action" data-action="navigate" data-section="services"><span>✧</span><div><strong>Explore treatments</strong><small>Learn about your options</small></div></button><button class="quick-action" data-action="navigate" data-section="profile"><span>○</span><div><strong>Update your profile</strong><small>Keep your details current</small></div></button></div>` : ""}
      ${currentUser.role === "admin" || currentUser.role === "secretary" ? `<div class="quick-actions"><button class="quick-action" data-action="book"><span>＋</span><div><strong>Schedule an appointment</strong><small>Book for a patient</small></div></button><button class="quick-action" data-action="navigate" data-section="team"><span>♧</span><div><strong>Care team</strong><small>Manage staff access</small></div></button><button class="quick-action" data-action="navigate" data-section="schedule"><span>▦</span><div><strong>Clinic schedule</strong><small>Review daily appointments</small></div></button></div>` : ""}`;
  }

  function greeting() {
    const hour = today.getHours();
    return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  }

  function renderAppointmentList(items, patientView) {
    if (!items.length) return `<div class="empty-state">No appointments scheduled yet.<br />${patientView ? `<button class="text-link" style="margin-top:10px" data-action="book">Book your first consultation&nbsp; →</button>` : ""}</div>`;
    return `<div class="appointment-list">${items.map((item) => `<div class="appointment-row"><div class="appointment-time">${appointmentTime(item.time)}</div><div class="appointment-person"><strong>${esc(patientView ? serviceName(item.serviceId) : patientName(item.patientId))}</strong><small>${esc(patientView ? doctorName(item.doctorId) : `${serviceName(item.serviceId)} · ${dateLabel(item.date)}`)}</small></div><span class="status ${esc(item.status)}">${esc(item.status)}</span></div>`).join("")}</div>`;
  }

  function renderAnnouncements(items) {
    if (!items.length) return `<div class="empty-state">No announcements at this time.</div>`;
    return items.map((item) => `<article class="announcement"><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p><small>${dateLabel(item.date)}</small></article>`).join("");
  }

  function renderClinicSnapshot(upcoming, allAppointments) {
    const nextVisit = upcoming.slice()
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    const pendingCount = allAppointments.filter((item) => item.status === "pending").length;
    const nextVisitLabel = nextVisit
      ? `${dateLabel(nextVisit.date)} · ${appointmentTime(nextVisit.time)}`
      : "No upcoming visits";
    const isPatient = currentUser.role === "patient";

    return `<div class="clinic-snapshot">
      <div class="clinic-snapshot-main">
        <span>${isPatient ? "Next consultation" : "Next visit"}</span>
        <strong>${esc(nextVisitLabel)}</strong>
      </div>
      <dl class="clinic-snapshot-details">
        <div><dt>Hours</dt><dd>${esc(data.clinicSchedule.hours || "By appointment")}</dd></div>
        ${isPatient
          ? `<div><dt>Care team</dt><dd>${esc(data.users.filter((user) => user.role === "doctor" && user.active !== false).length || 3)} specialists available</dd></div>`
          : `<div><dt>Awaiting confirmation</dt><dd>${pendingCount} ${pendingCount === 1 ? "appointment" : "appointments"}</dd></div>`}
      </dl>
      <button class="clinic-snapshot-action" data-action="${isPatient ? "book" : "navigate"}" ${isPatient ? "" : `data-section="appointments"`}>
        ${isPatient ? "Request a consultation" : "Review appointments"} <span>→</span>
      </button>
    </div>`;
  }

  function renderAppointments() {
    let items = appointmentsForCurrent().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    if (appointmentFilter !== "all") items = items.filter((item) => item.status === appointmentFilter);
    const canManage = ["admin", "secretary"].includes(currentUser.role);
    const canDoctor = currentUser.role === "doctor";
    const canPatient = currentUser.role === "patient";
    const renderActions = (item) => {
      const doctorCanManage = canDoctor && item.doctorId === currentUser.id;
      const actions = [];
      if (canManage && !item.doctorId && item.status !== "cancelled") {
        actions.push(`<button type="button" data-action="assign-doctor" data-id="${esc(item.id)}">Assign doctor</button>`);
      }
      if (item.status === "pending" && (canManage || doctorCanManage)) {
        actions.push(`<button type="button" data-action="status" data-id="${esc(item.id)}" data-status="confirmed">Confirm</button>`);
        actions.push(`<button type="button" data-action="status" data-id="${esc(item.id)}" data-status="cancelled">Cancel</button>`);
      } else if (item.status === "confirmed" && (canManage || doctorCanManage)) {
        actions.push(`<button type="button" data-action="status" data-id="${esc(item.id)}" data-status="completed">Complete</button>`);
        actions.push(`<button type="button" data-action="status" data-id="${esc(item.id)}" data-status="cancelled">Cancel</button>`);
      } else if (item.status === "cancelled" && (canManage || canPatient)) {
        actions.push(`<button type="button" data-action="reschedule" data-id="${esc(item.id)}">Reschedule</button>`);
      } else if (canPatient && (item.status === "pending" || item.status === "confirmed")) {
        actions.push(`<button type="button" data-action="status" data-id="${esc(item.id)}" data-status="cancelled">Cancel</button>`);
      }
      if (!actions.length) return `<span class="muted">—</span>`;
      const menuId = `appointment-actions-${esc(item.id)}`;
      return `<div class="action-menu"><button type="button" class="action-menu-trigger" data-action="toggle-action-menu" aria-expanded="false" aria-controls="${menuId}">Actions <span aria-hidden="true">⌄</span></button><div class="action-menu-list" id="${menuId}" aria-label="Appointment actions">${actions.join("")}</div></div>`;
    };
    return `<div class="toolbar"><div><span class="eyebrow">${currentUser.role === "patient" ? "Your care" : "Clinic management"}</span><h2>${currentUser.role === "patient" ? "Your appointments" : "Appointment schedule"}</h2></div><div class="toolbar-actions">${currentUser.role === "patient" ? "" : `<input class="search-input" data-search="appointments" placeholder="Search patient or service…" aria-label="Search appointments" />`}${currentUser.role !== "doctor" ? `<button class="button button-gold button-sm" data-action="book">＋&nbsp; New appointment</button>` : ""}</div></div>
      <div class="filter-tabs">${["all", "pending", "confirmed", "completed", "cancelled"].map((item) => `<button class="${appointmentFilter === item ? "active" : ""}" data-action="filter-appointments" data-filter="${item}">${item === "all" ? "All appointments" : item[0].toUpperCase() + item.slice(1)}</button>`).join("")}</div>
      <div class="panel"><div class="table-wrap"><table><thead><tr><th>Date & time</th>${currentUser.role === "patient" ? "<th>Treatment</th><th>Doctor</th>" : "<th>Patient</th><th>Treatment</th><th>Doctor</th>"}<th>Status</th><th>Actions</th></tr></thead><tbody>${items.length ? items.map((item) => `<tr data-searchable="${esc(`${patientName(item.patientId)} ${serviceName(item.serviceId)} ${doctorName(item.doctorId)}`.toLowerCase())}"><td><strong>${dateLabel(item.date)}</strong><br /><span class="muted">${appointmentTime(item.time)}</span></td>${currentUser.role === "patient" ? `<td>${esc(serviceName(item.serviceId))}</td><td>${esc(doctorName(item.doctorId))}</td>` : `<td><strong>${esc(patientName(item.patientId))}</strong><br /><span class="muted">${esc(data.users.find((user) => user.id === item.patientId)?.email || "")}</span></td><td>${esc(serviceName(item.serviceId))}</td><td>${esc(doctorName(item.doctorId))}</td>`}<td><span class="status ${esc(item.status)}">${esc(item.status)}</span></td><td><div class="table-actions">${renderActions(item)}</div></td></tr>`).join("") : `<tr><td colspan="6"><div class="empty-state">No appointments found.</div></td></tr>`}</tbody></table></div></div>`;
  }

  function renderPatients() {
    let patients = data.users.filter((user) => user.role === "patient" && user.active !== false);
    if (currentUser.role === "doctor") {
      const assigned = new Set(appointmentsForCurrent().map((item) => item.patientId));
      patients = patients.filter((patient) => assigned.has(patient.id));
    }
    return `<div class="toolbar"><div><span class="eyebrow">${currentUser.role === "doctor" ? "Your care" : "Patient directory"}</span><h2>${currentUser.role === "doctor" ? "Assigned patients" : "Patients"}</h2></div><div class="toolbar-actions"><input class="search-input" data-search="patients" placeholder="Search by name or email…" aria-label="Search patients" />${["admin", "secretary"].includes(currentUser.role) ? `<button class="button button-gold button-sm" data-action="add-patient">＋&nbsp; Add patient</button>` : ""}</div></div>
      <div class="panel"><div class="table-wrap"><table><thead><tr><th>Patient</th><th>Contact</th><th>Appointments</th><th>Last visit</th><th></th></tr></thead><tbody>${patients.length ? patients.map((patient) => {
        const appts = data.appointments.filter((item) => item.patientId === patient.id);
        const last = appts.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
        return `<tr data-searchable="${esc(`${fullName(patient)} ${patient.email}`.toLowerCase())}"><td><strong>${esc(fullName(patient))}</strong><br /><span class="muted">${esc(patient.phone || "Phone not provided")}</span></td><td>${esc(patient.email)}</td><td>${appts.length}</td><td>${last ? dateLabel(last.date) : "—"}</td><td>${currentUser.role !== "patient" ? `<button class="text-link" data-action="patient-record" data-id="${patient.id}">View record</button>` : ""}</td></tr>`;
      }).join("") : `<tr><td colspan="5"><div class="empty-state">No patient records found.</div></td></tr>`}</tbody></table></div></div>`;
  }

  function renderTeam() {
    const team = data.users.filter((user) => user.role !== "patient");
    return `<div class="toolbar"><div><span class="eyebrow">People & permissions</span><h2>Team & access</h2></div><button class="button button-gold button-sm" data-action="add-staff">＋&nbsp; Create staff account</button></div>
      <div class="panel"><div class="table-wrap"><table><thead><tr><th>Team member</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>${team.map((user) => `<tr><td><strong>${esc(fullName(user))}</strong></td><td>${esc(user.email)}</td><td>${esc(roleTitle(user.role))}</td><td><span class="status ${user.active === false ? "cancelled" : "confirmed"}">${user.active === false ? "Inactive" : "Active"}</span></td><td>${user.id !== currentUser.id ? `<button class="text-link" data-action="toggle-user" data-id="${user.id}">${user.active === false ? "Restore access" : "Deactivate"}</button>` : `<span class="muted">You</span>`}</td></tr>`).join("") || `<tr><td colspan="5"><div class="empty-state">No team members yet. Add a doctor or secretary to get started.</div></td></tr>`}</tbody></table></div></div>`;
  }

  function renderDoctorsAdmin() {
    const doctors = data.users.filter((user) => user.role === "doctor");
    return `<div class="toolbar"><div><span class="eyebrow">Clinical team</span><h2>Doctors & specialties</h2></div><button class="button button-gold button-sm" data-action="add-doctor">＋&nbsp; Add doctor or secretary</button></div>
      <div class="panel"><div class="table-wrap"><table><thead><tr><th>Doctor</th><th>Specialty</th><th>Appointments</th><th>Access</th><th>Actions</th></tr></thead><tbody>${doctors.length ? doctors.map((doctor) => {
        const appointmentCount = data.appointments.filter((item) => item.doctorId === doctor.id).length;
        return `<tr data-searchable="${esc(`${fullName(doctor)} ${doctor.specialty || ""} ${doctor.email}`.toLowerCase())}"><td><strong>${esc(fullName(doctor))}</strong><br /><span class="muted">${esc(doctor.email)}</span></td><td>${esc(doctor.specialty || "Specialty not set")}</td><td>${appointmentCount}</td><td><span class="status ${doctor.active === false ? "cancelled" : "confirmed"}">${doctor.active === false ? "Inactive" : "Active"}</span></td><td><button type="button" class="text-link" data-action="edit-doctor" data-id="${esc(doctor.id)}">Edit profile</button></td></tr>`;
      }).join("") : `<tr><td colspan="5"><div class="empty-state">No doctors added yet. Add a doctor and their specialty to build your care team.</div></td></tr>`}</tbody></table></div></div>
      <p class="muted" style="margin:12px 0;font-size:11px">Doctors with appointment history can be deactivated to preserve their records.</p>`;
  }

  function renderServices() {
    const canAddTreatments = ["admin", "doctor"].includes(currentUser.role);
    const canBook = !["admin", "doctor"].includes(currentUser.role);
    return `<div class="toolbar"><div><span class="eyebrow">Personalized care</span><h2>Our treatments</h2></div><div class="toolbar-actions">${canAddTreatments ? `<button class="button button-gold button-sm" data-action="add-treatment">＋&nbsp; Add treatment</button>` : ""}${canBook ? `<button class="button button-gold button-sm" data-action="book">Book a consultation&nbsp; →</button>` : ""}</div></div>
      <div class="cards">${data.homepageTreatments.map((treatment, index) => `<article class="panel"><div class="panel-body"><span class="eyebrow">${esc(index === 0 ? "Facial surgery" : index === 1 ? "Nose & facial harmony" : "Aesthetic treatments")}</span><h3 class="serif" style="margin:10px 0;font-size:23px;font-weight:400">${esc(treatment.title)}</h3><p class="muted" style="font-size:11px;line-height:1.8;min-height:44px">${esc(treatment.description)}</p><ul class="admin-treatment-offers">${normalizeTreatmentOffers(treatment.offers).map((offer) => `<li>${esc(offer.name)}</li>`).join("")}</ul><div style="display:flex;justify-content:flex-end;align-items:center;margin-top:12px">${currentUser.role === "admin" ? `<button class="text-link" data-action="edit-treatment-category" data-index="${index}">Edit category</button>` : `<button class="text-link" data-action="treatment-details" data-index="${index}">View treatments →</button>`}</div></div></article>`).join("")}</div>`;
  }

  function renderSchedule() {
    const isDoctor = currentUser.role === "doctor";
    const doctors = data.users.filter((user) => user.role === "doctor" && user.active !== false);
    const clinicStatus = clinicIsOpen() ? "Open" : "Closed";
    const clinicStatusClass = clinicIsOpen() ? "confirmed" : "cancelled";
    const toolbarAction = isDoctor
      ? `<button class="button button-gold button-sm" data-action="availability">Set availability / leave</button>`
      : currentUser.role === "admin"
        ? `<button class="button button-gold button-sm" data-action="clinic-hours">Edit clinic schedule</button>`
        : "";
    return `<div class="toolbar"><div><span class="eyebrow">${isDoctor ? "Your practice" : "Clinic operations"}</span><h2>Clinic schedule</h2></div>${toolbarAction}</div>
      <div class="stat-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
        <article class="stat-card"><span class="stat-label">Clinic status</span><strong style="font-size:32px">${clinicStatus}</strong><small>${esc(data.clinicSchedule.hours)}</small></article>
        <article class="stat-card"><span class="stat-label">Doctors available today</span><strong style="font-size:32px">${doctors.filter((doctor) => !doctorOnLeave(doctor.id)).length}</strong><small>${doctors.length} doctors in the care team</small></article>
      </div>
      ${isDoctor ? `<div class="panel" style="margin-bottom:16px"><div class="panel-header"><h3>Your schedule</h3></div><div class="panel-body"><p class="muted" style="font-size:13px">Status today: <strong style="color:var(--ink)">${doctorOnLeave(currentUser.id) ? "On leave" : "Available"}</strong></p><p class="muted" style="font-size:13px;line-height:1.8">${esc(availabilityText(currentUser.id))}</p></div></div>` : ""}
      ${!isDoctor ? `<div class="panel"><div class="panel-header"><h3>Doctor schedules</h3><span class="status ${clinicStatusClass}">${clinicStatus}</span></div><div class="table-wrap"><table><thead><tr><th>Doctor</th><th>Status</th><th>Availability / leave</th></tr></thead><tbody>${doctors.length ? doctors.map((doctor) => {
        const status = doctorOnLeave(doctor.id) ? "On leave" : "Available";
        return `<tr><td><strong>${esc(fullName(doctor))}</strong><br /><span class="muted">${esc(doctor.specialty || "Specialty not set")}</span></td><td><span class="status ${status === "On leave" ? "cancelled" : "confirmed"}">${esc(status)}</span></td><td>${esc(availabilityText(doctor.id))}</td></tr>`;
      }).join("") : `<tr><td colspan="3"><div class="empty-state">No doctors added yet.</div></td></tr>`}</tbody></table></div></div>` : ""}`;
  }

  function websiteImageSlots() {
    const fixedSlots = [
      { key: "hero", label: "Homepage banner", group: "Homepage" },
      { key: "introduction", label: "Clinic introduction", group: "Homepage" },
      { key: "service-1", label: "Facial surgery", group: "Treatment cards" },
      { key: "service-2", label: "Nose & facial harmony", group: "Treatment cards" },
      { key: "service-3", label: "Aesthetic treatments", group: "Treatment cards" }
    ];
    const doctors = data.users.filter((user) => user.role === "doctor");
    const doctorSlots = doctors.length
      ? doctors.map((doctor) => ({ key: `doctor-${doctor.id}`, label: fullName(doctor), group: "Doctor profiles" }))
      : ["Dr. Elena Reyes", "Dr. Adrian Cruz", "Dr. Sofia Lim"].map((name, index) => ({ key: `doctor-default-${index + 1}`, label: name, group: "Doctor profiles" }));
    return [...fixedSlots, ...doctorSlots, { key: "gallery", label: "Image gallery", group: "Gallery" }];
  }

  function imageCard(slot, photo) {
    const imageUrl = photo && imageUrls[photo.id];
    return `<article class="media-card"><div class="media-preview">${imageUrl ? `<img src="${esc(imageUrl)}" alt="${esc(photo.caption || slot.label)}" />` : `<div class="media-placeholder"><span>✧</span><small>${photo ? "Loading photo preview…" : "No photo added"}</small></div>`}</div><div class="media-card-info"><div><strong>${esc(slot.label)}</strong><small>${photo ? `${esc(photo.fileName)} · ${(photo.size / 1024 / 1024).toFixed(1)} MB` : esc(slot.group)}</small></div><div class="media-card-actions"><button class="button button-outline button-sm" data-action="edit-photo" data-slot="${esc(slot.key)}" ${photo ? `data-id="${esc(photo.id)}"` : ""}>${photo ? "Edit / replace" : "Add photo"}</button>${photo ? `<button class="text-link" data-action="delete-photo" data-id="${esc(photo.id)}">Delete</button>` : ""}</div></div></article>`;
  }

  function renderImageManagement() {
    const slots = websiteImageSlots();
    const galleryImages = data.photos.filter((photo) => photo.slot === "gallery");
    const groups = [...new Set(slots.filter((slot) => slot.key !== "gallery").map((slot) => slot.group))];
    return `<section class="panel media-library"><div class="panel-header"><div><h3>Website photos</h3><span class="muted media-subtitle">Upload, preview, replace, or remove images used across the public website.</span></div><button class="button button-gold button-sm" data-action="edit-photo">＋&nbsp; Add photo</button></div><div class="panel-body"><p class="media-format-note">Supported formats: JPG, JPEG, PNG, WEBP · Maximum 3 MB per image</p>
        ${groups.map((group) => `<section class="media-group"><h4>${esc(group)}</h4><div class="media-grid">${slots.filter((slot) => slot.group === group).map((slot) => imageCard(slot, photoForSlot(slot.key))).join("")}</div></section>`).join("")}
        <section class="media-group gallery-management"><div class="gallery-management-heading"><div><h4>Image gallery</h4><p class="muted">Gallery photos appear in a new section on the homepage.</p></div><button class="button button-outline button-sm" data-action="edit-photo" data-slot="gallery">＋&nbsp; Add to gallery</button></div><div class="media-grid">${galleryImages.length ? galleryImages.map((photo) => imageCard({ key: "gallery", label: photo.caption || photo.fileName, group: "Gallery" }, photo)).join("") : `<div class="media-empty">No gallery photos yet.</div>`}</div></section>
      </div></section>`;
  }

  function renderContent() {
    return `<div class="toolbar"><div><span class="eyebrow">Clinic communications</span><h2>Website & announcements</h2></div></div>
      <div class="panel" style="margin-top:17px"><div class="panel-header"><h3>Website content</h3><button class="button button-outline button-sm" data-action="edit-clinic">Edit homepage text</button></div><div class="panel-body"><p class="muted" style="font-size:11px;line-height:1.9">Update homepage headings, descriptions, clinic information, and contact details.</p></div></div>
      <div style="margin-top:17px">${renderImageManagement()}</div>
      <div class="panel" style="margin-top:17px"><div class="panel-header"><h3>Website enquiries <span class="muted" style="font:10px var(--sans)">(${data.contactInquiries.filter((item) => item.status !== "resolved").length} new)</span></h3></div>${data.contactInquiries.length ? `<div class="table-wrap"><table><thead><tr><th>Received</th><th>Name & email</th><th>Interest</th><th>Message</th><th>Status</th><th></th></tr></thead><tbody>${data.contactInquiries.slice().reverse().map((item) => `<tr><td>${dateLabel(item.createdAt?.slice(0, 10))}</td><td><strong>${esc(item.name)}</strong><br /><span class="muted">${esc(item.email)}</span></td><td>${esc(item.interest || "—")}</td><td>${esc(item.message || "—")}</td><td><span class="status ${item.status === "resolved" ? "completed" : "pending"}">${item.status === "resolved" ? "Resolved" : "New"}</span></td><td>${item.status === "resolved" ? "" : `<button class="text-link" data-action="resolve-enquiry" data-id="${item.id}">Mark resolved</button>`}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No website enquiries yet.</div>`}</div>`;
  }

  function renderDoctorsPortal() {
    const doctors = data.users.filter((user) => user.role === "doctor" && user.active !== false);
    const profiles = doctors.length ? doctors.map((doctor) => `<article class="panel"><div class="panel-body"><div class="avatar" style="width:49px;height:49px;margin-bottom:15px">${esc(initials(doctor))}</div><span class="eyebrow">Facial care</span><h3 class="serif" style="font-size:22px;font-weight:400">${esc(fullName(doctor))}</h3><p class="muted" style="font-size:10px">${esc(doctor.specialty || "Facial Aesthetic Specialist")}</p><button class="text-link" data-action="book-doctor" data-id="${doctor.id}">Request a consultation&nbsp; →</button></div></article>`).join("") : ["Dr. Elena Reyes", "Dr. Adrian Cruz", "Dr. Sofia Lim"].map((name, index) => `<article class="panel"><div class="panel-body"><div class="avatar" style="width:49px;height:49px;margin-bottom:15px">${["ER", "AC", "SL"][index]}</div><span class="eyebrow">Facial care</span><h3 class="serif" style="font-size:22px;font-weight:400">${name}</h3><p class="muted" style="font-size:10px">${["Facial Plastic Surgeon", "Aesthetic Physician", "Facial Aesthetic Specialist"][index]}</p><button class="text-link" data-action="book-doctor" data-id="">Request a consultation&nbsp; →</button></div></article>`).join("");
    return `<div class="toolbar"><div><span class="eyebrow">Your care team</span><h2>Meet our doctors</h2></div></div><div class="cards">${profiles}</div>`;
  }

  function renderProfile() {
    const photo = photoForSlot(`profile-${currentUser.id}`);
    const imageUrl = photo && imageUrls[photo.id];
    return `<div class="toolbar"><div><span class="eyebrow">Your details</span><h2>My profile</h2></div></div>
      <section class="panel profile-panel"><div class="panel-header"><h3>Personal information</h3></div><div class="panel-body">
        <div class="profile-layout">
          <div class="profile-photo-card">
            <div class="profile-photo-frame" id="profile-photo-preview">${imageUrl ? `<img src="${esc(imageUrl)}" alt="Profile photo of ${esc(fullName(currentUser))}" />` : `<span>${esc(initials(currentUser))}</span>`}</div>
            <h4>${esc(fullName(currentUser))}</h4><p>${esc(roleTitle(currentUser.role))}</p>
            <label class="button button-outline profile-photo-upload">Change profile photo<input type="file" name="profilePhoto" data-profile-photo form="profile-form" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" /></label>
            <small>JPG, PNG, or WEBP · Up to 3 MB</small>
          </div>
          <form class="form-stack profile-form" id="profile-form" data-form="profile">
            <div class="form-row"><label class="field">First name<input name="firstName" required value="${esc(currentUser.firstName)}" /></label><label class="field">Last name<input name="lastName" required value="${esc(currentUser.lastName)}" /></label></div>
            <label class="field">Email address<input type="email" name="email" required value="${esc(currentUser.email)}" /></label>
            <label class="field">Phone number<input type="tel" name="phone" value="${esc(currentUser.phone || "")}" /></label>
            <label class="field">Date of birth<input type="date" name="birthDate" max="${dateInput(0)}" value="${esc(currentUser.birthDate || "")}" /></label>
            <div><button class="button button-dark" type="submit">Save changes</button></div>
          </form>
        </div>
      </div></section>
      <section class="panel profile-panel" style="margin-top:18px"><div class="panel-header"><h3>Change password</h3></div><div class="panel-body">
        <form class="form-stack" data-form="change-password">
          <label class="field">Current password<input type="password" name="currentPassword" required autocomplete="current-password" /></label>
          <div class="form-row"><label class="field">New password<input type="password" name="newPassword" required minlength="8" autocomplete="new-password" /></label><label class="field">Confirm new password<input type="password" name="confirmPassword" required minlength="8" autocomplete="new-password" /></label></div>
          <div><button class="button button-dark" type="submit">Update password</button></div>
        </form>
      </div></section>`;
  }

  function modal(title, content, wide, extraClass) {
    const element = document.createElement("div");
    element.className = "modal-backdrop";
    element.innerHTML = `<section class="modal ${wide ? "wide" : ""} ${extraClass || ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-heading"><div><span class="eyebrow">MUNÉ® Clinic</span><h2>${esc(title)}</h2></div><button class="modal-close" data-action="close-modal" aria-label="Close">×</button></div>${content}</section>`;
    element.addEventListener("click", (event) => {
      if (event.target === element) closeModal(element);
    });
    document.body.appendChild(element);
    const input = element.querySelector("input, select, textarea, button");
    if (input) input.focus();
    return element;
  }

  function closeModal(element) {
    const unsavedDoctorForm = element.querySelector('form[data-form="doctor-edit"][data-dirty="true"]');
    if (unsavedDoctorForm && !window.confirm("Discard your unsaved doctor profile changes?")) return;
    element.remove();
  }

  function showPhotoModal(slot, photoId) {
    const existing = photoId
      ? data.photos.find((photo) => photo.id === photoId)
      : slot && slot !== "gallery" ? photoForSlot(slot) : null;
    const selectedSlot = existing ? existing.slot : (slot || "");
    const imageUrl = existing && imageUrls[existing.id];
    const slotField = selectedSlot
      ? `<input type="hidden" name="slot" value="${esc(selectedSlot)}"><div class="user-notice">Website area: <strong>${esc(websiteImageSlots().find((item) => item.key === selectedSlot)?.label || "Image gallery")}</strong></div>`
      : `<label class="field">Website area<select name="slot" required><option value="" disabled selected>Choose where this photo will appear</option>${["Homepage", "Treatment cards", "Doctor profiles", "Gallery"].map((group) => `<optgroup label="${group}">${websiteImageSlots().filter((item) => item.group === group).map((item) => `<option value="${esc(item.key)}">${esc(item.label)}</option>`).join("")}</optgroup>`).join("")}</select></label>`;
    const preview = imageUrl
      ? `<img src="${esc(imageUrl)}" alt="${esc(existing.caption || "Current photo")}" />`
      : `<div class="media-placeholder"><span>✧</span><small>Select an image to preview it here</small></div>`;
    const content = `<form class="form-stack" data-form="photo" ${existing ? `data-id="${esc(existing.id)}"` : ""}><div class="image-upload-preview" id="image-upload-preview">${preview}</div>${slotField}<label class="field">Photo description or gallery caption<input name="caption" maxlength="160" value="${esc(existing?.caption || "")}" placeholder="Describe this image" /></label><label class="field">${existing ? "Choose a replacement image" : "Choose an image"}<input type="file" name="image" data-photo-file accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" ${existing ? "" : "required"} /></label><p class="media-format-note">JPG, JPEG, PNG, or WEBP · Up to 3 MB</p><div class="modal-footer"><button class="button button-dark" type="submit">${existing ? "Save photo" : "Publish photo"}</button></div></form>`;
    modal(existing ? "Edit website photo" : "Add website photo", content, true);
  }

  function showWebsiteContentModal() {
    const copy = data.clinicInfo;
    modal("Edit homepage content", `<form class="form-stack" data-form="clinic">
      <div class="content-editor-group"><h3>Homepage banner</h3><div class="form-row"><label class="field">Headline <span class="muted">(use a new line for breaks)</span><textarea name="heroTitle" required maxlength="120">${esc(copy.heroTitle)}</textarea></label><label class="field">Introduction<textarea name="heroIntro" required maxlength="260">${esc(copy.heroIntro)}</textarea></label></div></div>
      <div class="content-editor-group"><h3>Clinic introduction</h3><div class="form-row"><label class="field">Heading<textarea name="aboutTitle" required maxlength="100">${esc(copy.aboutTitle)}</textarea></label><label class="field">First paragraph<textarea name="aboutParagraph1" required maxlength="400">${esc(copy.aboutParagraph1)}</textarea></label></div><label class="field">Second paragraph<textarea name="aboutParagraph2" required maxlength="400">${esc(copy.aboutParagraph2)}</textarea></label></div>
      <div class="content-editor-group"><h3>Treatments & care team</h3><div class="form-row"><label class="field">Treatments heading<input name="treatmentsTitle" required maxlength="100" value="${esc(copy.treatmentsTitle)}" /></label><label class="field">Treatments introduction<textarea name="treatmentsIntro" required maxlength="260">${esc(copy.treatmentsIntro)}</textarea></label></div>${data.homepageTreatments.map((treatment, index) => `<div class="form-row"><label class="field">Treatment card ${index + 1} heading<input name="treatmentTitle${index}" required maxlength="100" value="${esc(treatment.title)}" /></label><label class="field">Treatment card ${index + 1} description<textarea name="treatmentDescription${index}" required maxlength="260">${esc(treatment.description)}</textarea></label></div><label class="field">Treatment card ${index + 1} procedures <span class="muted">(one per line: Procedure name | description)</span><textarea name="treatmentOffers${index}" maxlength="1600">${esc(normalizeTreatmentOffers(treatment.offers).map((offer) => `${offer.name}${offer.description ? ` | ${offer.description}` : ""}`).join("\n"))}</textarea></label>`).join("")}<div class="form-row"><label class="field">Doctors heading<input name="doctorsTitle" required maxlength="100" value="${esc(copy.doctorsTitle)}" /></label><label class="field">Doctors introduction<textarea name="doctorsIntro" required maxlength="260">${esc(copy.doctorsIntro)}</textarea></label></div></div>
      <div class="content-editor-group"><h3>Quote & contact section</h3><label class="field">Featured quote<textarea name="quote" required maxlength="220">${esc(copy.quote)}</textarea></label><div class="form-row"><label class="field">Contact heading<textarea name="contactTitle" required maxlength="100">${esc(copy.contactTitle)}</textarea></label><label class="field">Contact introduction<textarea name="contactIntro" required maxlength="300">${esc(copy.contactIntro)}</textarea></label></div></div>
      <div class="content-editor-group"><h3>Clinic information</h3><label class="field">Consultation hours<input name="hours" value="${esc(copy.hours)}" /></label><div class="form-row"><label class="field">Clinic phone<input type="tel" name="phone" value="${esc(copy.phone)}" /></label><label class="field">Clinic email<input type="email" name="email" value="${esc(copy.email)}" /></label></div><label class="field">Clinic address<input name="address" value="${esc(copy.address)}" /></label></div>
      <div class="modal-footer"><button class="button button-dark" type="submit">Save and publish website content</button></div>
    </form>`, true);
  }

  function showAuth(mode) {
    const register = mode === "register";
    const hasAdmin = serverAuthMode ? !canCreateInitialAdmin : data.users.some((user) => user.role === "admin");
    const app = document.getElementById("app");
    app.innerHTML = `<main class="auth-screen"><section class="auth-aside"><a class="brand" href="#" data-action="home"><span class="brand-name">MUNÉ<sup style="font:9px var(--sans);vertical-align:top;letter-spacing:0">®</sup></span><span class="brand-sub">FACIAL COSMETIC SURGERY</span></a><blockquote>“Care that sees you, listens to you, and helps you feel like yourself.”</blockquote><p>Considered care. Natural confidence.</p></section><div class="auth-main-wrap"><button class="back-home" data-action="home">←&nbsp; Back to MUNÉ</button><section class="auth-main"><span class="eyebrow">${register ? "Your journey begins here" : "Welcome back"}</span><h1>${register ? "Create your account" : "Sign in to MUNÉ"}</h1><p>${register ? "Create a patient account to manage your appointments and connect with our care team." : "Access your personal clinic workspace."}</p>
      <form class="form-stack" data-form="${register ? "register" : "login"}">${register ? `<div class="form-row"><label class="field">First name<input required name="firstName" autocomplete="given-name" /></label><label class="field">Last name<input required name="lastName" autocomplete="family-name" /></label></div>` : ""}
        <label class="field">Email address<input type="email" name="email" required autocomplete="email" /></label>
        <div class="auth-password-field"><label class="field" for="auth-password">Password</label><div class="password-input-wrap"><input class="input" id="auth-password" type="password" name="password" required minlength="8" autocomplete="${register ? "new-password" : "current-password"}" /><button class="password-toggle" type="button" data-action="toggle-password" aria-controls="auth-password" aria-label="Show password" aria-pressed="false"><svg class="eye-visible" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg><svg class="eye-hidden" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle><path d="m3 3 18 18"></path></svg></button></div></div>
        ${register ? `<label class="field">Phone number <span class="muted">(optional)</span><input type="tel" name="phone" autocomplete="tel" /></label>${!hasAdmin ? `<label class="field">Account type<select name="role"><option value="patient">Patient</option><option value="admin">Clinic administrator</option></select></label>` : ""}` : ""}
        <button class="button button-dark" type="submit">${register ? "Create account" : "Sign in"}&nbsp; →</button></form>
      <div class="auth-switch">${register ? "Already have an account?" : "New to MUNÉ?"} <button data-action="auth" data-mode="${register ? "login" : "register"}">${register ? "Sign in" : "Create an account"}</button></div></section></div></main>`;
  }

  function hashPassword(password) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(password)).then((buffer) => Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, "0")).join(""));
  }

  function websiteBookingTreatments() {
    const seen = new Set();
    return data.homepageTreatments.flatMap((category, categoryIndex) =>
      normalizeTreatmentOffers(category.offers).flatMap((offer, offerIndex) => {
        const key = offer.name.toLowerCase();
        if (seen.has(key)) return [];
        seen.add(key);
        const existing = data.services.find((service) => service.name.toLowerCase() === key);
        const slug = key.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/g, "") || `${categoryIndex + 1}-${offerIndex + 1}`;
        return [{
          id: existing?.id || `svc-website-${categoryIndex + 1}-${offerIndex + 1}-${slug}`,
          name: offer.name,
          category: category.title,
          duration: existing?.duration || 60,
          description: offer.description || category.description
        }];
      })
    );
  }

  function showBookModal(options) {
    const isStaff = ["admin", "secretary"].includes(currentUser.role);
    const patients = data.users.filter((user) => user.role === "patient" && user.active !== false);
    const doctors = data.users.filter((user) => user.role === "doctor" && user.active !== false);
    const treatments = websiteBookingTreatments();
    const requestedCategory = options && options.serviceName
      ? data.homepageTreatments.find((category) => category.serviceName === options.serviceName || category.title === options.serviceName)
      : null;
    const selectedTreatment = requestedCategory
      ? treatments.find((item) => item.category === requestedCategory.title)
      : options && options.serviceName ? treatments.find((item) => item.name === options.serviceName) : null;
    const patientOptions = isStaff ? `<label class="field">Patient<select name="patientId" required>${patients.map((patient) => `<option value="${patient.id}">${esc(fullName(patient))} · ${esc(patient.email)}</option>`).join("")}</select></label>` : "";
    const doctorOptions = doctors.length ? doctors.map((doctor) => `<option value="${doctor.id}" ${options && options.doctorId === doctor.id ? "selected" : ""}>${esc(fullName(doctor))}</option>`).join("") : `<option value="">Clinic care team</option>`;
    const treatmentOptions = data.homepageTreatments.map((category) => {
      const optionsForCategory = treatments.filter((treatment) => treatment.category === category.title);
      return optionsForCategory.length
        ? `<optgroup label="${esc(category.title)}">${optionsForCategory.map((treatment) => `<option value="${esc(treatment.id)}" ${treatment.id === selectedTreatment?.id ? "selected" : ""}>${esc(treatment.name)}</option>`).join("")}</optgroup>`
        : "";
    }).join("");
    const treatmentSelectOptions = treatmentOptions || `<option value="" selected disabled>No website treatments are currently available</option>`;
    const body = `<form class="form-stack" data-form="booking">${patientOptions}<label class="field">Treatment<select name="serviceId" required>${treatmentSelectOptions}</select></label><label class="field">Preferred doctor<select name="doctorId"><option value="">Any available doctor</option>${doctorOptions}</select></label><div class="form-row"><label class="field">Preferred date<input type="date" name="date" required min="${dateInput(0)}" value="${dateInput(1)}" /></label><label class="field">Preferred time<select name="time" required>${["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00"].map((time) => `<option value="${time}">${appointmentTime(time)}</option>`).join("")}</select></label></div><section class="booking-payment" aria-label="Consultation payment"><div class="booking-payment-fee"><span>Consultation fee</span><strong>₱${CONSULTATION_FEE_PHP.toLocaleString("en-PH")}</strong></div><fieldset class="booking-payment-method"><legend>Payment method</legend><label class="booking-payment-option"><input type="radio" name="paymentMethod" value="gcash" required /> GCash</label><label class="booking-payment-option"><input type="radio" name="paymentMethod" value="cash" required /> Cash</label></fieldset></section><label class="field">Anything you’d like us to know? <span class="muted">(optional)</span><textarea name="notes" placeholder="Share any details that may help us prepare"></textarea></label><div class="user-notice">Your requested appointment will be confirmed by our patient care team.</div><div class="modal-footer"><button class="button button-dark" type="submit">Request appointment&nbsp; →</button></div></form>`;
    modal("Book a consultation", body);
  }

  function showStaffModal(defaultRole) {
    const selectedRole = defaultRole === "secretary" ? "secretary" : "doctor";
    modal("Create a staff account", `<form class="form-stack" data-form="staff"><div class="form-row"><label class="field">First name<input required name="firstName" /></label><label class="field">Last name<input required name="lastName" /></label></div><label class="field">Email address<input type="email" name="email" required /></label><label class="field">Temporary password<input type="password" name="password" required minlength="8" /></label><label class="field">Account type<select name="role" required><option value="doctor" ${selectedRole === "doctor" ? "selected" : ""}>Doctor</option><option value="secretary" ${selectedRole === "secretary" ? "selected" : ""}>Secretary</option></select></label><label class="field">Specialty or position<input name="specialty" placeholder="e.g. Facial Plastic Surgeon or Patient Care Coordinator" /></label><label class="field">Professional journey<textarea name="journey" maxlength="1200" placeholder="Education, experience, approach, and professional history"></textarea></label><label class="field">Awards & recognition<textarea name="awards" maxlength="1200" placeholder="Awards, certifications, publications, or recognitions"></textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">Create account</button></div></form>`);
  }

  function showDoctorModal(id) {
    const doctor = id ? data.users.find((user) => user.id === id && user.role === "doctor") : null;
    if (id && !doctor) return notify("Doctor account not found.");
    const editing = Boolean(doctor);
    modal(editing ? "Edit doctor profile" : "Add a doctor", `<form class="form-stack" data-form="${editing ? "doctor-edit" : "doctor"}" ${editing ? `data-id="${esc(doctor.id)}"` : ""}><div class="form-row"><label class="field">First name<input name="firstName" required value="${esc(doctor?.firstName || "")}" /></label><label class="field">Last name<input name="lastName" required value="${esc(doctor?.lastName || "")}" /></label></div><label class="field">Email address<input type="email" name="email" required value="${esc(doctor?.email || "")}" /></label>${editing ? "" : `<label class="field">Temporary password<input type="password" name="password" required minlength="8" /></label>`}<label class="field">Specialty<input name="specialty" required maxlength="100" placeholder="e.g. Facial Plastic Surgeon" value="${esc(doctor?.specialty || "")}" /></label><label class="field">Professional journey<textarea name="journey" maxlength="1200" required placeholder="Education, experience, approach, and professional history">${esc(doctor?.journey || "")}</textarea></label><label class="field">Awards & recognition<textarea name="awards" maxlength="1200" placeholder="Awards, certifications, publications, or recognitions">${esc(doctor?.awards || "")}</textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">${editing ? "Save doctor details" : "Add doctor"}</button></div></form>`);
  }

  function showDoctorProfile(id) {
    const doctor = data.users.find((user) => user.id === id && user.role === "doctor" && user.active !== false);
    if (!doctor) return notify("Doctor profile not found.");
    const photo = photoForSlot(`doctor-${doctor.id}`);
    const photoUrl = photo && imageUrls[photo.id];
    modal(fullName(doctor), `<div class="doctor-profile-layout"><div class="doctor-profile-image">${photoUrl ? `<img src="${esc(photoUrl)}" alt="${esc(fullName(doctor))}" />` : `<div class="doctor-profile-placeholder">${esc(initials(doctor))}</div>`}</div><div class="doctor-profile-content"><span class="eyebrow">${esc(doctor.specialty || "Facial Aesthetic Specialist")}</span><h3>Professional journey</h3><p>${esc(doctor.journey || "This doctor’s professional journey will be shared here.")}</p><h3>Awards & recognition</h3><p>${esc(doctor.awards || "No awards or recognitions have been added yet.")}</p></div></div>`, true, "doctor-profile-modal");
  }

  function clinicUpdates() {
    const items = (data.notifications || [])
      .filter((item) => item.recipientId === currentUser.id)
      .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return items.map((item) => `<article class="announcement"><strong>${esc(item.title)}</strong><p>${esc(item.body)}</p><small>${esc(new Date(item.createdAt).toLocaleString())}</small></article>`).join("");
  }

  function readNotificationIds() {
    try {
      const saved = JSON.parse(localStorage.getItem(`${NOTIFICATION_READ_KEY}-${currentUser.id}`) || "[]");
      return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : []);
    } catch (error) {
      console.error("Unable to read notification status.", error);
      return new Set();
    }
  }

  function unreadNotifications() {
    if (!currentUser) return [];
    const readIds = readNotificationIds();
    return (data.notifications || []).filter((item) =>
      item.recipientId === currentUser.id && !readIds.has(item.id)
    );
  }

  function markNotificationsRead() {
    const readIds = readNotificationIds();
    for (const item of data.notifications || []) {
      if (item.recipientId === currentUser.id) readIds.add(item.id);
    }
    localStorage.setItem(`${NOTIFICATION_READ_KEY}-${currentUser.id}`, JSON.stringify([...readIds].slice(-1000)));
  }

  async function refreshNotifications() {
    if (!currentUser || !serverAuthMode || offlineMode || !navigator.onLine) return;
    const userId = currentUser.id;
    const result = await apiRequest("/api/notifications");
    if (!currentUser || currentUser.id !== userId || !Array.isArray(result.notifications)) return;
    const knownIds = new Set((data.notifications || []).map((item) => item.id));
    const newAftercare = result.notifications.find((item) => item.type === "aftercare-message" && !knownIds.has(item.id));
    data.notifications = result.notifications;
    if (newAftercare) notify(newAftercare.title);
    const button = document.getElementById("notification-button");
    if (!button) return;
    const unreadCount = unreadNotifications().length;
    button.classList.toggle("has-notifications", unreadCount > 0);
    button.setAttribute("aria-label", unreadCount ? `${unreadCount} unread notifications` : "Notifications");
  }

  async function refreshAftercare() {
    if (!currentUser || !["patient", "doctor", "admin"].includes(currentUser.role)
      || !serverAuthMode || offlineMode || !navigator.onLine) return;
    const userId = currentUser.id;
    const result = await apiRequest("/api/aftercare");
    if (!currentUser || currentUser.id !== userId) return;
    const previous = JSON.stringify([aftercareAssignments, aftercareCases, aftercareMessages]);
    aftercareAssignments = Array.isArray(result.pairs) ? result.pairs : aftercareAssignments;
    aftercareCases = Array.isArray(result.cases) ? result.cases : [];
    aftercareMessages = Array.isArray(result.messages) ? result.messages : [];
    if (Number.isInteger(result.version)) {
      databaseVersion = result.version;
      cacheOnlineState();
    }
    const changed = previous !== JSON.stringify([aftercareAssignments, aftercareCases, aftercareMessages]);
    if (changed && activeSection === "aftercare") {
      const focusedComposer = document.activeElement?.closest(".aftercare-composer, .aftercare-clinical");
      if (!focusedComposer) render();
    }
    const unread = unreadAftercareCount();
    const navButton = document.querySelector('.side-nav [data-section="aftercare"]');
    if (navButton) {
      const badge = navButton.querySelector(".nav-unread-count");
      if (unread && badge) badge.textContent = String(unread);
      else if (unread) navButton.insertAdjacentHTML("beforeend", `<span class="nav-unread-count">${unread}</span>`);
      else badge?.remove();
    }
  }

  async function markAftercareConversationRead(pair) {
    if (!serverAuthMode || !["patient", "doctor"].includes(currentUser.role) || offlineMode || !navigator.onLine) return;
    const result = await apiRequest("/api/aftercare/read", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pair)
    });
    aftercareCases = Array.isArray(result.cases) ? result.cases : aftercareCases;
    aftercareMessages = Array.isArray(result.messages) ? result.messages : aftercareMessages;
    aftercareAssignments = Array.isArray(result.pairs) ? result.pairs : aftercareAssignments;
    if (Number.isInteger(result.version)) {
      databaseVersion = result.version;
      cacheOnlineState();
    }
  }

  async function openAftercareConversation(patientId, doctorId) {
    const pair = { patientId, doctorId };
    activeAftercarePair = pair;
    await markAftercareConversationRead(pair);
    activeSection = "aftercare";
    render();
  }

  async function aftercareMediaRequest(id, method, pair, file, contentType) {
    const response = await fetch(`/api/aftercare/media/${encodeURIComponent(id)}`, {
      method,
      credentials: "same-origin",
      headers: {
        "x-aftercare-patient": pair.patientId,
        "x-aftercare-doctor": pair.doctorId,
        ...(file ? { "Content-Type": contentType || file.type } : {})
      },
      body: file || undefined
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw Object.assign(new Error(result.error || `Photo request failed (${response.status}).`), { status: response.status });
    }
  }

  function showPatientModal() {
    modal("Add a patient", `<form class="form-stack" data-form="patient"><div class="form-row"><label class="field">First name<input required name="firstName" /></label><label class="field">Last name<input required name="lastName" /></label></div><label class="field">Email address<input type="email" name="email" required /></label><label class="field">Phone number<input type="tel" name="phone" /></label><label class="field">Temporary password<input type="password" name="password" required minlength="8" /></label><div class="modal-footer"><button class="button button-dark" type="submit">Add patient</button></div></form>`);
  }

  function showTreatmentDetails(index) {
    const treatment = data.homepageTreatments[Number(index)];
    if (!treatment) return;
    const offers = normalizeTreatmentOffers(treatment.offers);
    modal(treatment.title, `<div class="treatment-details"><p>${esc(treatment.description)}</p><span class="eyebrow">What we offer</span><div class="treatment-accordion">${offers.map((offer, offerIndex) => `<div class="treatment-accordion-item"><button type="button" class="treatment-procedure" data-action="toggle-treatment-description" aria-expanded="false" aria-controls="treatment-description-${offerIndex}"><span>${esc(offer.name)}</span><span class="treatment-procedure-icon" aria-hidden="true">＋</span></button><div class="treatment-description" id="treatment-description-${offerIndex}"><div>${esc(offer.description || "A personalized consultation is recommended to learn whether this treatment is appropriate for you.")}</div></div></div>`).join("")}</div></div>`, false);
  }

  function showTreatmentCategoryModal(index) {
    const treatment = data.homepageTreatments[Number(index)];
    if (!treatment) return;
    const offersText = normalizeTreatmentOffers(treatment.offers).map((offer) => `${offer.name}${offer.description ? ` | ${offer.description}` : ""}`).join("\n");
    modal(`Edit ${treatment.title}`, `<form class="form-stack" data-form="treatment-category" data-index="${index}"><label class="field">Category name<input name="title" required maxlength="100" value="${esc(treatment.title)}" /></label><label class="field">Description<textarea name="description" required maxlength="260">${esc(treatment.description)}</textarea></label><label class="field">Procedures <span class="muted">(one per line: Procedure name | description)</span><textarea name="offers" required maxlength="1600">${esc(offersText)}</textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">Save category</button></div></form>`);
  }

  function showAddTreatmentModal() {
    if (!["admin", "doctor"].includes(currentUser.role)) return notify("Only administrators and doctors can add treatments.");
    if (!data.homepageTreatments.length) return notify("Create a treatment category before adding a treatment.");
    modal("Add a treatment", `<form class="form-stack" data-form="add-treatment"><label class="field">Treatment name<input name="name" required maxlength="100" /></label><label class="field">Category<select name="categoryIndex" required>${data.homepageTreatments.map((category, index) => `<option value="${index}">${esc(category.title)}</option>`).join("")}</select></label><label class="field">Description<textarea name="description" maxlength="260" placeholder="Briefly describe this treatment"></textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">Add treatment</button></div></form>`);
  }

  function leaveDateListMarkup(dates) {
    if (!dates.length) return `<li class="leave-date-empty">No leave dates selected. You will be available every day.</li>`;
    return dates.map((date) => `<li class="leave-date-item"><span>${new Date(`${date}T00:00:00`).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}</span><button type="button" class="text-link" data-action="remove-leave-date" data-date="${esc(date)}">Remove</button></li>`).join("");
  }

  function selectedLeaveDates(form) {
    const field = form.querySelector('input[name="leaveDates"]');
    if (!field) throw new Error("The leave date list is missing.");
    const dates = JSON.parse(field.value || "[]");
    if (!Array.isArray(dates) || dates.some((date) => !isValidDateOnly(date))) {
      throw new Error("The leave dates are invalid. Please remove them and try again.");
    }
    return [...new Set(dates)].sort();
  }

  function updateLeaveDateList(form, dates) {
    const field = form.querySelector('input[name="leaveDates"]');
    const list = form.querySelector("[data-leave-date-list]");
    if (!field || !list) throw new Error("The leave date list could not be updated.");
    field.value = JSON.stringify(dates);
    list.innerHTML = leaveDateListMarkup(dates);
  }

  function showAvailabilityModal() {
    const schedule = data.availability[currentUser.id];
    const scheduleText = typeof schedule === "string" ? schedule : String(schedule && schedule.schedule || "");
    const dates = doctorLeaveDates(currentUser.id);
    modal("Set leave dates", `<form class="form-stack" data-form="availability"><p class="user-notice">Add each date you will be away. With no leave dates, you are available every day.</p><div class="leave-date-entry"><label class="field">Leave date<input type="date" name="leaveDateInput" min="${dateInput(0)}" /></label><button type="button" class="button button-outline" data-action="add-leave-date">Add date</button></div><ul class="leave-date-list" data-leave-date-list aria-live="polite">${leaveDateListMarkup(dates)}</ul><input type="hidden" name="leaveDates" value="${esc(JSON.stringify(dates))}" /><label class="field">Schedule notes <span class="muted">(optional)</span><textarea name="schedule" maxlength="220" placeholder="Optional notes about your leave or regular schedule">${esc(scheduleText)}</textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">Save availability</button></div></form>`);
  }

  function showReschedule(id) {
    const item = data.appointments.find((appointment) => appointment.id === id);
    if (!item) return;
    modal("Reschedule appointment", `<form class="form-stack" data-form="reschedule" data-id="${id}"><div class="user-notice">Appointment for ${esc(patientName(item.patientId))} · ${esc(serviceName(item.serviceId))}</div><div class="form-row"><label class="field">New date<input type="date" name="date" required min="${dateInput(0)}" value="${esc(item.date)}" /></label><label class="field">New time<select name="time" required>${["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00"].map((time) => `<option value="${time}" ${time === item.time ? "selected" : ""}>${appointmentTime(time)}</option>`).join("")}</select></label></div><div class="modal-footer"><button class="button button-dark" type="submit">Save new time</button></div></form>`);
  }

  function showAppointmentDoctorModal(id) {
    const appointment = data.appointments.find((item) => item.id === id);
    if (!appointment) return notify("Appointment not found.");
    const doctors = data.users.filter((item) => item.role === "doctor" && item.active !== false);
    if (!doctors.length) return notify("Create an active doctor account before assigning aftercare.");
    modal("Assign an aftercare doctor", `<form class="form-stack" data-form="appointment-doctor" data-id="${esc(id)}"><div class="user-notice">Assigning ${esc(fullName(data.users.find((item) => item.id === appointment.patientId)))} to a doctor will give that doctor access to this patient’s aftercare conversation.</div><label class="field">Doctor<select name="doctorId" required>${doctors.map((doctor) => `<option value="${esc(doctor.id)}">${esc(fullName(doctor))}${doctor.specialty ? ` · ${esc(doctor.specialty)}` : ""}</option>`).join("")}</select></label><div class="modal-footer"><button class="button button-dark" type="submit">Assign doctor</button></div></form>`);
  }

  function showPatientRecord(id) {
    const patient = data.users.find((user) => user.id === id && user.role === "patient");
    if (!patient) return notify("Patient record not found.");
    const items = data.appointments.filter((item) => item.patientId === id).sort((a, b) => b.date.localeCompare(a.date));
    modal(fullName(patient), `<div class="user-notice"><strong>${esc(patient.email)}</strong><br />${esc(patient.phone || "No phone number on file")}${patient.birthDate ? `<br />Date of birth: ${dateLabel(patient.birthDate)}` : ""}</div><h3 class="serif" style="font-size:18px;font-weight:400;margin:23px 0 4px">Appointment history</h3>${items.length ? `<div class="appointment-list">${items.map((item) => `<div class="appointment-row"><div class="appointment-time">${dateLabel(item.date, { month: "short", day: "numeric" })}</div><div class="appointment-person"><strong>${esc(serviceName(item.serviceId))}</strong><small>${esc(doctorName(item.doctorId))} · ${appointmentTime(item.time)}</small></div><span class="status ${esc(item.status)}">${esc(item.status)}</span></div>`).join("")}</div>` : `<div class="empty-state">No appointments on record.</div>`}`);
  }

  function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }
  function uniqueId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
  function readForm(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function handleForm(form) {
    const values = readForm(form);
    const type = form.dataset.form;
    if (type === "aftercare-message" || type === "aftercare-case" || type === "aftercare-note") {
      if (!serverAuthMode || offlineMode || !navigator.onLine) {
        throw new Error("Aftercare messages and recovery photos need an active connection and are not available offline.");
      }
      const pair = { patientId: form.dataset.patientId, doctorId: form.dataset.doctorId };
      if (type === "aftercare-case" || type === "aftercare-note") {
        const update = type === "aftercare-note"
          ? { ...pair, noteId: form.dataset.noteId || (form.dataset.noteId = uniqueId("note")), followUpNote: values.followUpNote }
          : { ...pair, status: values.status, instructions: values.instructions };
        const result = await apiRequest("/api/aftercare/case", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(update)
        });
        aftercareAssignments = Array.isArray(result.pairs) ? result.pairs : aftercareAssignments;
        aftercareCases = result.cases || aftercareCases;
        aftercareMessages = result.messages || aftercareMessages;
        if (Number.isInteger(result.version)) {
          databaseVersion = result.version;
          cacheOnlineState();
        }
        render();
        return notify(type === "aftercare-note" ? "Follow-up note saved." : "Aftercare plan updated.");
      }
      const text = String(values.text || "").trim();
      const file = values.attachment && values.attachment.name ? values.attachment : null;
      if (!text && !file) throw new Error("Write a message or attach a recovery photo.");
      let attachment = null;
      if (file) {
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        const mimeType = IMAGE_TYPES[extension];
        if (!mimeType || file.type && file.type !== mimeType) throw new Error("Use a JPG, JPEG, PNG, or WEBP recovery photo.");
        if (file.size > MAX_IMAGE_SIZE) throw new Error("Choose an image smaller than 3 MB.");
        attachment = { id: `aftercare-${uniqueId("photo")}`, fileName: file.name, mimeType };
        await aftercareMediaRequest(attachment.id, "PUT", pair, file, mimeType);
      }
      try {
        const result = await apiRequest("/api/aftercare/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...pair, id: uniqueId("msg"), text, attachment })
        });
        aftercareAssignments = Array.isArray(result.pairs) ? result.pairs : aftercareAssignments;
        aftercareCases = result.cases || aftercareCases;
        aftercareMessages = result.messages || aftercareMessages;
        if (Number.isInteger(result.version)) {
          databaseVersion = result.version;
          cacheOnlineState();
        }
      } catch (error) {
        if (attachment) {
          try {
            await aftercareMediaRequest(attachment.id, "DELETE", pair);
          } catch (cleanupError) {
            console.error("Unable to remove an unshared recovery photo.", cleanupError);
          }
        }
        throw error;
      }
      form.reset();
      render();
      document.getElementById("aftercare-chat")?.scrollTo({ top: document.getElementById("aftercare-chat").scrollHeight });
      return notify("Aftercare message sent.");
    }
    if (type === "contact") {
      if (serverAuthMode) {
        const contact = { ...values, id: `enquiry-${uniqueId("offline")}` };
        try {
          await apiRequest("/api/contact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(contact)
          });
        } catch (error) {
          if (!isTemporaryNetworkError(error)) throw error;
          const pending = JSON.parse(localStorage.getItem(OFFLINE_CONTACT_KEY) || "[]");
          pending.push(contact);
          localStorage.setItem(OFFLINE_CONTACT_KEY, JSON.stringify(pending));
          offlineMode = true;
        }
        form.reset();
        return notify(offlineMode
          ? "Internet unavailable. Your enquiry is saved on this device and will be sent when reconnected."
          : "Thank you. Your enquiry has been received.");
      }
      data.contactInquiries.push({ ...values, id: uniqueId("enquiry"), createdAt: new Date().toISOString(), status: "new" });
      await saveData();
      form.reset();
      return notify("Thank you. Your enquiry has been received.");
    }
    if (type === "login") {
      const email = values.email.trim().toLowerCase();
      if (serverAuthMode) {
        if (offlineMode || !navigator.onLine) return notify("Sign-in needs an internet connection. If you were already signed in, your saved clinic workspace is available offline.");
        const result = await apiRequest("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: values.password })
        });
        applyServerState(result);
        offlineMode = false;
        activeSection = "overview";
        aftercareAssignments = null;
        aftercareCases = [];
        aftercareMessages = [];
        cacheOnlineState();
        render();
        await loadMediaBlobs();
        await refreshAftercare();
        render();
        await syncOfflineChanges();
        return notify(`Welcome back, ${currentUser.firstName}.`);
      }
      const user = data.users.find((candidate) => candidate.email === email && candidate.active !== false);
      if (!user || user.passwordHash !== await hashPassword(values.password)) return notify("We couldn’t verify those details. Please try again.");
      localStorage.setItem(SESSION_KEY, user.id);
      currentUser = user;
      activeSection = "overview";
      render();
      return notify(`Welcome back, ${user.firstName}.`);
    }
    if (type === "register" || type === "staff" || type === "patient" || type === "doctor") {
      const email = values.email.trim().toLowerCase();
      if (!validEmail(email)) return notify("Enter a valid email address.");
      if (data.users.some((user) => String(user.email || "").trim().toLowerCase() === email)) {
        return notify("An account with that email already exists. Please sign in instead.");
      }
      let role = type === "staff" ? values.role : type === "doctor" ? "doctor" : type === "patient" ? "patient" : data.users.some((user) => user.role === "admin") ? "patient" : values.role;
      if (type === "staff" && !["doctor", "secretary"].includes(role)) return notify("Choose Doctor or Secretary for a staff account.");
      if (!["admin", "doctor", "secretary", "patient"].includes(role)) role = "patient";
      if (type === "staff" && currentUser?.role !== "admin") return notify("Only an administrator can create team accounts.");
      if (type === "doctor" && currentUser?.role !== "admin") return notify("Only an administrator can add doctors.");
      if (type === "register" && serverAuthMode) {
        if (offlineMode || !navigator.onLine) return notify("Creating an account needs an internet connection.");
        const result = await apiRequest("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...values, initialData: data })
        });
        applyServerState(result);
        offlineMode = false;
        activeSection = "overview";
        aftercareAssignments = null;
        aftercareCases = [];
        aftercareMessages = [];
        cacheOnlineState();
        render();
        await loadMediaBlobs();
        await refreshAftercare();
        render();
        await syncOfflineChanges();
        return notify(`Welcome to MUNÉ, ${currentUser.firstName}.`);
      }
      if (serverAuthMode) {
        const result = await apiRequest("/api/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...values, role })
        });
        const state = await apiRequest("/api/state");
        applyServerState(state);
        form.closest(".modal-backdrop")?.remove();
        render();
        return notify(`${roleTitle(result.user.role)} account created.`);
      }
      const user = {
        id: uniqueId("user"),
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email,
        phone: (values.phone || "").trim(),
        role,
        active: true,
        specialty: (values.specialty || "").trim(),
        journey: (values.journey || "").trim(),
        awards: (values.awards || "").trim(),
        passwordHash: await hashPassword(values.password)
      };
      data.users.push(user);
      await saveData();
      if (type === "register") {
        localStorage.setItem(SESSION_KEY, user.id);
        currentUser = user;
        activeSection = "overview";
        render();
        return notify(`Welcome to MUNÉ, ${user.firstName}.`);
      }
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify(`${roleTitle(role)} account created.`);
    }
    if (type === "doctor-edit") {
      const doctor = data.users.find((user) => user.id === form.dataset.id && user.role === "doctor");
      if (currentUser?.role !== "admin") return notify("Only an administrator can edit doctor profiles.");
      if (!doctor) return notify("Doctor account not found.");
      const email = values.email.trim().toLowerCase();
      if (!validEmail(email)) return notify("Enter a valid email address.");
      if (data.users.some((user) => user.id !== doctor.id && user.email === email)) return notify("That email address is already associated with another account.");
      Object.assign(doctor, {
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email,
        specialty: values.specialty.trim(),
        journey: values.journey.trim(),
        awards: (values.awards || "").trim()
      });
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Doctor profile updated.");
    }
    if (type === "booking") {
      const treatment = websiteBookingTreatments().find((service) => service.id === values.serviceId);
      if (!treatment) return notify("Please choose a treatment listed on the website.");
      if (serverAuthMode && !["admin", "secretary", "patient"].includes(currentUser.role)) {
        return notify("Only patients or clinic staff can request appointments.");
      }
      const patientId = ["admin", "secretary"].includes(currentUser.role) ? values.patientId : currentUser.id;
      if (!patientId || (["admin", "secretary"].includes(currentUser.role) && !data.users.some((user) => user.id === patientId && user.role === "patient"))) {
        return notify("Select a registered patient before booking.");
      }
      if (!values.date || values.date < dateInput(0)) return notify("Choose a date that has not passed.");
      if (!["gcash", "cash"].includes(values.paymentMethod)) return notify("Choose GCash or cash as your payment method.");
      const appointment = {
        id: form.dataset.appointmentId || uniqueId("appt"), patientId, doctorId: values.doctorId || "", serviceId: values.serviceId,
        date: values.date, time: values.time, notes: values.notes.trim(), paymentMethod: values.paymentMethod,
        consultationFee: CONSULTATION_FEE_PHP, status: "pending",
        createdAt: new Date().toISOString()
      };
      form.dataset.appointmentId = appointment.id;
      if (serverAuthMode && !offlineMode && navigator.onLine) {
        try {
          const result = await apiRequest("/api/appointments", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(appointment)
          });
          applyServerState(result);
          offlineMode = false;
          cacheOnlineState();
        } catch (error) {
          if (!isTemporaryNetworkError(error) || offlineConflict) throw error;
          if (!data.services.some((service) => service.id === treatment.id)) {
            data.services.push({
              id: treatment.id,
              name: treatment.name,
              category: treatment.category,
              duration: treatment.duration,
              description: treatment.description
            });
          }
          data.appointments.push(appointment);
          await saveData();
        }
      } else {
        if (!data.services.some((service) => service.id === treatment.id)) {
          data.services.push({
            id: treatment.id,
            name: treatment.name,
            category: treatment.category,
            duration: treatment.duration,
            description: treatment.description
          });
        }
        data.appointments.push(appointment);
        await saveData();
      }
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Appointment request sent to the clinic.");
    }
    if (type === "appointment-doctor") {
      if (!["admin", "secretary"].includes(currentUser.role)) return notify("Only clinic staff can assign a doctor.");
      const appointment = data.appointments.find((item) => item.id === form.dataset.id);
      const doctor = data.users.find((item) => item.id === values.doctorId && item.role === "doctor" && item.active !== false);
      if (!appointment || appointment.status === "cancelled") return notify("Reschedule the appointment before assigning a doctor.");
      if (!doctor) return notify("Choose an active doctor.");
      if (appointment.doctorId && appointment.doctorId !== doctor.id) return notify("This appointment already has an assigned doctor.");
      if (serverAuthMode) {
        const result = await apiRequest(`/api/appointments/${encodeURIComponent(appointment.id)}/doctor`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ doctorId: doctor.id })
        });
        applyServerState(result);
        cacheOnlineState();
      } else {
        appointment.doctorId = doctor.id;
        try {
          await saveData();
        } catch (error) {
          appointment.doctorId = "";
          throw error;
        }
      }
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify(`${fullName(doctor)} assigned for aftercare.`);
    }
    if (type === "change-password") {
      if (serverAuthMode) {
        const result = await apiRequest("/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(values)
        });
        if (result.version !== undefined) databaseVersion = result.version;
        form.reset();
        cacheOnlineState();
        return notify("Your password has been changed.");
      }
      if (currentUser.passwordHash !== await hashPassword(values.currentPassword)) {
        return notify("Your current password is incorrect.");
      }
      if (values.newPassword.length < 8) return notify("Your new password must be at least 8 characters.");
      if (values.newPassword !== values.confirmPassword) return notify("The new passwords do not match.");
      const previousPasswordHash = currentUser.passwordHash;
      currentUser.passwordHash = await hashPassword(values.newPassword);
      try {
        await saveData();
      } catch (error) {
        currentUser.passwordHash = previousPasswordHash;
        throw error;
      }
      form.reset();
      return notify("Your password has been changed.");
    }
    if (type === "profile") {
      const email = values.email.trim().toLowerCase();
      if (!validEmail(email)) return notify("Enter a valid email address.");
      if (data.users.some((user) => user.id !== currentUser.id && user.email === email)) return notify("That email address is already associated with another account.");
      const birthDate = String(values.birthDate || "").trim();
      if (birthDate && (!isValidDateOnly(birthDate) || birthDate > dateInput(0))) {
        return notify("Enter a valid date of birth that is not in the future.");
      }
      const file = values.profilePhoto && values.profilePhoto.name ? values.profilePhoto : null;
      let profilePhoto;
      let profilePhotoId;
      if (file) {
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        const mimeType = IMAGE_TYPES[extension];
        if (!mimeType || file.type && file.type !== mimeType) return notify("Use a JPG, JPEG, PNG, or WEBP image.");
        if (file.size > MAX_IMAGE_SIZE) return notify("Choose an image smaller than 3 MB.");
        profilePhoto = photoForSlot(`profile-${currentUser.id}`);
        profilePhotoId = profilePhoto ? profilePhoto.id : uniqueId("profile");
        try {
          await putMediaBlob(profilePhotoId, file, file.name, `profile-${currentUser.id}`);
        } catch (error) {
          console.error("Unable to save profile photo.", error);
          return notify(`Profile photo could not be saved: ${error.message}`);
        }
        if (!profilePhoto) {
          profilePhoto = { id: profilePhotoId, slot: `profile-${currentUser.id}` };
          data.photos.push(profilePhoto);
        }
        Object.assign(profilePhoto, { fileName: file.name, mimeType, size: file.size, updatedAt: new Date().toISOString() });
        if (imageUrls[profilePhotoId]) URL.revokeObjectURL(imageUrls[profilePhotoId]);
        imageUrls[profilePhotoId] = URL.createObjectURL(file);
      }
      const changes = {
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        email,
        phone: values.phone.trim(),
        birthDate
      };
      const storedUser = data.users.find((user) => user.id === currentUser.id);
      const previousUser = storedUser ? { ...storedUser } : null;
      const previousCurrentUser = { ...currentUser };
      Object.assign(currentUser, changes);
      if (storedUser && storedUser !== currentUser) Object.assign(storedUser, changes);
      try {
        await saveData();
      } catch (error) {
        Object.assign(currentUser, previousCurrentUser);
        if (storedUser && previousUser) Object.assign(storedUser, previousUser);
        throw error;
      }
      if (form.dataset.previewUrl) URL.revokeObjectURL(form.dataset.previewUrl);
      render();
      return notify(file ? "Your profile and photo have been updated." : "Your profile has been updated.");
    }
    if (type === "reschedule") {
      const item = data.appointments.find((appointment) => appointment.id === form.dataset.id);
      if (!item || !values.date || values.date < dateInput(0)) return notify("Choose a valid appointment date.");
      item.date = values.date;
      item.time = values.time;
      item.status = "pending";
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("New time saved; awaiting confirmation.");
    }
    if (type === "service") {
      data.services.push({ id: uniqueId("svc"), name: values.name.trim(), category: values.category, duration: Number(values.duration), description: values.description.trim() });
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Treatment added.");
    }
    if (type === "add-treatment") {
      if (!["admin", "doctor"].includes(currentUser.role)) return notify("Only administrators and doctors can add treatments.");
      const categoryIndex = Number(values.categoryIndex);
      const category = Number.isInteger(categoryIndex) ? data.homepageTreatments[categoryIndex] : null;
      const name = String(values.name || "").trim();
      const description = String(values.description || "").trim();
      if (!category || !name) return notify("Enter a treatment name and choose a valid category.");
      if (data.homepageTreatments.some((item) =>
        normalizeTreatmentOffers(item.offers).some((offer) => offer.name.toLowerCase() === name.toLowerCase())
      )) return notify("A treatment with that name already exists.");
      const previousOffers = normalizeTreatmentOffers(category.offers);
      category.offers = [...previousOffers, { name, description }];
      try {
        await saveData();
      } catch (error) {
        category.offers = previousOffers;
        throw error;
      }
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Treatment added.");
    }
    if (type === "treatment-category") {
      const index = Number(form.dataset.index);
      if (!data.homepageTreatments[index]) return notify("Treatment category not found.");
      data.homepageTreatments[index].title = values.title.trim();
      data.homepageTreatments[index].description = values.description.trim();
      data.homepageTreatments[index].offers = normalizeTreatmentOffers((values.offers || "").split("\n").map((offer) => offer.trim()).filter(Boolean));
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Treatment category updated.");
    }
    if (type === "availability") {
      const leaveDates = JSON.parse(values.leaveDates || "[]");
      if (!Array.isArray(leaveDates) || leaveDates.some((date) => !isValidDateOnly(date))) {
        return notify("Choose valid leave dates.");
      }
      data.availability[currentUser.id] = {
        leaveDates: [...new Set(leaveDates)].sort(),
        schedule: values.schedule.trim()
      };
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Your leave dates have been updated.");
    }
    if (type === "clinic-schedule") {
      data.clinicSchedule = {
        open: values.open === "automatic",
        hours: "Monday – Friday, 9:00 AM – 5:00 PM"
      };
      data.clinicInfo.hours = data.clinicSchedule.hours;
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Clinic schedule updated.");
    }
    if (type === "clinic") {
      data.clinicInfo = Object.assign({}, data.clinicInfo, {
        heroTitle: values.heroTitle.trim(),
        heroIntro: values.heroIntro.trim(),
        aboutTitle: values.aboutTitle.trim(),
        aboutParagraph1: values.aboutParagraph1.trim(),
        aboutParagraph2: values.aboutParagraph2.trim(),
        treatmentsTitle: values.treatmentsTitle.trim(),
        treatmentsIntro: values.treatmentsIntro.trim(),
        doctorsTitle: values.doctorsTitle.trim(),
        doctorsIntro: values.doctorsIntro.trim(),
        quote: values.quote.trim(),
        contactTitle: values.contactTitle.trim(),
        contactIntro: values.contactIntro.trim(),
        hours: values.hours.trim(),
        phone: values.phone.trim(),
        email: values.email.trim(),
        address: values.address.trim()
      });
      data.homepageTreatments = data.homepageTreatments.map((treatment, index) => Object.assign({}, treatment, {
        title: values[`treatmentTitle${index}`].trim(),
        description: values[`treatmentDescription${index}`].trim(),
        offers: normalizeTreatmentOffers((values[`treatmentOffers${index}`] || "").split("\n").map((offer) => offer.trim()).filter(Boolean))
      }));
      await saveData();
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Website details updated.");
    }
    if (type === "photo") {
      const file = values.image && values.image.name ? values.image : null;
      const slot = String(values.slot || "");
      if (!websiteImageSlots().some((item) => item.key === slot)) return notify("Choose a valid website area for this photo.");
      const existing = form.dataset.id
        ? data.photos.find((photo) => photo.id === form.dataset.id && photo.slot === slot)
        : slot === "gallery" ? null : photoForSlot(slot);
      if (!existing && !file) return notify("Choose an image before publishing.");
      if (file) {
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        const mimeType = IMAGE_TYPES[extension];
        if (!mimeType || file.type && file.type !== mimeType) return notify("Use a JPG, JPEG, PNG, or WEBP image.");
        if (file.size > MAX_IMAGE_SIZE) return notify("Choose an image smaller than 3 MB.");
        const photoId = existing ? existing.id : uniqueId("photo");
        try {
          await putMediaBlob(photoId, file, file.name, slot);
        } catch (error) {
          console.error("Unable to save website photo.", error);
          return notify(`Photo could not be saved: ${error.message}`);
        }
        if (imageUrls[photoId]) URL.revokeObjectURL(imageUrls[photoId]);
        imageUrls[photoId] = URL.createObjectURL(file);
        const photo = existing || { id: photoId, slot };
        Object.assign(photo, { fileName: file.name, mimeType, size: file.size, updatedAt: new Date().toISOString() });
        if (!existing) data.photos.push(photo);
        photo.caption = values.caption.trim();
      } else {
        existing.caption = values.caption.trim();
      }
      await saveData();
      const previewUrl = form.dataset.previewUrl;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      form.closest(".modal-backdrop")?.remove();
      render();
      return notify("Website photo published.");
    }
  }

  async function removeWebsitePhoto(id) {
    const photo = data.photos.find((item) => item.id === id);
    if (!photo) return notify("Website photo not found.");
    try {
      await deleteMediaBlob(id, photo.slot);
    } catch (error) {
      console.error("Unable to delete website photo.", error);
      return notify(`Photo could not be deleted: ${error.message}`);
    }
    data.photos = data.photos.filter((item) => item.id !== id);
    if (imageUrls[id]) {
      URL.revokeObjectURL(imageUrls[id]);
      delete imageUrls[id];
    }
    await saveData();
    render();
    notify("Website photo deleted.");
  }

  async function removeDoctor(id) {
    if (currentUser?.role !== "admin") return notify("Only an administrator can delete doctors.");
    const doctor = data.users.find((user) => user.id === id && user.role === "doctor");
    if (!doctor) return notify("Doctor account not found.");
    if (data.appointments.some((appointment) => appointment.doctorId === id)) return notify("This doctor has appointment history. Deactivate the account to preserve those records.");
    const photo = photoForSlot(`doctor-${id}`);
    if (photo) {
      try {
        await deleteMediaBlob(photo.id, photo.slot);
      } catch (error) {
        console.error("Unable to delete doctor profile photo.", error);
        return notify(`Doctor photo could not be deleted: ${error.message}`);
      }
      data.photos = data.photos.filter((item) => item.id !== photo.id);
      if (imageUrls[photo.id]) {
        URL.revokeObjectURL(imageUrls[photo.id]);
        delete imageUrls[photo.id];
      }
    }
    data.users = data.users.filter((user) => user.id !== id);
    await saveData();
    render();
    notify(`${fullName(doctor)} has been deleted.`);
  }

  async function setAppointmentStatus(id, status) {
    if (!["pending", "confirmed", "completed", "cancelled"].includes(status)) return;
    const item = data.appointments.find((appointment) => appointment.id === id);
    if (!item) return notify("Appointment not found.");
    if (currentUser.role === "patient" && (item.patientId !== currentUser.id || status !== "cancelled")) return notify("You do not have permission to change this appointment.");
    if (currentUser.role === "doctor" && (item.doctorId !== currentUser.id
      || !(item.status === "pending" && ["confirmed", "cancelled"].includes(status)
        || item.status === "confirmed" && ["completed", "cancelled"].includes(status)))) {
      return notify("You can only confirm, complete, or cancel appointments assigned to you.");
    }
    if (["admin", "secretary"].includes(currentUser.role) && !["confirmed", "completed", "cancelled"].includes(status)) return notify("You do not have permission to make that change.");
    const previousStatus = item.status;
    if (serverAuthMode && navigator.onLine) {
      try {
        const result = await apiRequest(`/api/appointments/${encodeURIComponent(id)}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status })
        });
        const hasQueuedChanges = Boolean(readOfflineQueue());
        if (hasQueuedChanges) {
          const updated = result.data.appointments.find((appointment) => appointment.id === id);
          if (!updated) throw new Error("The updated appointment was not returned by the server.");
          item.status = updated.status;
          databaseVersion = result.version;
          offlineMode = false;
          await syncOfflineChanges();
        } else {
          applyServerState(result);
          offlineMode = false;
          cacheOnlineState();
        }
        render();
        notify(`Appointment ${status}.`);
        return;
      } catch (error) {
        if (!isTemporaryNetworkError(error) || offlineConflict) throw error;
      }
    }
    if (offlineConflict) {
      return notify("Resolve the saved offline changes before making appointment changes while offline.");
    }
    item.status = status;
    try {
      await saveData();
    } catch (error) {
      item.status = previousStatus;
      throw error;
    }
    render();
    notify(`Appointment ${status}.`);
  }

  async function handleAction(button) {
    const action = button.dataset.action;
    const actionMenu = button.closest(".action-menu");
    if (actionMenu && action !== "toggle-action-menu") {
      actionMenu.classList.remove("open");
      actionMenu.querySelector(".action-menu-trigger")?.setAttribute("aria-expanded", "false");
    }
    if (action === "dismiss-toast") {
      clearTimeout(toastTimer);
      document.getElementById("toast")?.classList.remove("show");
      return;
    } else if (action === "add-leave-date" || action === "remove-leave-date") {
      const form = button.closest('form[data-form="availability"]');
      if (!form) return;
      const dates = selectedLeaveDates(form);
      if (action === "add-leave-date") {
        const input = form.querySelector('input[name="leaveDateInput"]');
        if (!(input instanceof HTMLInputElement) || !isValidDateOnly(input.value) || input.value < dateInput(0)) {
          return notify("Choose a valid date today or later.");
        }
        if (dates.includes(input.value)) return notify("That leave date is already added.");
        dates.push(input.value);
        dates.sort();
        updateLeaveDateList(form, dates);
        input.value = "";
      } else {
        updateLeaveDateList(form, dates.filter((date) => date !== button.dataset.date));
      }
      return;
    } else if (action === "dismiss-offline-banner") {
      offlineBannerDismissed = true;
      render();
      return;
    } else if (action === "download-offline") {
      const queued = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!queued) return notify("No offline backup is available.");
      const url = URL.createObjectURL(new Blob([queued], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "mune-clinic-offline-changes.json";
      link.click();
      URL.revokeObjectURL(url);
      return notify("Offline backup downloaded to this device.");
    } else if (action === "home") {
      if (serverAuthMode && !offlineMode) await apiRequest("/api/auth/logout", { method: "POST" });
      localStorage.removeItem(SESSION_KEY);
      currentUser = null;
      if (serverAuthMode) cacheOnlineState();
      render();
      window.scrollTo(0, 0);
    } else if (action === "auth") showAuth(button.dataset.mode);
    else if (action === "toggle-password") {
    const input = document.getElementById(button.getAttribute("aria-controls"));
    if (!(input instanceof HTMLInputElement)) return;
    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    button.setAttribute("aria-pressed", String(showPassword));
    button.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    }
    else if (action === "toggle-action-menu") {
      if (!actionMenu) return;
      const willOpen = !actionMenu.classList.contains("open");
      actionMenu.classList.toggle("open", willOpen);
      button.setAttribute("aria-expanded", String(willOpen));
    } else if (action === "menu") document.getElementById("site-nav")?.classList.toggle("open");
    else if (action === "portal-menu") {
      document.getElementById("sidebar")?.classList.toggle("open");
      document.getElementById("mobile-overlay")?.classList.toggle("show");
    } else if (action === "close-menu") {
      document.getElementById("sidebar")?.classList.remove("open");
      document.getElementById("mobile-overlay")?.classList.remove("show");
    } else if (action === "logout") {
      if (serverAuthMode && !offlineMode) await apiRequest("/api/auth/logout", { method: "POST" });
      localStorage.removeItem(SESSION_KEY);
      currentUser = null;
      aftercareAssignments = null;
      aftercareCases = [];
      aftercareMessages = [];
      activeAftercarePair = null;
      if (serverAuthMode) cacheOnlineState();
      activeSection = "overview";
      render();
      notify("You’ve signed out.");
    } else if (action === "navigate") {
      if (button.dataset.section === "aftercare") {
        await refreshAftercare();
        const pair = aftercarePairs()[0];
        if (pair) {
          await openAftercareConversation(pair.patientId, pair.doctorId);
          return;
        }
      }
      activeSection = button.dataset.section;
      render();
    } else if (action === "select-aftercare") {
      await openAftercareConversation(button.dataset.patientId, button.dataset.doctorId);
    } else if (action === "book") {
      if (!currentUser) return showAuth("register");
      showBookModal();
    } else if (action === "book-service") {
      if (!currentUser) return showAuth("register");
      showBookModal({ serviceName: button.dataset.name });
    } else if (action === "treatment-details") {
      showTreatmentDetails(button.dataset.index);
    } else if (action === "add-treatment") {
      showAddTreatmentModal();
    } else if (action === "toggle-treatment-description") {
      const item = button.closest(".treatment-accordion-item");
      const willOpen = !item.classList.contains("open");
      item.classList.toggle("open", willOpen);
      button.setAttribute("aria-expanded", String(willOpen));
    } else if (action === "edit-treatment-category") {
      showTreatmentCategoryModal(button.dataset.index);
    } else if (action === "book-doctor") {
      if (!currentUser) return showAuth("register");
      showBookModal({ doctorId: button.dataset.id });
    } else if (action === "close-modal") {
      const element = button.closest(".modal-backdrop");
      if (element) closeModal(element);
    }
    else if (action === "filter-appointments") {
      appointmentFilter = button.dataset.filter;
      render();
    } else if (action === "status") await setAppointmentStatus(button.dataset.id, button.dataset.status);
    else if (action === "reschedule") showReschedule(button.dataset.id);
    else if (action === "assign-doctor") showAppointmentDoctorModal(button.dataset.id);
    else if (action === "add-staff") showStaffModal();
    else if (action === "add-doctor") showStaffModal("doctor");
    else if (action === "edit-doctor") showDoctorModal(button.dataset.id);
    else if (action === "doctor-profile") showDoctorProfile(button.dataset.id);
    else if (action === "delete-doctor") {
      const doctor = data.users.find((user) => user.id === button.dataset.id && user.role === "doctor");
      if (doctor && window.confirm(`Delete ${fullName(doctor)}? This cannot be undone.`)) {
        removeDoctor(button.dataset.id).catch((error) => {
          console.error("Unable to delete doctor.", error);
          notify("Doctor could not be deleted. Please try again.");
        });
      }
    }
    else if (action === "add-patient") showPatientModal();
    else if (action === "patient-record") showPatientRecord(button.dataset.id);
    else if (action === "toggle-user") {
      const user = data.users.find((item) => item.id === button.dataset.id);
      if (!user || user.role === "admin" && data.users.filter((item) => item.role === "admin" && item.active !== false).length <= 1 && user.active !== false) return notify("At least one administrator must remain active.");
      user.active = user.active === false;
      await saveData();
      render();
      notify(`${fullName(user)}’s access ${user.active ? "restored" : "deactivated"}.`);
    } else if (action === "add-service") modal("Add a treatment", `<form class="form-stack" data-form="service"><label class="field">Treatment name<input name="name" required /></label><label class="field">Category<select name="category"><option>Surgical</option><option>Aesthetic</option><option>Consultation</option></select></label><label class="field">Appointment duration (minutes)<input type="number" name="duration" min="15" max="360" value="60" required /></label><label class="field">Description<textarea name="description" required></textarea></label><div class="modal-footer"><button class="button button-dark" type="submit">Add treatment</button></div></form>`);
    else if (action === "delete-service") {
      if (data.appointments.some((item) => item.serviceId === button.dataset.id)) return notify("This treatment is linked to an appointment and cannot be removed.");
      data.services = data.services.filter((item) => item.id !== button.dataset.id);
      await saveData();
      render();
      notify("Treatment removed.");
    } else if (action === "availability") showAvailabilityModal();
    else if (action === "clinic-hours") modal("Edit clinic schedule", `<form class="form-stack" data-form="clinic-schedule"><label class="field">Clinic status<select name="open"><option value="automatic" ${data.clinicSchedule.open ? "selected" : ""}>Automatic · Monday–Friday, 9:00 AM–5:00 PM</option><option value="closed" ${data.clinicSchedule.open ? "" : "selected"}>Closed manually</option></select></label><p class="user-notice">Outside the scheduled days or hours, the clinic status automatically changes to closed.</p><div class="modal-footer"><button class="button button-dark" type="submit">Save clinic schedule</button></div></form>`);
    else if (action === "edit-clinic") showWebsiteContentModal();
    else if (action === "edit-photo") showPhotoModal(button.dataset.slot, button.dataset.id);
    else if (action === "delete-photo") removeWebsitePhoto(button.dataset.id).catch((error) => {
      console.error("Unable to remove clinic photo.", error);
      notify("Photo could not be deleted. Please try again.");
    });
    else if (action === "resolve-enquiry") {
      const inquiry = data.contactInquiries.find((item) => item.id === button.dataset.id);
      if (!inquiry) return notify("Enquiry not found.");
      inquiry.status = "resolved";
      await saveData();
      render();
      notify("Enquiry marked as resolved.");
    }
    else if (action === "notifications") {
      try {
        await refreshNotifications();
      } catch (error) {
        if (!isTemporaryNetworkError(error)) throw error;
      }
      markNotificationsRead();
      render();
      const list = clinicUpdates() || `<div class="empty-state">You’re all caught up.</div>`;
      modal("Clinic updates", list);
    }
  }

  document.addEventListener("click", (event) => {
    document.querySelectorAll(".action-menu.open").forEach((menu) => {
      if (!menu.contains(event.target)) {
        menu.classList.remove("open");
        menu.querySelector(".action-menu-trigger")?.setAttribute("aria-expanded", "false");
      }
    });
    const button = event.target.closest("[data-action]");
    if (button) {
      event.preventDefault();
      handleAction(button).catch((error) => {
        console.error("Unable to complete this action.", error);
        notify(error.message || "We couldn’t complete that request. Please try again.");
      });
      return;
    }
    const anchor = event.target.closest('a[href^="#"]');
    if (anchor) document.getElementById("site-nav")?.classList.remove("open");
  });
  document.addEventListener("submit", (event) => {
    const form = event.target.closest("form[data-form]");
    if (!form) return;
    event.preventDefault();
    handleForm(form).catch((error) => {
      console.error("Unable to complete form action.", error);
      notify(error.message || "We couldn’t complete that request. Please try again.");
    });
  });
  setInterval(() => {
    if (currentUser && !document.querySelector(".modal-backdrop") && clinicIsOpen() !== lastRenderedClinicOpen) {
      render();
    }
  }, 30000);
  setInterval(() => {
    refreshNotifications().catch((error) => {
      if (!isTemporaryNetworkError(error)) console.error("Unable to refresh notifications.", error);
    });
    refreshAftercare().catch((error) => {
      if (!isTemporaryNetworkError(error)) console.error("Unable to refresh aftercare conversations.", error);
    });
  }, 30000);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || !(event.target instanceof HTMLInputElement)) return;
    const form = event.target.form;
    if (!form || form.dataset.form !== "doctor-edit") return;
    event.preventDefault();
    const fields = Array.from(form.querySelectorAll("input:not([type=hidden]), textarea, select, button[type=submit]"))
      .filter((field) => !field.disabled);
    const nextField = fields[fields.indexOf(event.target) + 1];
    if (nextField) nextField.focus();
  });
  document.addEventListener("input", (event) => {
    const doctorForm = event.target.closest('form[data-form="doctor-edit"]');
    if (doctorForm) doctorForm.dataset.dirty = "true";
    const input = event.target.closest("[data-search]");
    if (!input) return;
    const query = input.value.trim().toLowerCase();
    document.querySelectorAll("tr[data-searchable]").forEach((row) => {
      row.hidden = !row.dataset.searchable.includes(query);
    });
    window.addEventListener("online", () => {
      if (serverAuthMode) {
        offlineMode = false;
        syncOfflineChanges().catch((error) => {
          console.error("Unable to sync offline changes.", error);
          notify("Your offline changes are still saved on this device.");
        });
      }
    });
  });
  document.addEventListener("change", (event) => {
    const aftercareInput = event.target.closest("[data-aftercare-photo]");
    if (aftercareInput && aftercareInput.files && aftercareInput.files[0]) {
      const file = aftercareInput.files[0];
      const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
      const mimeType = IMAGE_TYPES[extension];
      if (!mimeType || file.type && file.type !== mimeType) {
        aftercareInput.value = "";
        return notify("Use a JPG, JPEG, PNG, or WEBP recovery photo.");
      }
      if (file.size > MAX_IMAGE_SIZE) {
        aftercareInput.value = "";
        return notify("Choose an image smaller than 3 MB.");
      }
      const fileName = aftercareInput.closest("form")?.querySelector("[data-aftercare-file-name]");
      if (fileName) fileName.textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`;
      return;
    }
    const profileInput = event.target.closest("[data-profile-photo]");
    if (profileInput && profileInput.files && profileInput.files[0]) {
      const file = profileInput.files[0];
      const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
      const mimeType = IMAGE_TYPES[extension];
      if (!mimeType || file.type && file.type !== mimeType) {
        profileInput.value = "";
        return notify("Use a JPG, JPEG, PNG, or WEBP image.");
      }
      if (file.size > MAX_IMAGE_SIZE) {
        profileInput.value = "";
        return notify("Choose an image smaller than 3 MB.");
      }
      const form = profileInput.form;
      const preview = document.getElementById("profile-photo-preview");
      if (!form || !preview) return;
      if (form.dataset.previewUrl) URL.revokeObjectURL(form.dataset.previewUrl);
      const url = URL.createObjectURL(file);
      form.dataset.previewUrl = url;
      preview.innerHTML = `<img src="${esc(url)}" alt="Profile photo preview" />`;
      return;
    }
    const input = event.target.closest("[data-photo-file]");
    if (!input || !input.files || !input.files[0]) return;
    const file = input.files[0];
    const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    const mimeType = IMAGE_TYPES[extension];
    if (!mimeType || file.type && file.type !== mimeType) {
      input.value = "";
      return notify("Use a JPG, JPEG, PNG, or WEBP image.");
    }
    if (file.size > MAX_IMAGE_SIZE) {
      input.value = "";
      return notify("Choose an image smaller than 3 MB.");
    }
    const form = input.closest("form");
    const preview = form && form.querySelector("#image-upload-preview");
    if (!form || !preview) return;
    if (form.dataset.previewUrl) URL.revokeObjectURL(form.dataset.previewUrl);
    const url = URL.createObjectURL(file);
    form.dataset.previewUrl = url;
    preview.innerHTML = `<img src="${esc(url)}" alt="Preview of ${esc(file.name)}" /><span class="image-preview-name">${esc(file.name)} · ${(file.size / 1024 / 1024).toFixed(1)} MB</span>`;
  });
  function updateHeaderOnScroll() {
    const header = document.querySelector(".site-header");
    if (!header) return;
    header.classList.toggle("header-scrolled", window.scrollY > 80);
  }
  window.addEventListener("scroll", updateHeaderOnScroll, { passive: true });
  render();
  updateHeaderOnScroll();
  initializeDatabase().catch((error) => {
    console.error("Unable to connect to the clinic database.", error);
    notify(`Clinic database unavailable: ${error.message}`);
  });
})();
