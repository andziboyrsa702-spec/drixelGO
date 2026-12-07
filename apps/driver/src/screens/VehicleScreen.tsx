import React, { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { registerDriverVehicleAndDocs, reverseGeocodePoint, uploadVehiclePhotoAndAttach } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';

export function VehicleScreen() {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    setAuthModalOpen,
    driverLocation,
    myTaxis,
    driverDocuments,
  } = useDriver();

  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [capacity, setCapacity] = useState('15');
  const [baseFare, setBaseFare] = useState('20');
  const [licenceCode, setLicenceCode] = useState('');
  const [pdpNumber, setPdpNumber] = useState('');
  const [permitRef, setPermitRef] = useState('');
  const [association, setAssociation] = useState('');
  const [expiry, setExpiry] = useState('');
  const [vehiclePhotoUri, setVehiclePhotoUri] = useState<string | null>(null);
  const [pendingPhotoTaxiId, setPendingPhotoTaxiId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [kycStep, setKycStep] = useState(0);
  const licenceCodes = ['A1','A','B','C1','C','EB','EC1','EC'];

  if (!firebaseUser) {
    return (
      <View style={styles.gate}>
        <Text style={styles.gateTitle}>Vehicle & PrDP Onboarding</Text>
        <Text style={styles.gateSub}>
          Sign in to register your vehicle and compliance documents.
        </Text>
        <Pressable onPress={() => setAuthModalOpen(true)} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Sign In</Text>
        </Pressable>
      </View>
    );
  }

  const pickVehiclePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setMsg({ type: 'err', text: 'Allow photo-library access to upload your vehicle photo.' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]?.uri) setVehiclePhotoUri(result.assets[0].uri);
  };

  const handleRegister = async () => {
    if (!vehiclePhotoUri) {
      setMsg({ type: 'err', text: 'Choose a clear photo of the actual vehicle before submitting for verification.' });
      return;
    }
    if (plate.trim().length < 4 || !/^[A-Z0-9 -]{4,12}$/i.test(plate.trim()) || model.trim().length < 3) {
      setMsg({ type: 'err', text: 'Enter your vehicle registration plate and model.' });
      return;
    }
    if (
      !licenceCodes.includes(licenceCode.trim().toUpperCase()) ||
      pdpNumber.trim().length < 2 ||
      permitRef.trim().length < 2 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(expiry.trim()) || Number.isNaN(Date.parse(expiry.trim())) || new Date(expiry.trim()).getTime() < Date.now()
    ) {
      setMsg({
        type: 'err',
        text: 'Enter licence code, PrDP number, operating permit reference, and expiry date.',
      });
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      const areaLabel = await reverseGeocodePoint({
        lat: driverLocation.lat,
        lng: driverLocation.lng,
      });
      const taxiId = pendingPhotoTaxiId ?? await registerDriverVehicleAndDocs({
        driverUid: firebaseUser.uid,
        driverName: userProfile?.displayName || firebaseUser.displayName || 'Driver',
        registrationPlate: plate.trim(),
        vehicleModel: model.trim(),
        vehicleYear: Number(year) || new Date().getFullYear(),
        capacity: Number(capacity) || 15,
        route: null,
        customRouteName: `Live GPS (${areaLabel})`,
        customDestinationName: areaLabel,
        customFareZar: Number(baseFare) || 20,
        lat: driverLocation.lat,
        lng: driverLocation.lng,
        licenceCode: licenceCode.trim(),
        pdpNumber: pdpNumber.trim(),
        operatingPermitRef: permitRef.trim(),
        associationName: association.trim(),
        licenceExpiry: expiry.trim(),
        isAdminAutoApprove: false,
      });
      setPendingPhotoTaxiId(taxiId);
      await uploadVehiclePhotoAndAttach({
        driverUid: firebaseUser.uid,
        taxiId,
        localUri: vehiclePhotoUri,
      });
      setPendingPhotoTaxiId(null);
      setVehiclePhotoUri(null);
      setPlate('');
      setModel('');
      setPdpNumber('');
      setPermitRef('');
      setMsg({
        type: 'ok',
        text: 'Vehicle, photo and documents submitted. DrixGO Control must approve the vehicle before it can go online.',
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Registration failed.';
      if (raw.includes('Missing or insufficient permissions')) {
        setMsg({
          type: 'err',
          text: 'Permission denied by Firestore rules. Publish the updated firestore.rules in Firebase Console so signed-in drivers can submit vehicles.',
        });
      } else {
        setMsg({ type: 'err', text: raw });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.card}><Text style={styles.sectionTitle}>Vehicle & KYC setup</Text><Text style={styles.helper}>Step {kycStep+1} of 4 · Your progress stays on this screen while you complete the submission.</Text><View style={styles.progressTrack}><View style={[styles.progressFill,{width:`${(kycStep+1)*25}%`} as any]}/></View><Text style={styles.stepHeading}>{['Vehicle details','Vehicle photo','Documents','Review and submit'][kycStep]}</Text></View>
      {myTaxis.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>My Registered Vehicles ({myTaxis.length})</Text>
          {myTaxis.map((t) => {
            const kyc = driverDocuments.find((d) => d.taxiId === t.id);
            return (
              <View key={t.id} style={styles.vehRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.plate}>{t.registrationPlate}</Text>
                  <Text style={styles.sub}>
                    {t.vehicleModel} ({t.vehicleYear}) · {t.capacity} seats · R{t.fareZar}/seat
                  </Text>
                  {kyc && (
                    <Text style={styles.sub}>
                      PrDP: {kyc.pdpNumber} · Permit: {kyc.operatingPermitRef} · Expiry: {kyc.licenceExpiry} · Status: {kyc.reviewStatus.toUpperCase()}
                    </Text>
                  )}
                </View>
                <View
                  style={[
                    styles.statusPill,
                    t.verificationStatus === 'approved'
                      ? { backgroundColor: COLORS.emerald100 }
                      : { backgroundColor: COLORS.amber100 },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: t.verificationStatus === 'approved' ? '#166534' : '#92400E',
                      },
                    ]}
                  >
                    {t.verificationStatus.toUpperCase()}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Register Vehicle & Documents</Text>
        <Text style={styles.helper}>
          No road registration needed — routes follow real map roads automatically from your live
          GPS location.
        </Text>

        {kycStep === 0 && <>
        <Text style={styles.label}>Registration Plate</Text>
        <TextInput
          style={styles.input}
          value={plate}
          onChangeText={setPlate}
          autoCapitalize="characters"
          placeholder="Vehicle plate number"
        />

        <Text style={styles.label}>Vehicle Make & Model</Text>
        <TextInput
          style={styles.input}
          value={model}
          onChangeText={setModel}
          placeholder="e.g. Toyota Quantum / Sprinter / Sedan"
        />

        <View style={styles.row2}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Year</Text>
            <TextInput
              style={styles.input}
              value={year}
              onChangeText={setYear}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Seat Capacity</Text>
            <TextInput
              style={styles.input}
              value={capacity}
              onChangeText={setCapacity}
              keyboardType="numeric"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Base Fare (R)</Text>
            <TextInput
              style={styles.input}
              value={baseFare}
              onChangeText={setBaseFare}
              keyboardType="numeric"
            />
          </View>
        </View>


        </>}
        {kycStep === 1 && <>
        <Text style={styles.label}>Actual Vehicle Photo (required)</Text>
        {vehiclePhotoUri ? (
          <Image source={{ uri: vehiclePhotoUri }} style={{ width: '100%', height: 170, borderRadius: 12, marginBottom: 8 }} resizeMode="cover" />
        ) : (
          <View style={{ padding: 18, borderRadius: 12, borderWidth: 1, borderColor: COLORS.slate200, backgroundColor: COLORS.slate100 }}>
            <Text style={styles.helper}>Upload a clear, recent photo showing the registered vehicle.</Text>
          </View>
        )}
        <Pressable onPress={pickVehiclePhoto} style={[styles.primaryBtn, { marginBottom: 12 }]}>
          <Text style={styles.primaryBtnText}>{vehiclePhotoUri ? 'Choose a different photo' : 'Choose vehicle photo'}</Text>
        </Pressable>


        </>}
        {kycStep === 2 && <>
        <Text style={styles.label}>Driver Licence Code</Text>
        <View style={styles.codeChoices}>{licenceCodes.map((code) => <Pressable key={code} onPress={() => setLicenceCode(code)} style={[styles.codeChoice, licenceCode === code && styles.codeChoiceActive]}><Text style={[styles.codeChoiceText, licenceCode === code && styles.codeChoiceTextActive]}>{code}</Text></Pressable>)}</View>
        <Text style={styles.label}>PrDP Number</Text>
        <TextInput
          style={styles.input}
          value={pdpNumber}
          onChangeText={setPdpNumber}
          placeholder="PrDP reference number"
        />

        <Text style={styles.label}>Operating Permit Reference</Text>
        <TextInput
          style={styles.input}
          value={permitRef}
          onChangeText={setPermitRef}
          placeholder="Operating permit number"
        />

        <Text style={styles.label}>Association (optional)</Text>
        <TextInput
          style={styles.input}
          value={association}
          onChangeText={setAssociation}
          placeholder="Local taxi association"
        />

        <Text style={styles.label}>Licence Expiry (YYYY-MM-DD)</Text>
        <TextInput
          style={styles.input}
          value={expiry}
          onChangeText={setExpiry}
          placeholder="2028-12-31"
        />


        </>}
        {kycStep === 3 && <View style={styles.reviewBox}><Text style={styles.reviewTitle}>Check your details</Text><Text style={styles.reviewLine}>Vehicle: {plate.trim()} · {model.trim()}</Text><Text style={styles.reviewLine}>Capacity: {capacity} seats · Fare: R{baseFare} per seat</Text><Text style={styles.reviewLine}>Photo: {vehiclePhotoUri ? 'Selected' : 'Missing'}</Text><Text style={styles.reviewLine}>Licence: {licenceCode} · PrDP: {pdpNumber.trim()}</Text><Text style={styles.reviewLine}>Permit: {permitRef.trim()} · Expiry: {expiry.trim()}</Text><Text style={styles.helper}>After submission, Control reviews the vehicle and documents. You cannot go online until approval.</Text></View>}
        {msg && (
          <Text
            style={[
              styles.msgBox,
              {
                backgroundColor: msg.type === 'ok' ? COLORS.emerald100 : COLORS.red50,
                color: msg.type === 'ok' ? '#166534' : COLORS.red700,
              },
            ]}
          >
            {msg.text}
          </Text>
        )}

        <View style={styles.wizardActions}>
          {kycStep>0&&<Pressable onPress={()=>setKycStep(v=>Math.max(0,v-1))} style={styles.backBtn}><Text style={styles.backText}>Back</Text></Pressable>}
          {kycStep<3?<Pressable onPress={()=>{
            if(kycStep===0&&(plate.trim().length<4||model.trim().length<3||Number(capacity)<4||Number(capacity)>30||Number(baseFare)<=0)){setMsg({type:'err',text:'Check the plate, model, seat capacity (4–30) and fare before continuing.'});return;}
            if(kycStep===1&&!vehiclePhotoUri){setMsg({type:'err',text:'Add a clear vehicle photo before continuing.'});return;}
            if(kycStep===2&&(!licenceCodes.includes(licenceCode.toUpperCase())||!pdpNumber.trim()||!permitRef.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(expiry.trim()))){setMsg({type:'err',text:'Complete the licence code, PrDP, permit and YYYY-MM-DD expiry date.'});return;}
            setMsg(null);setKycStep(v=>Math.min(3,v+1));
          }} style={styles.submitBtn}><Text style={styles.submitText}>Continue</Text></Pressable>:<Pressable disabled={busy} onPress={()=>void handleRegister()} style={styles.submitBtn}>{busy?<ActivityIndicator color="#fff"/>:<Text style={styles.submitText}>Submit for review</Text>}</Pressable>}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.surface },
  content: { padding: 14, gap: 14, paddingBottom: 32 },
  gate: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  gateTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy900 },
  gateSub: { fontSize: 13, color: COLORS.slate600, textAlign: 'center' },
  primaryBtn: { backgroundColor: '#000000', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 8 },
  primaryBtnText: { fontWeight: '700', color: '#FFFFFF' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.slate200,
    gap: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.navy900 },
  helper: { fontSize: 12, color: COLORS.slate600, lineHeight: 17 },
  vehRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  },
  plate: { fontSize: 14, fontWeight: '800', color: COLORS.navy900 },
  sub: { fontSize: 11, color: COLORS.slate600, marginTop: 2 },
  statusPill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusText: { fontSize: 10, fontWeight: '800' },
  label: { fontSize: 12, fontWeight: '600', color: COLORS.slate700, marginTop: 2 },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: COLORS.slate300,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: COLORS.navy900,
    backgroundColor: '#FFFFFF',
  },
  row2: { flexDirection: 'row', gap: 8 },
  msgBox: { padding: 12, borderRadius: 10, fontSize: 12, fontWeight: '600', lineHeight: 18 },
  submitBtn: {
    height: 48,
    borderRadius: 8,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  submitText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  progressTrack:{height:6,backgroundColor:COLORS.slate200,borderRadius:99,overflow:'hidden'},
  progressFill:{height:6,backgroundColor:COLORS.accent,borderRadius:99},
  stepHeading:{fontSize:17,fontWeight:'600',color:COLORS.navy900},
  wizardActions:{flexDirection:'row',gap:10},
  backBtn:{minHeight:48,minWidth:88,borderRadius:12,borderWidth:1,borderColor:COLORS.slate300,alignItems:'center',justifyContent:'center'},
  backText:{color:COLORS.navy900,fontWeight:'600'},
  codeChoices:{flexDirection:'row',flexWrap:'wrap',gap:8},
  codeChoice:{minWidth:48,minHeight:44,paddingHorizontal:12,borderRadius:10,borderWidth:1,borderColor:COLORS.slate300,alignItems:'center',justifyContent:'center'},
  codeChoiceActive:{backgroundColor:COLORS.navy900,borderColor:COLORS.navy900},
  codeChoiceText:{color:COLORS.navy900,fontWeight:'600'},
  codeChoiceTextActive:{color:'#fff'},
  reviewBox:{padding:14,borderRadius:12,backgroundColor:COLORS.slate100,gap:8},
  reviewTitle:{fontSize:16,fontWeight:'600',color:COLORS.navy900},
  reviewLine:{fontSize:13,color:COLORS.slate700},
});
