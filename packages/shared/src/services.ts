import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDoc,
  query,
  where,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { db, getActiveAuth, handleFirestoreError, OperationType, storage } from './firebase.ts';
import {
  BoardingMethod,
  DriverDocument,
  computeOccupancyStatus,
  IncidentCategory,
  IncidentSeverity,
  PaymentMethod,
  PlatformConfig,
  SeatBooking,
  TaxiRank,
  TaxiRoute,
  TaxiVehicle,
  UserProfile,
  UserRole,
  VerificationStatus,
} from './types.ts';

function sanitizeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function generateBoardingPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export async function ensureUserProfile(params: {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
  isAdminUser?: boolean;
  defaultRole?: UserRole;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const profile: UserProfile = {
      uid: params.uid,
      displayName: clampStr(params.displayName || 'DrixGO Commuter', 80),
      email: clampStr(params.email || '', 120),
      phone: clampStr(params.phone || '+27 ', 24),
      role: params.isAdminUser ? 'admin' : params.defaultRole ?? 'passenger',
      status: 'active',
      rating: 5.0,
      totalTrips: 0,
      avatarUrl: clampStr(params.avatarUrl || '', 300),
    };

    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPhoneAndName(
  uid: string,
  displayName: string,
  phone: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampStr(displayName || 'DrixGO User', 80),
      phone: clampStr(phone, 24),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/** Upload a private account avatar and publish only its authenticated download URL. */
export async function uploadUserAvatar(uid: string, localUri: string): Promise<string> {
  const user = getActiveAuth().currentUser;
  if (!user || user.uid !== uid) throw new Error('Sign in as the account owner before uploading a profile photo.');
  if (!localUri.trim()) throw new Error('Choose a profile photo first.');
  const response = await fetch(localUri);
  if (!response.ok) throw new Error('Could not read the selected profile photo.');
  const blob = await response.blob();
  const contentType = blob.type || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) throw new Error('Profile photos must be JPG, PNG, or WebP.');
  if (blob.size <= 0 || blob.size > 5 * 1024 * 1024) throw new Error('Profile photos must be smaller than 5 MB.');
  const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const objectRef = storageRef(storage, `userPhotos/${uid}/avatar-${Date.now()}.${extension}`);
  await uploadBytes(objectRef, blob, { contentType });
  const photoUrl = await getDownloadURL(objectRef);
  try {
    const userRef = doc(db, 'users', uid);
    const profileSnap = await getDoc(userRef);
    await updateDoc(userRef, { avatarUrl: photoUrl, updatedAt: serverTimestamp() });
    if (profileSnap.data()?.role === 'driver') {
      const taxis = await getDocs(query(collection(db, 'taxis'), where('driverUid', '==', uid)));
      await Promise.all(taxis.docs.map((taxiDoc) =>
        updateDoc(taxiDoc.ref, { driverAvatar: photoUrl, updatedAt: serverTimestamp() })
      ));
    }
    return photoUrl;
  } catch (error) {
    await deleteObject(objectRef).catch(() => undefined);
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function writeAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = sanitizeId('audit');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorUid: params.actorUid,
      actorEmail: clampStr(params.actorEmail, 120),
      action: clampStr(params.action, 80),
      targetType: clampStr(params.targetType, 40),
      targetId: clampStr(params.targetId, 64),
      summary: clampStr(params.summary, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Non-blocking audit log write failed:', err);
  }
}

export async function createNotification(params: {
  recipientUid: string;
  title: string;
  body: string;
  type: 'booking' | 'boarding' | 'system' | 'safety' | 'payout';
  bookingId?: string;
}): Promise<void> {
  const id = sanitizeId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientUid: params.recipientUid,
      title: clampStr(params.title, 100),
      body: clampStr(params.body, 260),
      type: params.type,
      read: false,
      bookingId: clampStr(params.bookingId || '', 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Non-blocking notification write failed:', err);
  }
}

/**
 * Upload an actual vehicle image and attach it to the driver's taxi record.
 * Storage rules enforce UID ownership, MIME type and file size.
 */
export async function uploadVehiclePhotoAndAttach(params: {
  driverUid: string;
  taxiId: string;
  localUri: string;
  photoKind?: 'front' | 'back' | 'interior' | 'plate';
}): Promise<string> {
  const user = getActiveAuth().currentUser;
  if (!user || user.uid !== params.driverUid) throw new Error('Sign in as the vehicle owner before uploading its photo.');
  if (!params.localUri.trim()) throw new Error('Choose a vehicle photo first.');
  const taxiRef = doc(db, 'taxis', params.taxiId);
  const taxiSnap = await getDoc(taxiRef);
  if (!taxiSnap.exists() || (taxiSnap.data() as TaxiVehicle).driverUid !== params.driverUid) {
    throw new Error('This vehicle is not registered to the signed-in driver.');
  }
  const photoKind = params.photoKind || 'front';
  const taxiData = taxiSnap.data() as TaxiVehicle;
  const previousPhotoUrl = photoKind === 'front' ? (taxiData.vehiclePhotoUrl || '') : ((taxiData.vehiclePhotos as any)?.[photoKind] || '');
  const response = await fetch(params.localUri);
  if (!response.ok) throw new Error('Could not read the selected vehicle photo.');
  const blob = await response.blob();
  const contentType = blob.type || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) throw new Error('Vehicle photos must be JPG, PNG, or WebP images.');
  if (blob.size <= 0 || blob.size > 8 * 1024 * 1024) throw new Error('Vehicle photo must be smaller than 8 MB.');
  const extension = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const objectRef = storageRef(storage, `vehiclePhotos/${params.driverUid}/${params.taxiId}/${photoKind}-${Date.now()}.${extension}`);
  await uploadBytes(objectRef, blob, { contentType });
  const photoUrl = await getDownloadURL(objectRef);
  try {
    await updateDoc(taxiRef, photoKind === 'front' ? { vehiclePhotoUrl: photoUrl, [`vehiclePhotos.${photoKind}`]: photoUrl, updatedAt: serverTimestamp() } : { [`vehiclePhotos.${photoKind}`]: photoUrl, updatedAt: serverTimestamp() });
    if (previousPhotoUrl && previousPhotoUrl !== photoUrl) {
      await deleteObject(storageRef(storage, previousPhotoUrl)).catch(() => undefined);
    }
    return photoUrl;
  } catch (error) {
    await deleteObject(objectRef).catch(() => undefined);
    handleFirestoreError(error, OperationType.UPDATE, `taxis/${params.taxiId}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function requestTaxiSeat(params: {
  passengerUid: string;
  passengerName: string;
  taxiId: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationAddress: string;
  destinationLat: number;
  destinationLng: number;
  seatsRequested: number;
  paymentMethod: PaymentMethod;
  config: PlatformConfig;
}): Promise<SeatBooking> {
  const bookingId = sanitizeId('bk');
  const seats = Math.max(1, Math.min(4, Math.round(params.seatsRequested)));

  try {
    const createdBooking = await runTransaction(db, async (tx) => {
      const taxiRef = doc(db, 'taxis', params.taxiId);
      const taxiSnap = await tx.get(taxiRef);
      if (!taxiSnap.exists()) {
        throw new Error('Selected taxi is no longer available.');
      }

      const taxi = taxiSnap.data() as TaxiVehicle;
      if (taxi.verificationStatus !== 'approved') {
        throw new Error('This vehicle is pending verification and cannot accept bookings.');
      }
      if (!taxi.isOnline || !taxi.acceptingRequests) {
        throw new Error('This taxi is currently offline or paused for new requests.');
      }
      const reservedSeats = Math.max(0, taxi.reservedSeats ?? 0);
      const bookableSeats = Math.max(0, taxi.capacity - taxi.occupiedSeats - reservedSeats);
      if (bookableSeats < seats) {
        throw new Error(
          `Only ${bookableSeats} seat(s) left on ${taxi.registrationPlate}. Please reduce seats or pick another taxi.`
        );
      }

      const totalFare = Number((taxi.fareZar * seats).toFixed(2));
      const platformFee = Number(
        ((totalFare * params.config.commissionPercent) / 100).toFixed(2)
      );
      const driverEarnings = Number((totalFare - platformFee).toFixed(2));
      const expiresAtMs = Date.now() + params.config.requestExpirySeconds * 1000;
      const boardingPin = generateBoardingPin();

      const bookingData: SeatBooking = {
        id: bookingId,
        passengerUid: params.passengerUid,
        passengerName: clampStr(params.passengerName || 'Passenger', 80),
        driverUid: taxi.driverUid,
        taxiId: taxi.id,
        operatorUid: taxi.operatorUid || '',
        registrationPlate: taxi.registrationPlate,
        routeId: taxi.routeId,
        routeName: taxi.routeName,
        pickupAddress: clampStr(params.pickupAddress || 'Current GPS Location', 160),
        pickupLat: params.pickupLat,
        pickupLng: params.pickupLng,
        destinationAddress: clampStr(params.destinationAddress || taxi.destinationName, 160),
        destinationLat: params.destinationLat,
        destinationLng: params.destinationLng,
        seatsRequested: seats,
        fareZar: totalFare,
        platformFeeZar: platformFee,
        driverEarningsZar: driverEarnings,
        paymentMethod: params.paymentMethod,
        paymentStatus: 'pending',
        status: 'requested',
        boardingPin,
        boardingMethod: 'pending',
        expiresAtMs,
        cancellationFeeZar: 0,
        cancelReason: '',
        passengerRating: 0,
        driverRating: 0,
      };

      tx.update(taxiRef, {
        reservedSeats: reservedSeats + seats,
        lastSeatMutationBookingId: bookingId,
        availableSeats: bookableSeats - seats,
        acceptingRequests: taxi.isOnline && bookableSeats - seats > 0,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(db, 'bookings', bookingId), {
        ...bookingData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return bookingData;
    });

    await createNotification({
      recipientUid: createdBooking.driverUid,
      title: `New Seat Request (${createdBooking.seatsRequested} seat${createdBooking.seatsRequested > 1 ? 's' : ''})`,
      body: `${createdBooking.passengerName} at ${createdBooking.pickupAddress} → ${createdBooking.destinationAddress} (R${createdBooking.fareZar.toFixed(0)}).`,
      type: 'booking',
      bookingId: createdBooking.id,
    });

    return createdBooking;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `bookings/${bookingId}`);
  }
}

export async function driverRespondToBooking(
  bookingId: string,
  accept: boolean,
  rejectReason = 'Driver declined request'
): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    const result = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const booking = bookingSnap.data() as SeatBooking;

      if (booking.status !== 'requested') {
        throw new Error(`Request is already ${booking.status}.`);
      }

      if (accept) {
        if (Date.now() > booking.expiresAtMs) {
          const taxiRef = doc(db, 'taxis', booking.taxiId);
          const taxiSnap = await tx.get(taxiRef);
          if (taxiSnap.exists()) {
            const taxi = taxiSnap.data() as TaxiVehicle;
            const reservedSeats = Math.max(0, (taxi.reservedSeats ?? 0) - booking.seatsRequested);
            const availableSeats = taxi.capacity - taxi.occupiedSeats - reservedSeats;
            tx.update(taxiRef, {
              reservedSeats,
              lastSeatMutationBookingId: bookingId,
              availableSeats,
              acceptingRequests: taxi.isOnline && availableSeats > 0,
              updatedAt: serverTimestamp(),
            });
          }
          tx.update(bookingRef, {
            status: 'expired',
            cancelReason: 'Request timed out',
            updatedAt: serverTimestamp(),
          });
          return { booking, expired: true };
        }

        const taxiRef = doc(db, 'taxis', booking.taxiId);
        const taxiSnap = await tx.get(taxiRef);
        if (!taxiSnap.exists()) throw new Error('Taxi record not found.');
        const taxi = taxiSnap.data() as TaxiVehicle;

        if (
          taxi.verificationStatus !== 'approved' ||
          !taxi.isOnline
        ) {
          throw new Error('This vehicle is no longer approved and available for requests.');
        }
        tx.update(bookingRef, {
          status: 'accepted',
          cancelReason: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        const taxiRef = doc(db, 'taxis', booking.taxiId);
        const taxiSnap = await tx.get(taxiRef);
        if (taxiSnap.exists()) {
          const taxi = taxiSnap.data() as TaxiVehicle;
          const nextReserved = Math.max(0, (taxi.reservedSeats ?? 0) - booking.seatsRequested);
          const nextAvailable = taxi.capacity - taxi.occupiedSeats - nextReserved;
          tx.update(taxiRef, {
            reservedSeats: nextReserved,
            lastSeatMutationBookingId: bookingId,
            availableSeats: nextAvailable,
            acceptingRequests: taxi.isOnline && nextAvailable > 0,
            updatedAt: serverTimestamp(),
          });
        }
        tx.update(bookingRef, {
          status: 'rejected',
          cancelReason: clampStr(rejectReason, 160),
          updatedAt: serverTimestamp(),
        });
      }

      return { booking, expired: false };
    });

    if (result.expired) {
      throw new Error('This request expired before acceptance.');
    }

    await createNotification({
      recipientUid: result.booking.passengerUid,
      title: accept ? 'Seat Request Accepted' : 'Seat Request Declined',
      body: accept
        ? `${result.booking.registrationPlate} is heading to your pickup point. Boarding PIN: ${result.booking.boardingPin}.`
        : `${result.booking.registrationPlate} could not take your request. Choose another nearby taxi.`,
      type: 'booking',
      bookingId,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function driverMarkArrived(bookingId: string, passengerUid: string, plate: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status: 'arrived',
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientUid: passengerUid,
      title: 'Your Taxi Has Arrived',
      body: `${plate} is at your pickup point. Share your 4-digit PIN when boarding.`,
      type: 'boarding',
      bookingId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function confirmPassengerBoardingAndStartTrip(params: {
  bookingId: string;
  method: BoardingMethod;
  enteredPin?: string;
}): Promise<void> {
  const path = `bookings/${params.bookingId}`;
  try {
    if (params.method !== 'pin_verified') {
      throw new Error('A valid passenger boarding PIN is required to start this trip.');
    }
    const result = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', params.bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const booking = bookingSnap.data() as SeatBooking;

      if (!['accepted', 'arrived'].includes(booking.status)) {
        throw new Error(`Cannot board passenger when trip status is ${booking.status}.`);
      }

      if (params.method === 'pin_verified') {
        if ((params.enteredPin || '').trim() !== booking.boardingPin) {
          throw new Error('Incorrect 4-digit boarding PIN. Ask the passenger to confirm their code.');
        }
      }

      const taxiRef = doc(db, 'taxis', booking.taxiId);
      const taxiSnap = await tx.get(taxiRef);
      if (!taxiSnap.exists()) throw new Error('Taxi not found.');
      const taxi = taxiSnap.data() as TaxiVehicle;

      const reservedSeats = Math.max(0, taxi.reservedSeats ?? 0);
      if (reservedSeats < booking.seatsRequested) throw new Error('The seat reservation is missing. Please contact support.');
      const newOccupied = taxi.occupiedSeats + booking.seatsRequested;
      if (newOccupied > taxi.capacity) {
        throw new Error(
          `Capacity limit reached (${taxi.occupiedSeats}/${taxi.capacity}). Cannot board ${booking.seatsRequested} more passenger(s).`
        );
      }

      const nextReserved = reservedSeats - booking.seatsRequested;
      const newAvailable = taxi.capacity - newOccupied - nextReserved;
      const newStatus = computeOccupancyStatus(newOccupied + nextReserved, taxi.capacity);

      tx.update(taxiRef, {
        occupiedSeats: newOccupied,
        reservedSeats: nextReserved,
        lastSeatMutationBookingId: params.bookingId,
        availableSeats: newAvailable,
        occupancyStatus: newStatus,
        acceptingRequests: newAvailable > 0 ? taxi.acceptingRequests : false,
        updatedAt: serverTimestamp(),
      });

      tx.update(bookingRef, {
        status: 'in_progress',
        boardingMethod: params.method,
        updatedAt: serverTimestamp(),
      });

      return { booking, newAvailable };
    });

    await createNotification({
      recipientUid: result.booking.passengerUid,
      title: 'Boarding Confirmed — Trip Started',
      body: `You are on board ${result.booking.registrationPlate} heading to ${result.booking.destinationAddress}.`,
      type: 'boarding',
      bookingId: params.bookingId,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeTripAndReleaseSeat(bookingId: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    const booking = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const b = bookingSnap.data() as SeatBooking;

      if (!['boarded', 'in_progress'].includes(b.status)) {
        throw new Error(`Cannot complete trip with status ${b.status}.`);
      }

      const taxiRef = doc(db, 'taxis', b.taxiId);
      const taxiSnap = await tx.get(taxiRef);
      if (taxiSnap.exists()) {
        const taxi = taxiSnap.data() as TaxiVehicle;
        const newOccupied = Math.max(0, taxi.occupiedSeats - b.seatsRequested);
        const reservedSeats = Math.max(0, taxi.reservedSeats ?? 0);
        const newAvailable = taxi.capacity - newOccupied - reservedSeats;
        const newStatus = computeOccupancyStatus(newOccupied + reservedSeats, taxi.capacity);

        tx.update(taxiRef, {
          occupiedSeats: newOccupied,
          reservedSeats,
          lastSeatMutationBookingId: bookingId,
          availableSeats: newAvailable,
          occupancyStatus: newStatus,
          acceptingRequests: taxi.isOnline && newAvailable > 0,
          updatedAt: serverTimestamp(),
        });
      }

      // Completing a journey must not imply that money was received.
      // Payment is kept in its existing state until a real cash confirmation
      // or payment-provider confirmation workflow records settlement.
      tx.update(bookingRef, {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      return b;
    });

    await createNotification({
      recipientUid: booking.passengerUid,
      title: 'Trip Completed',
      body: `Arrived at ${booking.destinationAddress}. Fare: R${booking.fareZar.toFixed(2)} (${booking.paymentMethod}). Payment status: ${booking.paymentStatus}. Rate your driver!`,
      type: 'payout',
      bookingId,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelBookingByPassenger(
  booking: SeatBooking,
  reason: string,
  config: PlatformConfig
): Promise<void> {
  const path = `bookings/${booking.id}`;
  const fee = booking.status === 'arrived' ? config.cancellationFeeAfterArrivalZar : 0;
  try {
    await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', booking.id);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const current = bookingSnap.data() as SeatBooking;
      if (!['requested', 'accepted', 'arrived'].includes(current.status)) throw new Error('This booking can no longer be cancelled.');
      const taxiRef = doc(db, 'taxis', current.taxiId);
      const taxiSnap = await tx.get(taxiRef);
      if (taxiSnap.exists()) {
        const taxi = taxiSnap.data() as TaxiVehicle;
        const reservedSeats = Math.max(0, (taxi.reservedSeats ?? 0) - current.seatsRequested);
        const availableSeats = taxi.capacity - taxi.occupiedSeats - reservedSeats;
        tx.update(taxiRef, {
          reservedSeats,
          lastSeatMutationBookingId: current.id,
          availableSeats,
          acceptingRequests: taxi.isOnline && availableSeats > 0,
          updatedAt: serverTimestamp(),
        });
      }
      tx.update(bookingRef, {
        status: 'cancelled',
        cancellationFeeZar: fee,
        cancelReason: clampStr(reason || 'Cancelled by passenger', 160),
        updatedAt: serverTimestamp(),
      });
    });
    await createNotification({
      recipientUid: booking.driverUid,
      title: 'Seat Request Cancelled',
      body: `${booking.passengerName} cancelled their request on ${booking.registrationPlate}.`,
      type: 'booking',
      bookingId: booking.id,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function expirePendingBooking(bookingId: string): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) return;
      const booking = bookingSnap.data() as SeatBooking;
      if (booking.status !== 'requested') return;
      const taxiRef = doc(db, 'taxis', booking.taxiId);
      const taxiSnap = await tx.get(taxiRef);
      if (taxiSnap.exists()) {
        const taxi = taxiSnap.data() as TaxiVehicle;
        const reservedSeats = Math.max(0, (taxi.reservedSeats ?? 0) - booking.seatsRequested);
        const availableSeats = taxi.capacity - taxi.occupiedSeats - reservedSeats;
        tx.update(taxiRef, {
          reservedSeats,
          lastSeatMutationBookingId: bookingId,
          availableSeats,
          acceptingRequests: taxi.isOnline && availableSeats > 0,
          updatedAt: serverTimestamp(),
        });
      }
      tx.update(bookingRef, {
        status: 'expired',
        cancellationFeeZar: 0,
        cancelReason: 'No driver accepted within the response window',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    console.warn('Expire transition skipped:', error);
  }
}

/**
 * Driver cash confirmation is an explicit attestation, separate from trip
 * completion. Firestore rules permit this only for completed cash bookings.
 */
export async function confirmCashPaymentReceived(bookingId: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    const bookingRef = doc(db, 'bookings', bookingId);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(bookingRef);
      if (!snap.exists()) throw new Error('Booking not found.');
      const booking = snap.data() as SeatBooking;
      if (booking.status !== 'completed') throw new Error('Cash can only be confirmed after the trip is completed.');
      if (booking.paymentMethod !== 'cash') throw new Error('Only cash bookings can be confirmed here.');
      if (booking.paymentStatus === 'paid') return;
      if (booking.paymentStatus !== 'pending') throw new Error('This booking is not awaiting cash confirmation.');
      tx.update(bookingRef, { paymentStatus: 'paid', updatedAt: serverTimestamp() });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rateBookingParticipant(
  bookingId: string,
  field: 'driverRating' | 'passengerRating',
  stars: number
): Promise<void> {
  const safeStars = Math.max(1, Math.min(5, Math.round(stars)));
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      [field]: safeStars,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTaxiOccupancyAtomic(
  taxiId: string,
  updater: (taxi: TaxiVehicle) => {
    capacity?: number;
    occupiedSeats?: number;
    isOnline?: boolean;
    acceptingRequests?: boolean;
  }
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, 'taxis', taxiId);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Taxi not found.');
      const current = snap.data() as TaxiVehicle;
      const patch = updater(current);

      // Going online is gated by the authoritative vehicle and taxi-linked KYC
      // records inside the same Firestore transaction as the status change.
      if (patch.isOnline === true && !current.isOnline) {
        if (current.verificationStatus !== 'approved') {
          throw new Error('This vehicle is not approved. Open Vehicle & KYC to see what needs fixing.');
        }
        const kycSnap = await tx.get(doc(db, 'driverDocuments', taxiId));
        if (!kycSnap.exists()) {
          throw new Error('No approved PrDP/licence record is linked to this vehicle.');
        }
        const kyc = kycSnap.data() as { reviewStatus?: string; licenceExpiryAt?: Timestamp | null };
        const expiry = kyc.licenceExpiryAt;
        if (kyc.reviewStatus !== 'verified' || !expiry || expiry.toMillis() < Date.now()) {
          throw new Error('Your PrDP/licence is pending, rejected or expired. Fix it in Vehicle & KYC before going online.');
        }
      }

      const nextCapacity = Math.max(
        4,
        Math.min(30, Math.round(patch.capacity ?? current.capacity))
      );
      const nextOccupied = Math.max(
        0,
        Math.min(nextCapacity, Math.round(patch.occupiedSeats ?? current.occupiedSeats))
      );
      const nextReserved = Math.max(0, Math.round(current.reservedSeats ?? 0));
      if (nextOccupied + nextReserved > nextCapacity) {
        throw new Error('Capacity cannot be lower than occupied plus reserved seats.');
      }
      const nextAvailable = nextCapacity - nextOccupied - nextReserved;
      const nextOccupancyStatus = computeOccupancyStatus(nextOccupied + nextReserved, nextCapacity);
      const nextIsOnline = patch.isOnline ?? current.isOnline;
      const nextAccepting =
        nextAvailable === 0
          ? false
          : patch.acceptingRequests !== undefined
            ? patch.acceptingRequests
            : nextIsOnline && current.acceptingRequests;

      tx.update(ref, {
        capacity: nextCapacity,
        occupiedSeats: nextOccupied,
        reservedSeats: nextReserved,
        availableSeats: nextAvailable,
        occupancyStatus: nextOccupancyStatus,
        isOnline: nextIsOnline,
        acceptingRequests: nextIsOnline ? nextAccepting : false,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applyQueuedTaxiSeatChange(taxiId:string,eventId:string,delta:1|-1):Promise<void>{
  const user=getActiveAuth().currentUser;
  if(!user)throw new Error('Sign in to sync seat changes.');
  await runTransaction(db,async tx=>{
    const eventRef=doc(db,'seatChangeEvents',eventId);
    const eventSnap=await tx.get(eventRef);
    if(eventSnap.exists())return;
    const taxiRef=doc(db,'taxis',taxiId);
    const taxiSnap=await tx.get(taxiRef);
    if(!taxiSnap.exists())throw new Error('Vehicle no longer exists.');
    const taxi=taxiSnap.data() as TaxiVehicle;
    if(taxi.driverUid!==user.uid)throw new Error('Only the registered driver can sync this seat change.');
    const next=Math.max(0,Math.min(taxi.capacity-(taxi.reservedSeats??0),taxi.occupiedSeats+delta));
    tx.update(taxiRef,{occupiedSeats:next,availableSeats:taxi.capacity-next-(taxi.reservedSeats??0),occupancyStatus:computeOccupancyStatus(next+(taxi.reservedSeats??0),taxi.capacity),updatedAt:serverTimestamp()});
    tx.set(eventRef,{id:eventId,taxiId,driverUid:user.uid,delta,createdAt:serverTimestamp()});
  });
}

export async function updateTaxiLocationAndRoute(
  taxiId: string,
  updates: Partial<{
    lat: number;
    lng: number;
    heading: number;
    routeId: string;
    routeName: string;
    destinationName: string;
    fareZar: number;
    currentRankId: string;
  }>
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
    await updateDoc(doc(db, 'taxis', taxiId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function registerDriverVehicleAndDocs(params: {
  driverUid: string;
  driverName: string;
  driverAge: number;
  registrationPlate: string;
  vehicleModel: string;
  vehicleYear: number;
  capacity: number;
  route?: TaxiRoute | null;
  customRouteName?: string;
  customDestinationName?: string;
  customFareZar?: number;
  lat: number;
  lng: number;
  licenceCode: string;
  pdpNumber: string;
  operatingPermitRef: string;
  associationName: string;
  licenceExpiry: string;
  isAdminAutoApprove?: boolean;
}): Promise<string> {
  if (!Number.isInteger(params.driverAge) || params.driverAge < 18 || params.driverAge > 100) {
    throw new Error('Drivers must be at least 18 years old. Enter the age that will be checked against your identity documents.');
  }
  const taxiId = sanitizeId('taxi');
  // Use the taxi ID as the KYC document ID so Firestore rules can verify
  // the exact vehicle's approval without an unsafe client-side query.
  const docId = taxiId;
  const expiryText = params.licenceExpiry.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryText)) {
    throw new Error('Enter the licence expiry date as YYYY-MM-DD.');
  }
  const licenceExpiryAt = new Date(`${expiryText}T23:59:59.999+02:00`);
  if (
    Number.isNaN(licenceExpiryAt.getTime()) ||
    licenceExpiryAt.toISOString().slice(0, 10) !== expiryText ||
    licenceExpiryAt.getTime() < Date.now()
  ) {
    throw new Error('The licence expiry date is invalid or has already passed.');
  }
  const cap = Math.max(4, Math.min(30, Math.round(params.capacity)));
  const fare = Math.max(
    5,
    Math.min(500, Number(params.route?.baseFareZar ?? params.customFareZar ?? 20))
  );
  const routeName = clampStr(
    params.route?.name || params.customRouteName || 'Local Route',
    100
  );
  const destinationName = clampStr(
    params.route?.destinationName || params.customDestinationName || routeName,
    100
  );

  try {
    await setDoc(doc(db, 'taxis', taxiId), {
      id: taxiId,
      driverUid: params.driverUid,
      driverName: clampStr(params.driverName || 'Driver', 80),
      driverAvatar: '',
      driverRating: 5.0,
      registrationPlate: clampStr(params.registrationPlate.toUpperCase(), 20),
      vehicleModel: clampStr(params.vehicleModel, 80),
      vehiclePhotoUrl: '',
      vehicleYear: Math.max(1980, Math.min(new Date().getFullYear(), Math.round(params.vehicleYear))),
      capacity: cap,
      occupiedSeats: 0,
      reservedSeats: 0,
      availableSeats: cap,
      occupancyStatus: 'empty',
      isOnline: Boolean(params.isAdminAutoApprove),
      acceptingRequests: Boolean(params.isAdminAutoApprove),
      verificationStatus: params.isAdminAutoApprove ? 'approved' : 'pending',
      routeId: params.route?.id || '',
      routeName,
      destinationName,
      fareZar: fare,
      lat: params.route?.originLat ?? params.lat,
      lng: params.route?.originLng ?? params.lng,
      heading: 0,
      currentRankId: params.route?.originRankId || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'driverDocuments', docId), {
      id: docId,
      driverUid: params.driverUid,
      taxiId,
      driverAge: params.driverAge,
      licenceCode: clampStr(params.licenceCode, 40),
      pdpNumber: clampStr(params.pdpNumber, 40),
      operatingPermitRef: clampStr(params.operatingPermitRef, 60),
      associationName: clampStr(params.associationName, 100),
      licenceExpiry: expiryText,
      licenceExpiryAt: Timestamp.fromDate(licenceExpiryAt),
      reviewStatus: params.isAdminAutoApprove ? 'verified' : 'pending',
      reviewNotes: params.isAdminAutoApprove ? 'Auto-verified by DrixGO Control Admin' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return taxiId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `taxis/${taxiId}`);
  }
}

export async function reportIncidentOrSos(params: {
  reporterUid: string;
  reporterName: string;
  reporterRole: 'passenger' | 'driver';
  bookingId?: string;
  taxiId?: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  description: string;
  lat: number;
  lng: number;
}): Promise<string> {
  const id = sanitizeId('inc');
  try {
    await setDoc(doc(db, 'incidents', id), {
      id,
      reporterUid: params.reporterUid,
      reporterName: clampStr(params.reporterName || 'User', 80),
      reporterRole: params.reporterRole,
      bookingId: clampStr(params.bookingId || '', 64),
      taxiId: clampStr(params.taxiId || '', 64),
      category: params.category,
      severity: params.severity,
      description: clampStr(params.description, 500),
      lat: params.lat,
      lng: params.lng,
      status: 'open',
      adminNotes: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `incidents/${id}`);
  }
}

// ============================================================================
// ADMIN CONTROL OPERATIONS
// ============================================================================

/**
 * Rebuilds reserved-seat counters from the active, unboarded bookings.
 * Run during a maintenance window: acceptingRequests is paused while each
 * taxi's booking total is recalculated, then its prior availability is restored.
 */
export async function adminMigrateSeatReservations(
  actorUid: string,
  actorEmail: string,
): Promise<number> {
  const taxiSnapshot = await getDocs(collection(db, 'taxis'));
  let migrated = 0;
  for (const taxiDoc of taxiSnapshot.docs) {
    const taxiRef = doc(db, 'taxis', taxiDoc.id);
    const original = taxiDoc.data() as TaxiVehicle;
    const wasAccepting = original.isOnline && original.acceptingRequests;
    let capacityConflict = false;
    try {
      await updateDoc(taxiRef, {
        acceptingRequests: false,
        updatedAt: serverTimestamp(),
      });
      const taxiBookings = await getDocs(query(
        collection(db, 'bookings'),
        where('taxiId', '==', taxiDoc.id),
      ));
      const activeBookings = taxiBookings.docs.filter((booking) =>
        ['requested', 'accepted', 'arrived'].includes((booking.data() as SeatBooking).status)
      );
      const reservedSeats = activeBookings.reduce(
        (total, booking) => total + Math.max(0, Number((booking.data() as SeatBooking).seatsRequested) || 0),
        0,
      );
      await runTransaction(db, async (tx) => {
        const fresh = await tx.get(taxiRef);
        if (!fresh.exists()) return;
        const taxi = fresh.data() as TaxiVehicle;
        if (reservedSeats + taxi.occupiedSeats > taxi.capacity) {
          capacityConflict = true;
          throw new Error(`Active bookings exceed capacity for ${taxi.registrationPlate}. Requests remain paused until the conflict is resolved.`);
        }
        const availableSeats = taxi.capacity - taxi.occupiedSeats - reservedSeats;
        tx.update(taxiRef, {
          reservedSeats,
          availableSeats,
          acceptingRequests: wasAccepting && availableSeats > 0,
          updatedAt: serverTimestamp(),
        });
      });
      migrated += 1;
    } catch (error) {
      if (!capacityConflict) {
        await updateDoc(taxiRef, {
          acceptingRequests: wasAccepting,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
      throw error;
    }
  }
  await writeAuditLog({
    actorUid,
    actorEmail,
    action: 'SEAT_RESERVATIONS_MIGRATED',
    targetType: 'platform',
    targetId: 'taxis',
    summary: `Recalculated reserved seat counters for ${migrated} taxi record(s).`,
  });
  return migrated;
}

export async function adminUpdateTaxiVerification(
  taxiId: string,
  verificationStatus: VerificationStatus,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
    if (verificationStatus === 'approved') {
      const taxiSnap = await getDoc(doc(db, 'taxis', taxiId));
      if (!taxiSnap.exists()) throw new Error('Vehicle record not found.');
      const taxi = taxiSnap.data() as TaxiVehicle;
      if (!taxi.vehiclePhotoUrl) {
        throw new Error('Upload and review an actual vehicle photo before approving this vehicle.');
      }
    }
    await updateDoc(doc(db, 'taxis', taxiId), {
      verificationStatus,
      isOnline: verificationStatus === 'approved',
      acceptingRequests: verificationStatus === 'approved',
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: `TAXI_${verificationStatus.toUpperCase()}`,
      targetType: 'taxi',
      targetId: taxiId,
      summary: `Set taxi ${taxiId} verification status to ${verificationStatus}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * One-time admin migration for KYC records created before document IDs were
 * linked to taxi IDs. It preserves the review decision but adds the expiry
 * timestamp required by the current Firestore booking/online rules.
 */
export async function adminMigrateLegacyDriverDocuments(
  actorUid: string,
  actorEmail: string
): Promise<number> {
  const snapshot = await getDocs(collection(db, 'driverDocuments'));
  const legacyDocs = [...snapshot.docs].sort((a, b) => {
    const aTime = (a.data().updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    const bTime = (b.data().updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
    return bTime - aTime;
  });
  let migrated = 0;

  for (const legacySnap of legacyDocs) {
    const legacy = legacySnap.data() as DriverDocument;
    const taxiId = legacy.taxiId?.trim();
    const expiryText = legacy.licenceExpiry?.trim() ?? '';
    if (!taxiId || !/^[a-zA-Z0-9_-]{1,64}$/.test(taxiId)) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryText)) continue;

    const expiryDate = new Date(`${expiryText}T23:59:59.999+02:00`);
    if (
      Number.isNaN(expiryDate.getTime()) ||
      expiryDate.toISOString().slice(0, 10) !== expiryText
    ) continue;

    const targetRef = doc(db, 'driverDocuments', taxiId);
    const targetSnap = await getDoc(targetRef);
    const expiryHasPassed = expiryDate.getTime() < Date.now();
    if (targetSnap.exists()) {
      const linked = targetSnap.data() as DriverDocument;
      if (linked.licenceExpiryAt) continue;
      const expiredVerifiedRecord = expiryHasPassed && linked.reviewStatus === 'verified';
      await updateDoc(targetRef, {
        licenceExpiryAt: Timestamp.fromDate(expiryDate),
        ...(expiredVerifiedRecord
          ? { reviewStatus: 'rejected', reviewNotes: 'Licence expired; replacement document required.' }
          : {}),
        updatedAt: serverTimestamp(),
      });
      migrated += 1;
      continue;
    }

    await setDoc(targetRef, {
      ...legacy,
      id: taxiId,
      taxiId,
      ...(expiryHasPassed && legacy.reviewStatus === 'verified'
        ? { reviewStatus: 'rejected', reviewNotes: 'Licence expired; replacement document required.' }
        : {}),
      licenceExpiryAt: Timestamp.fromDate(expiryDate),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    migrated += 1;
  }

  await writeAuditLog({
    actorUid,
    actorEmail,
    action: 'KYC_LEGACY_MIGRATION',
    targetType: 'driverDocuments',
    targetId: 'legacy_records',
    summary: `Migrated ${migrated} legacy driver document record(s) to taxi-linked KYC records.`,
  });

  return migrated;
}

export async function adminReviewDriverDocument(
  docId: string,
  reviewStatus: 'pending' | 'verified' | 'rejected',
  reviewNotes: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `driverDocuments/${docId}`;
  try {
    await updateDoc(doc(db, 'driverDocuments', docId), {
      reviewStatus,
      reviewNotes: clampStr(reviewNotes, 240),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: `DOC_${reviewStatus.toUpperCase()}`,
      targetType: 'driverDocument',
      targetId: docId,
      summary: `Reviewed driver KYC document ${docId}: ${reviewStatus}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSaveRoute(
  route: Omit<TaxiRoute, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const id = route.id || sanitizeId('route');
  const path = `routes/${id}`;
  try {
    const ref = doc(db, 'routes', id);
    const existing = await getDoc(ref);
    const payload = {
      id,
      code: clampStr(route.code.toUpperCase(), 20),
      name: clampStr(route.name, 100),
      originRankId: clampStr(route.originRankId, 64),
      originName: clampStr(route.originName, 100),
      originLat: route.originLat,
      originLng: route.originLng,
      destinationName: clampStr(route.destinationName, 100),
      destinationLat: route.destinationLat,
      destinationLng: route.destinationLng,
      stops: route.stops.slice(0, 10).map((s) => clampStr(s, 80)).filter(Boolean),
      baseFareZar: Math.max(5, Math.min(500, Number(route.baseFareZar))),
      estimatedDurationMin: Math.max(5, Math.min(360, Number(route.estimatedDurationMin))),
      distanceKm: Math.max(1, Math.min(500, Number(route.distanceKm))),
      active: Boolean(route.active),
      updatedAt: serverTimestamp(),
    };

    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }

    await writeAuditLog({
      actorUid,
      actorEmail,
      action: existing.exists() ? 'ROUTE_UPDATED' : 'ROUTE_CREATED',
      targetType: 'route',
      targetId: id,
      summary: `${existing.exists() ? 'Updated' : 'Created'} route ${payload.code} (${payload.name}) at R${payload.baseFareZar}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminSaveRank(
  rank: Omit<TaxiRank, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const id = rank.id || sanitizeId('rank');
  const path = `ranks/${id}`;
  try {
    const ref = doc(db, 'ranks', id);
    const existing = await getDoc(ref);
    const payload = {
      id,
      name: clampStr(rank.name, 100),
      city: clampStr(rank.city, 60),
      address: clampStr(rank.address, 160),
      lat: rank.lat,
      lng: rank.lng,
      baysCount: Math.max(1, Math.min(200, Math.round(rank.baysCount))),
      active: Boolean(rank.active),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: existing.exists() ? 'RANK_UPDATED' : 'RANK_CREATED',
      targetType: 'rank',
      targetId: id,
      summary: `Saved taxi rank ${payload.name} (${payload.city}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminAssignTaxiToOperator(
  taxiId: string,
  operatorUid: string | null,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
    let operatorName = '';
    if (operatorUid) {
      const operatorSnap = await getDoc(doc(db, 'users', operatorUid));
      if (!operatorSnap.exists()) throw new Error('Operator account not found.');
      const operator = operatorSnap.data() as UserProfile;
      if (operator.role !== 'operator' || operator.status !== 'active') {
        throw new Error('Only active operator accounts can be assigned to a fleet.');
      }
      operatorName = operator.displayName;
    }
    await updateDoc(doc(db, 'taxis', taxiId), {
      operatorUid: operatorUid || '',
      operatorName,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'TAXI_OPERATOR_ASSIGNED',
      targetType: 'taxi',
      targetId: taxiId,
      summary: operatorUid ? `Assigned taxi ${taxiId} to operator ${operatorName}.` : `Removed operator assignment from taxi ${taxiId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateUserStatusOrRole(
  targetUid: string,
  updates: { status?: 'active' | 'suspended'; role?: UserRole },
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'USER_UPDATED',
      targetType: 'user',
      targetId: targetUid,
      summary: `Updated account ${targetUid}: ${JSON.stringify(updates)}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateIncident(
  incidentId: string,
  status: 'open' | 'investigating' | 'resolved',
  adminNotes: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `incidents/${incidentId}`;
  try {
    await updateDoc(doc(db, 'incidents', incidentId), {
      status,
      adminNotes: clampStr(adminNotes, 400),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: `INCIDENT_${status.toUpperCase()}`,
      targetType: 'incident',
      targetId: incidentId,
      summary: `Updated incident ${incidentId} to ${status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSavePlatformConfig(
  config: Omit<PlatformConfig, 'updatedAt'>,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = 'platformConfig/default';
  try {
    await setDoc(doc(db, 'platformConfig', 'default'), {
      id: 'default',
      commissionPercent: Math.max(0, Math.min(40, Number(config.commissionPercent))),
      cancellationFeeAfterArrivalZar: Math.max(
        0,
        Math.min(100, Number(config.cancellationFeeAfterArrivalZar))
      ),
      requestExpirySeconds: Math.max(30, Math.min(300, Math.round(config.requestExpirySeconds))),
      cashEnabled: Boolean(config.cashEnabled),
      cardEnabled: Boolean(config.cardEnabled),
      digitalWalletEnabled: Boolean(config.digitalWalletEnabled),
      emergencyHotline: clampStr(config.emergencyHotline || '0800-374-946', 32),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'CONFIG_UPDATED',
      targetType: 'platformConfig',
      targetId: 'default',
      summary: `Updated commission to ${config.commissionPercent}%, expiry to ${config.requestExpirySeconds}s.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminDeleteTaxi(
  taxiId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
    await deleteDoc(doc(db, 'taxis', taxiId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'TAXI_DELETED',
      targetType: 'taxi',
      targetId: taxiId,
      summary: `Deleted taxi ${taxiId} from fleet.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminDeleteRoute(
  routeId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `routes/${routeId}`;
  try {
    await deleteDoc(doc(db, 'routes', routeId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'ROUTE_DELETED',
      targetType: 'route',
      targetId: routeId,
      summary: `Deleted route ${routeId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminDeleteRank(
  rankId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `ranks/${rankId}`;
  try {
    await deleteDoc(doc(db, 'ranks', rankId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'RANK_DELETED',
      targetType: 'rank',
      targetId: rankId,
      summary: `Deleted rank ${rankId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Deletes legacy hardcoded demo/seed documents from Firestore (`taxi_gp_*`, `route_*`, `rank_*`, `doc_gp_*`).
 */
export async function adminPurgeLegacyDemoData(
  actorUid: string,
  actorEmail: string
): Promise<number> {
  const legacyTaxis = [
    'taxi_gp_482_drx',
    'taxi_gp_719_kzm',
    'taxi_gp_305_bnt',
    'taxi_gp_914_swt',
    'taxi_gp_551_sdn',
    'taxi_gp_608_rsb',
  ];
  const legacyRoutes = [
    'route_bree_bara',
    'route_noord_sandton',
    'route_bree_randburg',
    'route_sandton_alex',
    'route_rosebank_midrand',
  ];
  const legacyRanks = [
    'rank_bree_metro',
    'rank_mtn_noord',
    'rank_bara_soweto',
    'rank_sandton_gautrain',
    'rank_randburg_cbd',
    'rank_rosebank_hub',
  ];
  const legacyDocs = ['doc_gp_482_drx'];

  let removed = 0;
  for (const id of legacyTaxis) {
    try {
      await deleteDoc(doc(db, 'taxis', id));
      removed += 1;
    } catch {
      // ignore if already absent
    }
  }
  for (const id of legacyRoutes) {
    try {
      await deleteDoc(doc(db, 'routes', id));
      removed += 1;
    } catch {
      // ignore
    }
  }
  for (const id of legacyRanks) {
    try {
      await deleteDoc(doc(db, 'ranks', id));
      removed += 1;
    } catch {
      // ignore
    }
  }
  for (const id of legacyDocs) {
    try {
      await deleteDoc(doc(db, 'driverDocuments', id));
      removed += 1;
    } catch {
      // ignore
    }
  }

  await writeAuditLog({
    actorUid,
    actorEmail,
    action: 'PURGE_DEMO_DATA',
    targetType: 'system',
    targetId: 'legacy_seed',
    summary: `Cleared legacy demo seed records from Firestore (${removed} cleanup ops).`,
  });

  return removed;
}
