(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MuneOfflineMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PROFILE_FIELDS = ["firstName", "lastName", "email", "phone", "birthDate"];
  const PHOTO_FIELDS = ["id", "slot", "fileName", "mimeType", "size", "updatedAt"];
  const MISSING = Symbol("missing");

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

  function sameSnapshot(left, right) {
    return equalValue(left, right);
  }

  function equalValue(left, right) {
    if (left === right) return true;
    if (left === MISSING || right === MISSING || left === null || right === null) return false;
    if (Array.isArray(left) || Array.isArray(right)) {
      return Array.isArray(left) && Array.isArray(right)
        && left.length === right.length
        && left.every((item, index) => equalValue(item, right[index]));
    }
    if (typeof left !== "object" || typeof right !== "object") return false;
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key, index) => key === rightKeys[index] && equalValue(left[key], right[key]));
  }

  function cloneValue(value) {
    return value === MISSING ? MISSING : JSON.parse(JSON.stringify(value));
  }

  function plainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function objectOrMissing(value) {
    return value === MISSING || plainObject(value);
  }

  function setOwn(target, key, value) {
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: true,
      value,
      writable: true
    });
  }

  function arrayIdentity(item) {
    if (!plainObject(item)) return null;
    for (const field of ["id", "title", "name"]) {
      if (typeof item[field] === "string" && item[field]) return `${field}:${item[field]}`;
      if (typeof item[field] === "number") return `${field}:${item[field]}`;
    }
    return null;
  }

  function keyedArray(array) {
    const identities = array.map(arrayIdentity);
    return identities.every(Boolean) && new Set(identities).size === identities.length;
  }

  function arrayMap(array) {
    return new Map(array.map((item) => [arrayIdentity(item), item]));
  }

  function mergeKeyedArray(base, offline, online, path, conflicts) {
    const baseMap = arrayMap(base);
    const offlineMap = arrayMap(offline);
    const onlineMap = arrayMap(online);
    const identities = new Set([...baseMap.keys(), ...offlineMap.keys(), ...onlineMap.keys()]);
    const merged = new Map();
    for (const identity of identities) {
      const value = mergeValue(
        baseMap.has(identity) ? baseMap.get(identity) : MISSING,
        offlineMap.has(identity) ? offlineMap.get(identity) : MISSING,
        onlineMap.has(identity) ? onlineMap.get(identity) : MISSING,
        `${path}[${identity}]`,
        conflicts
      );
      if (value !== MISSING) merged.set(identity, value);
    }

    const identitiesOf = (array) => array.map(arrayIdentity);
    const baseOrder = identitiesOf(base);
    const offlineOrder = identitiesOf(offline);
    const onlineOrder = identitiesOf(online);
    const offlineReordered = !equalValue(baseOrder, offlineOrder);
    const preferredOrder = offlineReordered ? offlineOrder : onlineOrder;
    const finalOrder = [...preferredOrder, ...identities].filter((identity, index, list) =>
      merged.has(identity) && list.indexOf(identity) === index
    );
    return finalOrder.map((identity) => merged.get(identity));
  }

  function mergeValue(base, offline, online, path, conflicts) {
    if (equalValue(offline, base)) return cloneValue(online);
    if (equalValue(online, base) || equalValue(offline, online)) return cloneValue(offline);

    if (objectOrMissing(base) && objectOrMissing(offline) && objectOrMissing(online)
      && (base !== MISSING || offline !== MISSING || online !== MISSING)) {
      const baseObject = base === MISSING ? {} : base;
      const offlineObject = offline === MISSING ? {} : offline;
      const onlineObject = online === MISSING ? {} : online;
      if (base !== MISSING && (offline === MISSING || online === MISSING)) {
        conflicts.push(path);
        return cloneValue(offline);
      }
      const merged = {};
      const keys = new Set([...Object.keys(baseObject), ...Object.keys(offlineObject), ...Object.keys(onlineObject)]);
      for (const key of keys) {
        const value = mergeValue(
          Object.prototype.hasOwnProperty.call(baseObject, key) ? baseObject[key] : MISSING,
          Object.prototype.hasOwnProperty.call(offlineObject, key) ? offlineObject[key] : MISSING,
          Object.prototype.hasOwnProperty.call(onlineObject, key) ? onlineObject[key] : MISSING,
          path ? `${path}.${key}` : key,
          conflicts
        );
        if (value !== MISSING) setOwn(merged, key, value);
      }
      return merged;
    }

    if (Array.isArray(base) && Array.isArray(offline) && Array.isArray(online)
      && keyedArray(base) && keyedArray(offline) && keyedArray(online)) {
      return mergeKeyedArray(base, offline, online, path, conflicts);
    }

    conflicts.push(path);
    return cloneValue(offline);
  }

  function changedPhotoIds(baseData, offlineData, onlineData) {
    const photos = (data) => new Map((data.photos || []).map((photo) => [photo.id, photo]));
    const base = photos(baseData);
    const offline = photos(offlineData);
    const online = photos(onlineData);
    const ids = new Set();
    for (const id of new Set([...base.keys(), ...offline.keys()])) {
      const localPhoto = offline.get(id) || null;
      if (!samePhoto(localPhoto, base.get(id) || null)
        && localPhoto && !samePhoto(localPhoto, online.get(id) || null)) ids.add(id);
    }
    return [...ids];
  }

  function mergeOfflineChanges(baseData, offlineData, onlineData) {
    if (!plainObject(baseData) || !plainObject(offlineData) || !plainObject(onlineData)) {
      throw new Error("Cannot safely merge the saved offline changes.");
    }
    const conflicts = [];
    const data = mergeValue(baseData, offlineData, onlineData, "", conflicts);
    return {
      data,
      conflicts,
      mediaIdsToUpload: changedPhotoIds(baseData, offlineData, onlineData)
    };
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
        mergedUser[field] = offlineValue;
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
        if (offlinePhoto) {
          mergedPhotos.set(id, { ...offlinePhoto });
          uploadIds.add(id);
        } else {
          mergedPhotos.delete(id);
        }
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
    mergeOfflineChanges,
    mergeProfileChanges,
    sameSnapshot
  };
});
