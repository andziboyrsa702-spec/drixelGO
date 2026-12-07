# DrixGO — Connected Minibus Taxi Ecosystem

DrixGO is separated into three independent applications sharing one real-time Firebase Firestore Enterprise backend (`@drixgo/shared`):

| App | Platform | Workspace | Bundle / Package ID |
| --- | --- | --- | --- |
| **DrixGO Passenger** | Android & iOS (Expo / React Native) | `apps/passenger` | `com.drixgo.passenger` |
| **DrixGO Driver** | Android & iOS (Expo / React Native) | `apps/driver` | `com.drixgo.driver` |
| **DrixGO Control** | Web Management System (Vite + React) | `apps/control` | Web (`@drixgo/control`) |
| **Shared Core** | TypeScript + Firebase Firestore SDK | `packages/shared` | `@drixgo/shared` |

---

## Quick Start

### 1. Install dependencies (monorepo root)
```bash
npm install
```

### 2. Configure Google Maps API Key
- **DrixGO Control (Web):** Copy `.env.example` to `apps/control/.env` and set `VITE_GOOGLE_MAPS_API_KEY`.
- **Android Native Maps (Passenger & Driver):** Add your Google Maps Android SDK key under `expo.android.config.googleMaps.apiKey` in `apps/passenger/app.json` and `apps/driver/app.json`.

### 3. Run each application independently

#### DrixGO Control (Web Management System)
```bash
npm run dev:control
```
Opens at `http://localhost:3000`.

#### DrixGO Passenger App (Android & iOS)
```bash
npm run start:passenger
# or directly:
npm run android:passenger
npm run ios:passenger
```

#### DrixGO Driver App (Android & iOS)
```bash
npm run start:driver
# or directly:
npm run android:driver
npm run ios:driver
```

