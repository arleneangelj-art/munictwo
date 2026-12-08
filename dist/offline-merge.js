(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MuneOfflineMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PROFILE_FIELDS = ["firstName", "lastName", "email", "phone", "birthDate"];
  const PHOTO_FIELDS = ["id", "slot", "fileName", "mimeType", "size", "updatedAt"];

  function sameValue(left, right) {
    return left === right;
  }

  function samePhoto(left, right) {
    if (!left || !right) return left === right;
    return PHOTO_FIELDS.every((field) => left[field] === right[field]);
  }

  function profileIndependentState(data, userId) {
    const snapshot = JSON.parse(JSON.stringify(data));
    snapshot.users = snapshot.users.map((user) => {
      if (user.id !== userId) return user;
      const copy = { ...user };
      for (const field of PROFILE_FIELDS) delete copy[field];
      return copy;
    });
    snapshot.photos = snapshot.photos.filter((photo) => photo.slot !== `profile-${userId}`);
    return snapshot;
  }

  function fingerprint(value) {
    const text = JSON.stringify(value);
    let first = 2166136261;
    let second = 2246822519;
    for (let index = 0; index < text.length; index += 1) {
      const character = text.charCodeAt(index);
      first = Math.imul(first ^ character, 16777619);
      second = Math.imul(second ^ character, 3266489917);
    }
    return `${text.length}:${(first >>> 0).toString(16)}:${(second >>> 0).toString(16)}`;
  }

  function captureProfileBaseline(data, userId) {
    const user = Array.isArray(data && data.users) && data.users.find((item) => item.id === userId);
    if (!user || !Array.isArray(data.photos)) return null;
    const profile = { id: user.id };
    for (const field of PROFILE_FIELDS) profile[field] = user[field];
    return {
      user: profile,
      photos: data.photos.filter((photo) => photo.slot === `profile-${userId}`).map((photo) => ({ ...photo })),
      otherStateFingerprint: fingerprint(profileIndependentState(data, userId))
    };
  }

  function hasOfflineProfileChanges(queuedData, baseProfile, userId) {
    const queuedUser = Array.isArray(queuedData && queuedData.users)
      && queuedData.users.find((item) => item.id === userId);
    if (!queuedUser || !baseProfile || !baseProfile.user || !Array.isArray(baseProfile.photos)) return false;
    if (PROFILE_FIELDS.some((field) => queuedUser[field] !== baseProfile.user[field])) return true;
    const basePhotos = new Map(baseProfile.photos.map((photo) => [photo.id, photo]));
    const queuedPhotos = new Map((queuedData.photos || [])
      .filter((photo) => photo.slot === `profile-${userId}`).map((photo) => [photo.id, photo]));
    const ids = new Set([...basePhotos.keys(), ...queuedPhotos.keys()]);
    return [...ids].some((id) => !samePhoto(basePhotos.get(id) || null, queuedPhotos.get(id) || null));
  }

  function hasOtherOfflineChanges(queuedData, baseProfile, userId) {
    if (!baseProfile || !baseProfile.otherStateFingerprint) return true;
    return fingerprint(profileIndependentState(queuedData, userId)) !== baseProfile.otherStateFingerprint;
  }

  function mergeProfileChanges(latestData, queuedData, baseProfile, userId) {
    const offlineUser = Array.isArray(queuedData.users) && queuedData.users.find((item) => item.id === userId);
    const latestUser = Array.isArray(latestData.users) && latestData.users.find((item) => item.id === userId);
    if (!offlineUser || !latestUser || !baseProfile || !baseProfile.user || !Array.isArray(baseProfile.photos)) {
      throw new Error("Cannot safely merge the saved offline profile changes.");
    }

    const mergedData = JSON.parse(JSON.stringify(queuedData));
    const mergedUser = mergedData.users.find((item) => item.id === userId);
    const conflicts = [];
    for (const field of PROFILE_FIELDS) {
      const baseValue = baseProfile.user[field];
      const offlineValue = offlineUser[field];
      const onlineValue = latestUser[field];
      if (sameValue(offlineValue, baseValue)) {
        mergedUser[field] = onlineValue;
        continue;
      }
      if (sameValue(onlineValue, baseValue) || sameValue(onlineValue, offlineValue)) {
        mergedUser[field] = offlineValue;
      } else {
        mergedUser[field] = onlineValue;
        conflicts.push(field);
      }
    }

    const slot = `profile-${userId}`;
    const basePhotos = new Map(baseProfile.photos.map((photo) => [photo.id, photo]));
    const offlinePhotos = new Map((queuedData.photos || [])
      .filter((photo) => photo.slot === slot).map((photo) => [photo.id, photo]));
    const latestPhotos = (latestData.photos || []).filter((photo) => photo.slot === slot);
    const mergedPhotos = new Map(latestPhotos.map((photo) => [photo.id, { ...photo }]));
    const uploadIds = new Set();
    const photoIds = new Set([...basePhotos.keys(), ...offlinePhotos.keys()]);

    for (const id of photoIds) {
      const basePhoto = basePhotos.get(id) || null;
      const offlinePhoto = offlinePhotos.get(id) || null;
      const onlinePhoto = mergedPhotos.get(id) || null;
      if (samePhoto(offlinePhoto, basePhoto)) continue;
      if (samePhoto(onlinePhoto, basePhoto) || samePhoto(onlinePhoto, offlinePhoto)) {
        if (offlinePhoto) {
          mergedPhotos.set(id, { ...offlinePhoto });
          if (!samePhoto(onlinePhoto, offlinePhoto)) uploadIds.add(id);
        } else {
          mergedPhotos.delete(id);
        }
      } else {
        conflicts.push(`photo:${id}`);
      }
    }

    mergedData.photos = [
      ...(latestData.photos || []).filter((photo) => photo.slot !== slot),
      ...mergedPhotos.values()
    ];
    return { data: mergedData, mediaIdsToUpload: [...uploadIds], conflicts };
  }

  function applyProfileChanges(latestData, profileData, userId) {
    const mergedData = JSON.parse(JSON.stringify(latestData));
    const latestUser = mergedData.users.find((item) => item.id === userId);
    const profileUser = profileData.users.find((item) => item.id === userId);
    if (!latestUser || !profileUser) throw new Error("Cannot safely apply the offline profile changes.");
    for (const field of PROFILE_FIELDS) latestUser[field] = profileUser[field];
    const slot = `profile-${userId}`;
    mergedData.photos = [
      ...mergedData.photos.filter((photo) => photo.slot !== slot),
      ...profileData.photos.filter((photo) => photo.slot === slot)
    ];
    return mergedData;
  }

  return {
    applyProfileChanges,
    captureProfileBaseline,
    hasOfflineProfileChanges,
    hasOtherOfflineChanges,
    mergeProfileChanges
  };
});
