const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const DATABASE_ID = 'ai-studio-0939ff8a-29b5-4835-a5c3-6efdd9b87a6e';
let app;
let db;
let taxiRef;

test.before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'Run this test inside the Firestore emulator.');
  app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-drixgo' }, `seat-race-${Date.now()}`);
  db = getFirestore(app, DATABASE_ID);
  taxiRef = db.collection('taxis').doc(`seat_race_${Date.now()}`);
  await taxiRef.set({
    id: taxiRef.id,
    capacity: 4,
    occupiedSeats: 0,
    reservedSeats: 0,
    availableSeats: 4,
    acceptingRequests: true,
  });
});

test.after(async () => {
  if (taxiRef) await taxiRef.delete().catch(() => undefined);
  if (app) await deleteApp(app);
});

test('concurrent seat reservations never exceed taxi capacity', async () => {
  const attempts = Array.from({ length: 16 }, async (_, index) => {
    return db.runTransaction(async (tx) => {
      const snapshot = await tx.get(taxiRef);
      const taxi = snapshot.data();
      const reserved = Math.max(0, taxi.reservedSeats || 0);
      const available = taxi.capacity - taxi.occupiedSeats - reserved;
      if (!taxi.acceptingRequests || available < 1) {
        throw new Error('NO_SEATS');
      }
      tx.update(taxiRef, {
        reservedSeats: reserved + 1,
        availableSeats: available - 1,
      });
      return index;
    });
  });

  const results = await Promise.allSettled(attempts);
  const accepted = results.filter((result) => result.status === 'fulfilled');
  const rejected = results.filter((result) => result.status === 'rejected');
  const finalTaxi = (await taxiRef.get()).data();

  assert.equal(accepted.length, 4, 'only the four available seats may be reserved');
  assert.equal(rejected.length, 12, 'all remaining concurrent requests must be rejected');
  assert.equal(finalTaxi.reservedSeats, 4);
  assert.equal(finalTaxi.availableSeats, 0);
  assert.ok(finalTaxi.occupiedSeats + finalTaxi.reservedSeats <= finalTaxi.capacity);
});