### 4. Type-check & Build
```bash
npm run lint
npm run build:control
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for Android APK/AAB, iOS IPA (EAS Build), Firebase rules, and Web Control deployment instructions.



DRIXGO

MASTER UI/UX REDESIGN & SOFTWARE DEVELOPMENT BRIEF

Project: DrixGO Transport Marketplace
Document: Product Improvement, UI/UX Design & Technical Implementation Specification
Audience: UI/UX Designer, Frontend Developer, Backend Developer, Product Team
Project Objective: Transform DrixGO into a professional, intelligent, scalable, multi-transport marketplace.

---

1. PROJECT OVERVIEW

We are upgrading the existing DrixGO application into a professional transport marketplace that connects passengers, licensed taxi drivers, vehicle operators, fleet owners and transport businesses.

The objective is to deliver an experience comparable to the simplicity, reliability and sophistication of Uber, while developing functionality specifically designed around the realities of the taxi and public transport industry.

DrixGO must not become merely another conventional ride-hailing application. It must accommodate different transport models, including:

- Minibus taxis and shared taxi routes.
- Rank-to-rank transportation.
- Individual passenger bookings.
- Shared journeys and seat reservations.
- Private transport and chauffeur services.
- Shuttle and airport transfers.
- Intercity and long-distance transport.
- Bus operators and fleet management.

We already have an existing application with passenger and driver interfaces. The objective is to improve and extend the existing system, not unnecessarily rebuild everything from scratch.

Important: Preserve the DrixGO identity and existing working functionality unless there is a clear reason to improve or replace it.

2. DESIGN DIRECTION AND BRAND EXPERIENCE

The application must look premium, modern, professional and trustworthy.

Use the existing DrixGO branding as the starting point.

Visual direction

- Minimalist, clean interface.
- Sophisticated black, white and neutral-grey colour palette.
- Green for active/available/approved statuses.
- Red for emergencies and critical warnings.
- Orange for capacity warnings and important alerts.
- Consistent typography and iconography.
- Carefully organised spacing and alignment.
- Smooth transitions and subtle animations.
- High-quality maps and vehicle photography.
- Responsive layouts for different screen sizes.

Avoid unnecessary gradients, excessive rounded cards, random colours, overcrowded screens and generic AI-generated interface patterns.

The experience should feel like a serious international technology company.

3. PASSENGER APPLICATION IMPROVEMENTS

The passenger experience must be intuitive and simple.

3.1 Booking experience

Improve the existing booking process to include:

1. Current location detection.
2. Manual pickup selection.
3. Destination search.
4. Map-based pickup and destination selection.
5. Available transport options.
6. Estimated fares.
7. Estimated arrival times.
8. Available seat information.
9. Payment selection.
10. Booking confirmation.

Support different booking types:

- Book an entire vehicle where supported.
- Reserve an individual seat.
- Book shared transport.
- Select an established taxi route.
- Book scheduled or long-distance journeys.

Only display transport options that are actually available and compatible with the requested journey.

3.2 Uber-style driver and vehicle identification

This is a major priority.

When a driver accepts a passenger's request, the passenger must immediately receive the driver's and vehicle's verified information.

Display:

- Actual photograph of the registered vehicle.
- Vehicle manufacturer and model.
- Vehicle colour.
- Vehicle registration number.
- Driver's profile photograph.
- Driver's full name or approved display name.
- Driver rating.
- Verification status.
- Taxi registration or fleet identifier where applicable.
- Estimated arrival time.
- Live vehicle location.
- Boarding PIN.

The passenger must be able to identify the exact vehicle approaching.

Vehicle photographs and registration information must be retrieved from the approved vehicle profile in the backend. They must not be manually generated or replaced with generic vehicle images.

If a driver changes vehicles, the new vehicle must be verified before being used for bookings.

3.3 Booking status system

Create clear booking stages:

1. Searching for available transport.
2. Request sent.
3. Driver accepted.
4. Driver approaching pickup.
5. Driver arrived.
6. Passenger boarding.
7. Passenger onboard.
8. Journey in progress.
9. Journey completed.
10. Cancelled or unsuccessful.

The passenger interface must update automatically as the booking progresses.

3.4 Passenger safety

Implement:

- Emergency SOS.
- Share live trip location.
- Trusted emergency contacts.
- Driver and vehicle verification.
- Boarding PIN verification.
- Driver ratings and reviews.
- Report driver functionality.
- Lost property reporting.
- Trip history.
- Emergency incident reporting.

The SOS button must connect to an actual emergency-response workflow. It must not be decorative.

4. DRIVER APPLICATION IMPROVEMENTS

The driver application must be redesigned to make operating a taxi through DrixGO straightforward.

Drivers must be able to manage requests, passengers, vehicle capacity, routes, earnings and their operating status.

4.1 Driver dashboard

Redesign the dashboard to prominently display:

- Online/offline status.
- Current location.
- Active route.
- Incoming ride requests.
- Passengers onboard.
- Available seats.
- Daily earnings.
- Completed trips.
- Driver rating.
- Vehicle information.

The driver must be able to access the most important functions without navigating through multiple screens.

4.2 Incoming ride-request notifications

This is one of the highest-priority technical requirements.

When a passenger requests a taxi, the driver must receive an immediate notification.

The notification must include:

- Distinctive notification sound.
- Vibration.
- Full-screen or appropriately prominent incoming-request interface.
- Pickup location.
- Destination.
- Distance to pickup.
- Number of passengers.
- Estimated fare or driver payout.
- Request countdown.
- Accept button.
- Decline button.

The notification must work when:

- The application is open.
- The application is running in the background.
- The phone is locked, subject to operating-system restrictions and notification permissions.

Use appropriate push-notification infrastructure, including Firebase Cloud Messaging for Android and Apple Push Notification service for iOS.

Implement custom notification channels and sound settings.

The sound must be distinguishable from ordinary notifications. Repeated alerts should stop when the request is accepted, declined, cancelled or expired.

Do not rely solely on an active browser session or an open application to deliver ride requests.

4.3 Request acceptance system

Implement a reliable request lifecycle.

When a driver accepts a request:

- The booking must immediately become assigned to that driver.
- The passenger must receive a confirmation notification.
- The vehicle and driver profiles must become visible.
- The boarding PIN must become available.
- Other drivers must no longer be able to accept the same request.

Use backend-controlled atomic assignment or equivalent concurrency protection to prevent multiple drivers from accepting one booking.

If the driver declines or the request expires, the system should update the booking and allow another eligible driver to receive it.

5. DRIVER AND VEHICLE REGISTRATION SYSTEM

Build a comprehensive driver onboarding and vehicle verification process.

Drivers must not be able to access all operational functions until the required verification has been completed.

5.1 Driver registration

Collect:

- Full legal name.
- Identity number.
- Contact number.
- Email address.
- Residential details where required.
- Profile photograph.
- Identity document.
- Driving licence.
- Valid professional driving permit where applicable.
- Emergency contact.
- Relevant operating information.

Documents must be uploaded securely.

5.2 Vehicle registration

Each vehicle must have its own permanent profile.

Collect:

- Vehicle manufacturer.
- Vehicle model.
- Vehicle year.
- Vehicle colour.
- Vehicle registration number.
- Vehicle photographs.
- Front vehicle photograph.
- Rear vehicle photograph.
- Side vehicle photograph.
- Vehicle capacity.
- Vehicle category.
- Registration documentation.
- Required roadworthiness and insurance documentation.
- Operating licence information where applicable.
- Taxi association or operator information where applicable.

Allow drivers and fleet owners to register multiple vehicles.

5.3 Verification workflow

Introduce three primary verification states:

PENDING: Documents have been submitted and await review.

APPROVED: The driver and vehicle have passed the required verification process.

REJECTED: The application requires correction or additional documentation.

The administrator must be able to:

- Review uploaded documents.
- Approve or reject applications.
- Add rejection reasons.
- Request additional documents.
- Suspend drivers.
- Suspend vehicles.
- View verification history.
- Monitor document expiry dates.

Drivers must receive notifications when their verification status changes.

Do not allow unverified drivers or vehicles to accept passenger bookings.

Create an operator verification workflow for businesses managing multiple vehicles and drivers.

All document requirements must be configurable according to the applicable country and transport category.

6. LIVE SEAT CAPACITY MANAGEMENT

Upgrade the existing Live Seat Capacity Control feature.

The current manual +1 Boarded and -1 Exited controls should remain available, but the system should support automated passenger tracking.

6.1 Passenger boarding process

1. Passenger requests a seat.
2. Driver accepts the request.
3. Passenger receives a unique boarding PIN.
4. Passenger boards the vehicle.
5. Driver verifies the boarding PIN.
6. System confirms the passenger has boarded.
7. Available capacity updates automatically.

6.2 Passenger exit process

1. Passenger reaches the destination.
2. Driver or system confirms the passenger has exited.
3. Booking is marked completed.
4. Seat becomes available again.
5. Passenger receives a trip-completion notification.

6.3 Visual seating layout

Create a visual seat configuration matching the registered vehicle.

Show:

- Occupied seats.
- Available seats.
- Reserved seats.
- Seats awaiting boarding confirmation.

Do not assume all vehicles have the same capacity or seating arrangement.

Seat availability must update in real time across passenger, driver and operator interfaces.

Prevent overbooking.

7. SMART TAXI ROUTE SYSTEM

This is one of the features that should distinguish DrixGO from conventional ride-hailing platforms.

Develop a route-based transport system that accommodates actual taxi operations.

Features must include:

- Registered taxi routes.
- Rank-to-rank transport.
- Approved pickup points.
- Approved drop-off points.
- Route availability.
- Live vehicle tracking.
- Available seats per route.
- Passenger requests along compatible routes.
- Multiple passenger pickups.
- Multiple passenger drop-offs.
- Scheduled departures.
- Long-distance journeys.

For example, a taxi travelling from Cape Town CBD to Bellville should be discoverable by passengers whose journeys are compatible with that route.

The matching engine must consider:

- Driver's approved route.
- Current vehicle position.
- Pickup location.
- Destination.
- Remaining seats.
- Route direction.
- Estimated detour.
- Driver availability.

Do not assign passengers to journeys that violate the driver's operating permissions or registered route constraints.

8. VEHICLE PROFILE AND MANAGEMENT

Create a professional vehicle profile for every registered vehicle.

Display:

- Vehicle photograph.
- Manufacturer and model.
- Registration number.
- Vehicle capacity.
- Vehicle category.
- Verification status.
- Assigned driver.
- Registered operator.
- Operating status.
- Document expiry information.

Introduce automatic reminders for:

- Expiring licences.
- Expiring insurance.
- Roadworthiness documentation.
- Operating licence renewals.
- Other mandatory compliance documentation.

Vehicle details must be editable only by authorised users and changes to important identification information must trigger re-verification.

9. NOTIFICATION CENTRE

Upgrade the existing notification bell into a central notification system.

Create categories:

1. Ride notifications.
2. Payment notifications.
3. Safety notifications.
4. Driver verification notifications.
5. Vehicle notifications.
6. Operator announcements.
7. System announcements.

Notifications must support:

- Read/unread states.
- Notification history.
- Relevant sound alerts.
- Push notifications.
- Deep links to the relevant application screen.
- User notification preferences.

Important notifications must not disappear without being recorded.

10. PAYMENTS AND EARNINGS

Improve the existing payment and earnings functionality.

Passenger payment methods should support:

- Cash.
- Card.
- DrixGO Wallet.

Support payment confirmation, transaction history, receipts, refunds and payment reconciliation.

The driver earnings dashboard should show:

- Daily earnings.
- Weekly earnings.
- Monthly earnings.
- Completed trips.
- Gross fares.
- Platform commissions.
- Driver payouts.
- Pending payments.
- Transaction history.

The displayed earnings must be based on actual confirmed transactions, not simulated values.

Clearly distinguish between the passenger's fare and the driver's net payout.

11. DRIVER PERFORMANCE AND RATINGS

Introduce a driver performance section.

Display:

- Average passenger rating.
- Completed journeys.
- Acceptance rate.
- Cancellation rate.
- Passenger feedback.
- Earnings performance.
- Operating history.

Allow passengers to rate drivers after completed journeys.

Introduce a fair dispute and review process for ratings.

12. FLEET AND OPERATOR MANAGEMENT

Develop a dedicated operator dashboard.

Operators and fleet owners must be able to:

- Register their transport business.
- Submit business verification documents.
- Register multiple vehicles.
- Register and manage drivers.
- Assign drivers to vehicles.
- Monitor vehicle availability.
- Monitor live fleet activity.
- View passenger bookings.
- Monitor vehicle capacity.
- Review driver performance.
- View earnings and transactions.
- Manage compliance documentation.
- Receive operational notifications.

Provide suitable permissions for business owners, fleet managers and authorised staff.

A driver must not be able to access another operator's private information.

13. SAFETY AND SECURITY

Implement a comprehensive safety system.

Include:

- Emergency SOS.
- Trusted contacts.
- Live trip sharing.
- Verified driver identity.
- Verified vehicle information.
- Boarding PINs.
- Incident reporting.
- Passenger and driver reporting.
- Lost property management.
- Trip history.
- Emergency escalation workflow.

Protect sensitive personal information and uploaded documents.

Use role-based access control, secure authentication, encrypted data transmission and appropriate storage permissions.

Do not expose identity documents or sensitive vehicle documents through publicly accessible URLs.

14. USER INTERFACE SCREENS TO DESIGN

The designer must produce a consistent screen system for the following areas.

Passenger application

1. Passenger home screen.
2. Pickup and destination selection.
3. Transport options.
4. Fare comparison.
5. Seat selection.
6. Booking confirmation.
7. Searching for drivers.
8. Driver accepted screen.
9. Vehicle identification screen.
10. Live tracking screen.
11. Boarding PIN screen.
12. Journey in progress.
13. Payment screen.
14. Trip completion.
15. Ratings and reviews.
16. Notification centre.
17. Safety centre.
18. Passenger profile.
19. Payment and wallet.
20. Trip history.

Driver application

1. Driver registration.
2. Identity verification.
3. Vehicle registration.
4. Vehicle photo upload.
5. Document submission.
6. Verification status.
7. Driver dashboard.
8. Online/offline screen.
9. Incoming ride request.
10. Accepted booking.
11. Navigation screen.
12. Passenger boarding verification.
13. Seat management.
14. Route management.
15. Earnings dashboard.
16. Notifications.
17. Vehicle management.
18. Driver profile.
19. Safety centre.
20. Settings and support.

Operator dashboard

1. Business registration.
2. Business verification.
3. Operator dashboard.
4. Fleet overview.
5. Vehicle registration.
6. Driver management.
7. Vehicle assignments.
8. Live fleet monitoring.
9. Booking management.
10. Earnings and reports.
11. Compliance management.
12. Staff permissions.
13. Notifications.
14. Support and incident management.

Administration dashboard

1. Administrator login.
2. Application overview.
3. Driver verification.
4. Vehicle verification.
5. Operator verification.
6. Passenger management.
7. Fleet management.
8. Booking monitoring.
9. Payments and reconciliation.
10. Dispute management.
11. Safety incident management.
12. Route management.
13. System configuration.
14. Audit logs and reporting.

15. TECHNICAL IMPLEMENTATION REQUIREMENTS

The development team must work with the existing DrixGO architecture and inspect the current codebase before implementing changes.

Do not introduce unnecessary replacement technologies or duplicate functionality.

Backend and database

Implement reliable relationships between:

- Users.
- Passenger profiles.
- Driver profiles.
- Vehicles.
- Operators.
- Fleet assignments.
- Verification documents.
- Taxi routes.
- Bookings.
- Passenger reservations.
- Seat availability.
- Payments.
- Notifications.
- Ratings.
- Safety incidents.

Enforce appropriate database constraints and permissions.

Real-time functionality

Use real-time updates for:

- Driver location.
- Passenger location where permitted.
- Booking status.
- Incoming requests.
- Seat availability.
- Vehicle availability.
- Driver online/offline status.
- Operator fleet monitoring.

Notifications

Use:

- Firebase Cloud Messaging for Android.
- Apple Push Notification service for iOS.
- Appropriate background notification handling.
- Custom notification sounds.
- Vibration patterns.
- Notification preferences.

Maps and GPS

Implement:

- Live location tracking.
- Route visualisation.
- Pickup and drop-off markers.
- Estimated arrival times.
- Route compatibility.
- Driver navigation.
- Location permission management.

Reliability

Implement:

- Atomic ride assignment.
- Duplicate request prevention.
- Booking timeout handling.
- Offline/reconnection handling.
- Secure payment confirmation.
- Audit logs.
- Error handling.
- Data validation.
- Rate limiting.
- Monitoring and alerts.

Do not mark a booking as paid until payment confirmation is received from the payment provider.

Do not mark a passenger as boarded without a valid boarding confirmation.

Do not expose private user information to unauthorised accounts.

16. PERFORMANCE AND MOBILE EXPERIENCE

DrixGO must perform well on commonly used Android devices, including devices with limited processing power and network connectivity.

Prioritise:

- Fast application startup.
- Optimised image loading.
- Efficient GPS updates.
- Low data consumption.
- Reliable background notifications.
- Responsive interfaces.
- Graceful handling of poor connectivity.
- Battery-conscious location tracking.

The application must also be designed for iOS compatibility.

17. DEVELOPMENT PRIORITIES

Implement the improvements in three phases.

PHASE 1 — CORE EXPERIENCE

Highest priority:

- Passenger and driver UI improvements.
- Vehicle photographs and registration display.
- Driver and vehicle registration.
- Verification workflow.
- Incoming ride-request sound notifications.
- Driver acceptance and decline system.
- Real-time passenger and driver tracking.
- Boarding PIN verification.
- Automated seat availability.
- Booking status management.

PHASE 2 — TRANSPORT MARKETPLACE

- Taxi route management.
- Rank-to-rank bookings.
- Shared taxi bookings.
- Fleet and operator management.
- Driver earnings.
- Passenger ratings.
- Safety centre.
- Payment improvements.
- Notification centre.

PHASE 3 — ADVANCED ECOSYSTEM

- Intelligent route matching.
- Advanced fleet analytics.
- Rewards and loyalty.
- Intercity transport.
- Bus and shuttle integrations.
- Multi-country transport support.
- Advanced operator reporting.

18. TESTING AND ACCEPTANCE CRITERIA

Before releasing any feature, test the complete workflow.

The following scenarios must work:

Scenario 1: Passenger books a taxi

A passenger requests a taxi, an eligible driver receives a notification, accepts the request, and the passenger immediately sees the correct vehicle photograph, number plate and driver information.

Scenario 2: Driver receives a request

A driver receives a distinctive sound and vibration even when the application is in the background, subject to device permissions. The driver can accept or decline the request.

Scenario 3: Two drivers attempt to accept one booking

Only one driver is assigned. The other driver receives an appropriate unavailable-request message.

Scenario 4: Passenger boards

The driver verifies the passenger's boarding PIN. The passenger is marked onboard and seat capacity updates.

Scenario 5: Passenger exits

The journey is completed and the available seat count is updated.

Scenario 6: Driver registers a new vehicle

The driver submits the required photographs and documentation. The administrator reviews and approves the vehicle. The approved photograph and registration number appear in the passenger application.

Scenario 7: Operator manages a fleet

An operator can register multiple vehicles, assign authorised drivers and monitor fleet activity without accessing information belonging to another operator.

Scenario 8: Network interruption

The application handles temporary loss of connectivity without creating duplicate bookings, losing confirmed transactions or incorrectly changing seat capacity.

19. IMPORTANT DEVELOPMENT INSTRUCTIONS

1. Inspect the existing DrixGO application and its architecture before making changes.
2. Preserve all working functionality.
3. Do not replace functional screens without a clear improvement.
4. Do not use placeholder vehicle information in production.
5. Do not use simulated bookings, payments, GPS locations or driver profiles as actual live data.
6. All vehicle information must come from approved registration records.
7. All booking and payment states must be controlled by the backend.
8. Ensure passenger, driver, operator and administrator permissions are separated.
9. Design mobile-first and maintain a consistent experience across devices.
10. Implement and test features incrementally.
11. Provide a working demonstration of each completed phase.
12. Document new database structures, APIs, permissions and integrations.

The designer should first produce the complete design system and high-fidelity screen prototypes. The developer should review the designs and map them to the existing application architecture before implementation.

20. FINAL PRODUCT VISION

DrixGO is intended to become a global transport marketplace that connects passengers with licensed and verified transport providers.

We want to combine the simplicity of modern ride-hailing applications with the operational intelligence required by the taxi, shared transport, shuttle, bus and fleet industries.

The platform must be:

- Easy to use.
- Safe and trustworthy.
- Intelligent.
- Real-time.
- Scalable.
- Professionally designed.
- Adaptable to different transport markets.

Our objective is not simply to build another Uber alternative. Our objective is to build a transport ecosystem that understands how different transport industries operate and brings them together on one platform.

DRIXGO — Moving People. Connecting Transport.
