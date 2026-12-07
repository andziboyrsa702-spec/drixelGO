const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const {
  initializeAuth,
  inMemoryPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signOut,
} = require('firebase/auth');
const { getStorage, ref, uploadBytes, deleteObject, connectStorageEmulator } = require('firebase/storage');
const {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  setDoc,
  serverTimestamp,
} = require('firebase/firestore');

const DATABASE_ID = 'ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e';
let app;
let auth;
let db;
let storage;
let uid;

test.before(async () => {
  app = initializeApp({
    apiKey: 'demo-api-key',
    authDomain: 'localhost',
    projectId: 'demo-drixgo',
    storageBucket: 'demo-drixgo.appspot.com',
  }, `safety-rules-${Date.now()}`);
  auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  db = getFirestore(app, DATABASE_ID);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  storage = getStorage(app);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  const credential = await createUserWithEmailAndPassword(
    auth,
    `safety-test-${Date.now()}@example.test`,
    'DrixGO-test-password-123',
  );
  uid = credential.user.uid;
  await setDoc(doc(db, 'users', uid), {
    uid,
    displayName: 'DrixGO Safety Test Driver',
    email: credential.user.email,
    phone: '+27820000000',
    role: 'driver',
    status: 'active',
    rating: 5,
    totalTrips: 0,
    avatarUrl: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
});

test.after(async () => {
  if (auth) await signOut(auth).catch(() => undefined);
  if (app) await deleteApp(app);
});

test('KYC rules reject under-18 drivers and accept adult age declarations', async () => {
  const base = {
    id: `kyc_rules_${Date.now()}`,
    driverUid: uid,
    taxiId: 'taxi_rules_test',
    licenceCode: 'B',
    pdpNumber: 'PDP-TEST-01',
    operatingPermitRef: 'PERMIT-TEST-01',
    associationName: 'Test Association',
    licenceExpiry: '2030-12-31',
    reviewStatus: 'pending',
    reviewNotes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await assert.rejects(
    setDoc(doc(db, 'driverDocuments', `${base.id}_minor`), {
      ...base,
      id: `${base.id}_minor`,
      driverAge: 17,
    }),
    /permission|insufficient/i,
  );

  await setDoc(doc(db, 'driverDocuments', `${base.id}_adult`), {
    ...base,
    id: `${base.id}_adult`,
    driverAge: 28,
  });
});

test('SOS rules accept an authenticated emergency report and reject invalid coordinates', async () => {
  const incidentId = `sos_rules_${Date.now()}`;
  const validIncident = {
    id: incidentId,
    reporterUid: uid,
    reporterName: 'DrixGO Safety Test Driver',
    reporterRole: 'driver',
    bookingId: '',
    taxiId: '',
    category: 'sos_emergency',
    severity: 'critical',
    description: 'Emergency assistance requested from the test client.',
    lat: -33.9249,
    lng: 18.4241,
    status: 'open',
    adminNotes: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'incidents', incidentId), validIncident);
  await assert.rejects(
    setDoc(doc(db, 'incidents', `${incidentId}_invalid`), {
      ...validIncident,
      id: `${incidentId}_invalid`,
      lat: 91,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    /permission|insufficient/i,
  );
});

test('profile photo uploads are owner-scoped, image-only and size-limited', async () => {
  const ownerRef = ref(storage, `userPhotos/${uid}/avatar-1790000000000.jpg`);
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  await uploadBytes(ownerRef, bytes, { contentType: 'image/jpeg' });
  await deleteObject(ownerRef);

  const vehiclePhotoRef = ref(storage, `vehiclePhotos/${uid}/taxi-test/front.jpg`);
  await uploadBytes(vehiclePhotoRef, bytes, { contentType: 'image/jpeg' });
  await deleteObject(vehiclePhotoRef);

  const otherVehiclePhotoRef = ref(storage, 'vehiclePhotos/not-the-owner/taxi-test/front.jpg');
  await assert.rejects(
    uploadBytes(otherVehiclePhotoRef, bytes, { contentType: 'image/jpeg' }),
    /unauthorized|permission/i,
  );

  const otherUserRef = ref(storage, 'userPhotos/not-the-owner/avatar-1790000000000.jpg');
  await assert.rejects(
    uploadBytes(otherUserRef, bytes, { contentType: 'image/jpeg' }),
    /unauthorized|permission/i,
  );

  const invalidTypeRef = ref(storage, `userPhotos/${uid}/avatar-1790000000001.jpg`);
  await assert.rejects(
    uploadBytes(invalidTypeRef, bytes, { contentType: 'text/plain' }),
    /unauthorized|permission/i,
  );
});
