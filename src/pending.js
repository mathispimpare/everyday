function openDatabase() {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open('everyday-pending', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('capture');
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Cache local bloqué par une autre fenêtre.'));
    };
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

async function transact(mode, action) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('capture', mode);
      const store = transaction.objectStore('capture');
      const request = store.get('pending');
      let result;
      request.onsuccess = () => { result = action(store, request.result); };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(transaction.error ?? new Error('Cache local indisponible.'));
    });
  } finally {
    db.close();
  }
}

// Store bytes explicitly. Some WebKit storage configurations reject Blob/File
// values even when IndexedDB transactions and ArrayBuffer values are available.
export async function pendingRecord(file) {
  return {
    bytes: await file.arrayBuffer(),
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
  };
}

export function pendingFile(record) {
  if (!record || record instanceof File) return record;
  const { bytes, name, type, lastModified } = record;
  return new File([bytes], name, { type, lastModified });
}

export async function loadPending() {
  return pendingFile(await transact('readonly', (_, current) => current));
}

export async function savePending(file) {
  const record = await pendingRecord(file);
  return transact('readwrite', (store, current) => {
    if (current) return false;
    store.put(record, 'pending');
    return true;
  });
}

export async function removePending(file) {
  const remaining = await transact('readwrite', (store, current) => {
    if (current?.name !== file.name) return current;
    store.delete('pending');
  });
  return pendingFile(remaining);
}
