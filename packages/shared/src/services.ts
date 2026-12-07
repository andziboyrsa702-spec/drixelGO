import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, getActiveAuth, handleFirestoreError, OperationType } from './firebase.ts';
import {
  BoardingMethod,
  computeOccupancyStatus,
  IncidentCategory,
  IncidentSeverity,
  PaymentMethod,
  PlatformConfig,
  SeatBooking,
  SeatReservation,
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
  if (
    (params.paymentMethod === 'cash' && !params.config.cashEnabled) ||
    (params.paymentMethod === 'card' && !params.config.cardEnabled) ||
    (params.paymentMethod === 'digital_wallet' && !params.config.digitalWalletEnabled)
  ) {
    throw new Error('This payment method is currently unavailable.');
  }
  if (
    !Number.isFinite(params.config.commissionPercent) ||
    params.config.commissionPercent < 0 ||
    params.config.commissionPercent > 40 ||
    !Number.isFinite(params.config.requestExpirySeconds) ||
    params.config.requestExpirySeconds < 30 ||
    params.config.requestExpirySeconds > 300
  ) {
    throw new Error('Booking configuration is invalid. Please refresh and try again.');
  }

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

      const reservationQuery = await tx.get(
        query(
          collection(db, 'seatReservations'),
          where('taxiId', '==', taxi.id),
          where('status', '==', 'active')
        )
      );
      const alreadyReserved = reservationQuery.docs.reduce(
        (total, item) => total + (item.data() as SeatReservation).seats,
        0
      );
      const availableForRequest = taxi.availableSeats - alreadyReserved;
      if (availableForRequest < seats) {
        throw new Error(
          `Only ${Math.max(0, availableForRequest)} unreserved seat(s) left on ${taxi.registrationPlate}. Please reduce seats or pick another taxi.`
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
      const currentUid = getActiveAuth().currentUser?.uid;
      if (!currentUid || booking.driverUid !== currentUid) {
        throw new Error('This request is not assigned to the signed-in driver.');
      }

      if (booking.status !== 'requested') {
        throw new Error(`Request is already ${booking.status}.`);
      }

      if (accept && Date.now() > booking.expiresAtMs) {
        tx.update(bookingRef, {
          status: 'expired',
          cancelReason: 'Request timed out',
          updatedAt: serverTimestamp(),
        });
        return { booking, expired: true };
      }

      if (accept) {
        const taxiRef = doc(db, 'taxis', booking.taxiId);
        const taxiSnap = await tx.get(taxiRef);
        if (!taxiSnap.exists()) throw new Error('Taxi record not found.');
        const taxi = taxiSnap.data() as TaxiVehicle;

        if (taxi.verificationStatus !== 'approved' || !taxi.isOnline || !taxi.acceptingRequests) {
          throw new Error('This vehicle is no longer approved and available for requests.');
        }
        if (taxi.driverUid !== booking.driverUid) {
          throw new Error('This request is not assigned to this driver.');
        }

        // Count already accepted reservations and serialize competing acceptances
        // through the taxi document so two drivers/actions cannot over-allocate seats.
        const reservationQuery = await tx.get(
          query(
            collection(db, 'seatReservations'),
            where('taxiId', '==', taxi.id),
            where('status', '==', 'active')
          )
        );
        const reservedSeats = reservationQuery.docs.reduce(
          (total, item) => total + (item.data() as SeatReservation).seats,
          0
        );
        const availableForAcceptance = taxi.availableSeats - reservedSeats;
        if (availableForAcceptance < booking.seatsRequested) {
          throw new Error(
            `Cannot accept: only ${Math.max(0, availableForAcceptance)} unreserved seat(s) remaining on ${taxi.registrationPlate}.`
          );
        }

        // The private booking contains passenger details and the boarding PIN.
        // The separate reservation document contains only capacity metadata and is safe to list.
        tx.set(doc(db, 'seatReservations', booking.id), {
          id: booking.id,
          taxiId: taxi.id,
          driverUid: currentUid,
          seats: booking.seatsRequested,
          status: 'active',
          createdAt: serverTimestamp(),
        });
        // The taxi write serializes simultaneous acceptance attempts.
        tx.update(taxiRef, { updatedAt: serverTimestamp() });
        tx.update(bookingRef, {
          status: 'accepted',
          cancelReason: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(bookingRef, {
          status: 'rejected',
          cancelReason: clampStr(rejectReason, 160),
          updatedAt: serverTimestamp(),
        });
      }

      return { booking, expired: false };
    });

    if (result.expired) {
      await createNotification({
        recipientUid: result.booking.passengerUid,
        title: 'Seat Request Expired',
        body: 'No driver accepted your request before the response window ended. Please choose another available vehicle.',
        type: 'booking',
        bookingId,
      });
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
    const result = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', params.bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const booking = bookingSnap.data() as SeatBooking;

      if (!['accepted', 'arrived'].includes(booking.status)) {
        throw new Error(`Cannot board passenger when trip status is ${booking.status}.`);
      }

      if (params.method !== 'pin_verified') {
        throw new Error('A valid passenger boarding PIN is required to start this trip.');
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
      const reservationRef = doc(db, 'seatReservations', params.bookingId);
      const reservationSnap = await tx.get(reservationRef);
      if (reservationSnap.exists()) {
        const reservation = reservationSnap.data() as SeatReservation;
        if (reservation.taxiId !== taxi.id || reservation.driverUid !== getActiveAuth().currentUser?.uid) {
          throw new Error('Seat reservation does not belong to this driver and vehicle.');
        }
        tx.delete(reservationRef);
      }

      const newOccupied = taxi.occupiedSeats + booking.seatsRequested;
      if (newOccupied > taxi.capacity) {
        throw new Error(
          `Capacity limit reached (${taxi.occupiedSeats}/${taxi.capacity}). Cannot board ${booking.seatsRequested} more passenger(s).`
        );
      }

      const newAvailable = taxi.capacity - newOccupied;
      const newStatus = computeOccupancyStatus(newOccupied, taxi.capacity);

      tx.update(taxiRef, {
        occupiedSeats: newOccupied,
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
        const newAvailable = taxi.capacity - newOccupied;
        const newStatus = computeOccupancyStatus(newOccupied, taxi.capacity);

        tx.update(taxiRef, {
          occupiedSeats: newOccupied,
          availableSeats: newAvailable,
          occupancyStatus: newStatus,
          acceptingRequests: taxi.isOnline && newAvailable > 0,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(bookingRef, {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      return b;
    });

    await createNotification({
      recipientUid: booking.passengerUid,
      title: 'Trip Completed',
      body: `Arrived at ${booking.destinationAddress}. Fare: R${booking.fareZar.toFixed(2)}. Payment remains pending until confirmed by the payment provider or an authorised process.`,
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

export async function driverConfirmCashPayment(bookingId: string): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    const currentUid = getActiveAuth().currentUser?.uid;
    if (!currentUid) throw new Error('Sign in as the assigned driver to confirm cash payment.');

    const booking = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', bookingId);
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists()) throw new Error('Booking not found.');
      const current = bookingSnap.data() as SeatBooking;

      if (current.driverUid !== currentUid) {
        throw new Error('Only the assigned driver can confirm this cash payment.');
      }
      if (current.status !== 'completed') {
        throw new Error('Complete the trip before confirming cash payment.');
      }
      if (current.paymentMethod !== 'cash') {
        throw new Error('Only cash payments can be confirmed manually. Card and wallet payments require provider confirmation.');
      }
      if (current.paymentStatus !== 'pending') {
        throw new Error('This payment is not pending confirmation.');
      }

      tx.update(bookingRef, {
        paymentStatus: 'paid',
        updatedAt: serverTimestamp(),
      });
      return current;
    });

    await createNotification({
      recipientUid: booking.passengerUid,
      title: 'Cash Payment Confirmed',
      body: `Your cash payment of R${booking.fareZar.toFixed(2)} was confirmed by the driver.`,
      type: 'payout',
      bookingId,
    });
    await writeAuditLog({
      actorUid: currentUid,
      actorEmail: getActiveAuth().currentUser?.email || '',
      action: 'CONFIRM_CASH_PAYMENT',
      targetType: 'booking',
      targetId: bookingId,
      summary: `Driver confirmed cash payment for ${booking.registrationPlate}.`,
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
      if (current.passengerUid !== getActiveAuth().currentUser?.uid) {
        throw new Error('Only the passenger who made this booking can cancel it.');
      }
      if (!['requested', 'accepted', 'arrived'].includes(current.status)) {
        throw new Error('This trip can no longer be cancelled from the passenger app.');
      }

      let reservationRef: ReturnType<typeof doc> | null = null;
      let reservationSnapExists = false;
      if (['accepted', 'arrived'].includes(current.status)) {
        reservationRef = doc(db, 'seatReservations', booking.id);
        const reservationSnap = await tx.get(reservationRef);
        reservationSnapExists = reservationSnap.exists();
      }

      tx.update(bookingRef, {
        status: 'cancelled',
        cancellationFeeZar: fee,
        cancelReason: clampStr(reason || 'Cancelled by passenger', 160),
        updatedAt: serverTimestamp(),
      });
      if (reservationRef && reservationSnapExists) tx.delete(reservationRef);
    });

    await createNotification({
      recipientUid: booking.driverUid,
      title: 'Seat Request Cancelled',
      body: `${booking.passengerName} cancelled their request on ${booking.registrationPlate}.`,
      type: 'booking',
      bookingId: booking.id,
    });
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function expirePendingBooking(bookingId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status: 'expired',
      cancellationFeeZar: 0,
      cancelReason: 'No driver accepted within the response window',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Expire transition skipped:', error);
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

      const nextCapacity = Math.round(patch.capacity ?? current.capacity);
      if (!Number.isFinite(nextCapacity) || nextCapacity < 4 || nextCapacity > 30) {
        throw new Error('Vehicle capacity must be between 4 and 30 seats.');
      }

      const nextOccupied = Math.round(patch.occupiedSeats ?? current.occupiedSeats);
      if (!Number.isFinite(nextOccupied) || nextOccupied < 0 || nextOccupied > nextCapacity) {
        throw new Error(`Occupied seats must be between 0 and ${nextCapacity}.`);
      }

      const activeReservations = await tx.get(
        query(
          collection(db, 'seatReservations'),
          where('taxiId', '==', taxiId),
          where('status', '==', 'active')
        )
      );
      const reservedSeats = activeReservations.docs.reduce(
        (total, item) => total + (item.data() as SeatReservation).seats,
        0
      );
      if (nextOccupied + reservedSeats > nextCapacity) {
        throw new Error(
          `Capacity cannot be reduced below occupied plus reserved seats (${nextOccupied + reservedSeats}).`
        );
      }

      const nextAvailable = nextCapacity - nextOccupied;
      const nextOccupancyStatus = computeOccupancyStatus(nextOccupied, nextCapacity);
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

function isValidIsoExpiryDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T23:59:59.999Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    parsed.getTime() >= Date.now()
  );
}

export async function registerDriverVehicleAndDocs(params: {
  driverUid: string;
  driverName: string;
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
  if (!isValidIsoExpiryDate(params.licenceExpiry)) {
    throw new Error('Licence expiry must be a valid date in YYYY-MM-DD format.');
  }

  const taxiId = sanitizeId('taxi');
  const docId = sanitizeId('kyc');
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
      vehicleYear: Math.max(2000, Math.min(2030, Math.round(params.vehicleYear))),
      capacity: cap,
      occupiedSeats: 0,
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
      licenceCode: clampStr(params.licenceCode, 40),
      pdpNumber: clampStr(params.pdpNumber, 40),
      operatingPermitRef: clampStr(params.operatingPermitRef, 60),
      associationName: clampStr(params.associationName, 100),
      licenceExpiry: clampStr(params.licenceExpiry, 20),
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

export async function adminUpdateTaxiVerification(
  taxiId: string,
  verificationStatus: VerificationStatus,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `taxis/${taxiId}`;
  try {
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
