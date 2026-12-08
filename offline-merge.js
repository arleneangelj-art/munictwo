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

  function capturePatientProfile(data, userId) {
    const user = Array.isArray(data && data.users) && data.users.find((item) => item.id === userId);
    if (!user || !Array.isArray(data.photos)) return null;
    const profile = { id: user.id };
    for (const field of PROFILE_FIELDS) profile[field] = user[field];
    return {
      user: profile,
      photos: data.photos.filter((photo) => photo.slot === `profile-${userId}`).map((photo) => ({ ...photo }))
    };
  }

  function mergePatientProfile(latestData, queuedData, baseProfile, userId) {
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
      if (sameValue(offlineValue, baseValue)) continue;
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

  return { capturePatientProfile, mergePatientProfile };
});
