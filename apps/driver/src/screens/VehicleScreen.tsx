import React, { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { registerDriverVehicleAndDocsWithIds, reverseGeocodePoint, uploadAndAttachSupabaseKycDocument, uploadVehiclePhotoAndAttach } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';

export function VehicleScreen() {
  const {
    authUser,
    userProfile,
    isAdmin,
    setAuthModalOpen,
    driverLocation,
    myTaxis,
    driverDocuments,
  } = useDriver();

  const [plate, setPlate] = useState('');
  const [driverAge, setDriverAge] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [capacity, setCapacity] = useState('15');
  const [baseFare, setBaseFare] = useState('20');
  const [licenceCode, setLicenceCode] = useState('');
  const [pdpNumber, setPdpNumber] = useState('');
  const [permitRef, setPermitRef] = useState('');
  const [association, setAssociation] = useState('');
  const [expiry, setExpiry] = useState('');
  const [vehiclePhotos, setVehiclePhotos] = useState<Record<'front'|'back'|'interior'|'plate', string | null>>({front:null,back:null,interior:null,plate:null});
  const [datePickerOpen,setDatePickerOpen]=useState(false);
  const [dateDraft,setDateDraft]=useState(new Date());
  const photoKinds = [{key:'front',label:'Front'},{key:'back',label:'Back'},{key:'interior',label:'Interior / seats'},{key:'plate',label:'Registration plate'}] as const;
  const [kycFiles, setKycFiles] = useState<Record<'licence'|'pdp'|'permit', string | null>>({ licence: null, pdp: null, permit: null });
  const kycFileKinds = [{ key: 'licence', label: 'Driver Licence (private)' }, { key: 'pdp', label: 'PrDP Card (private)' }, { key: 'permit', label: 'Operating Permit (private)' }] as const;
  const [pendingSubmission, setPendingSubmission] = useState<{ taxiId: string; documentId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [kycStep, setKycStep] = useState(0);
  const licenceCodes = ['A1','A','B','C1','C','EB','EC1','EC'];
  const vehicleModels = [
    { label: 'Nissan E20 / E23', era: '1980s–early 1990s', years: '1980–1994', value: 'Nissan E20 / E23' },
    { label: 'Toyota HiAce (H50 / H100)', era: '1990s', years: '1990–2004', value: 'Toyota HiAce H50 / H100' },
    { label: 'Toyota Quantum (H200)', era: '2005–2018', years: '2005–2018', value: 'Toyota Quantum H200' },
    { label: 'Toyota Quantum (H300)', era: '2019–current', years: '2019–current', value: 'Toyota Quantum H300' },
    { label: 'Hyundai H1 / Starex', era: '2000s–2020s', years: '2000–2022', value: 'Hyundai H1 / Starex' },
    { label: 'Mercedes-Benz Sprinter', era: '1990s–current', years: '1995–current', value: 'Mercedes-Benz Sprinter' },
  ];

  if (!authUser) {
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

  const pickVehiclePhoto = async (kind: 'front'|'back'|'interior'|'plate') => {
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
    if (!result.canceled && result.assets[0]?.uri) setVehiclePhotos(current=>({...current,[kind]:result.assets[0].uri}));
  };

  const pickKycFile = async (kind: 'licence'|'pdp'|'permit') => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setMsg({ type: 'err', text: 'Allow photo-library access to attach compliance documents.' }); return; }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.85 });
    if (!result.canceled && result.assets[0]?.uri) setKycFiles(current => ({ ...current, [kind]: result.assets[0].uri }));
  };

  const handleRegister = async () => {
    if (photoKinds.some(photo => !vehiclePhotos[photo.key])) {
      setMsg({ type: 'err', text: 'Add all four required photos: front, back, interior and registration plate.' });
      return;
    }
    if (plate.trim().length < 4 || !/^[A-Z0-9 -]{4,12}$/i.test(plate.trim()) || model.trim().length < 3 || !Number.isInteger(Number(year)) || Number(year) < 1980 || Number(year) > new Date().getFullYear()) {
      setMsg({ type: 'err', text: 'Enter your vehicle registration plate and model.' });
      return;
    }
    if (Number(driverAge) < 18 || Number(driverAge) > 100 || !Number.isInteger(Number(driverAge))) {
      setMsg({ type: 'err', text: 'Drivers must be at least 18 years old. Your age is checked during identity verification.' });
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
      const submission = pendingSubmission ?? await registerDriverVehicleAndDocsWithIds({
        driverUid: authUser.uid,
        driverName: userProfile?.displayName || authUser.displayName || 'Driver',
        driverAge: Number(driverAge),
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
        
      });
      const { taxiId, documentId } = submission;
      setPendingSubmission(submission);
      for (const photo of photoKinds) {
        const uri=vehiclePhotos[photo.key];
        if(uri) await uploadVehiclePhotoAndAttach({driverUid:authUser.uid,taxiId,localUri:uri,photoKind:photo.key});
      }
      for (const docItem of kycFileKinds) {
        const kycUri = kycFiles[docItem.key];
        if (kycUri) await uploadAndAttachSupabaseKycDocument(kycUri, { vehicleId: taxiId, documentId, fileName: docItem.key });
      }
      setPendingSubmission(null);
      setKycFiles({ licence: null, pdp: null, permit: null });
      setVehiclePhotos({front:null,back:null,interior:null,plate:null});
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
      setMsg({ type: 'err', text: raw });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.card}><Text style={styles.sectionTitle}>Vehicle & KYC setup</Text><Text style={styles.helper}>Step {kycStep+1} of 4 · Your progress stays on this screen while you complete the submission.</Text><View style={styles.progressTrack}><View style={[styles.progressFill,{width:`${(kycStep+1)*25}%`} as any]}/></View><Text style={styles.stepHeading}>{['Vehicle details','Vehicle photo','Documents','Review and submit'][kycStep]}</Text></View>
      <Modal visible={datePickerOpen} transparent animationType="fade" onRequestClose={()=>setDatePickerOpen(false)}><View style={styles.dateOverlay}><View style={styles.dateCard}><Text style={styles.reviewTitle}>Licence expiry date</Text><View style={styles.dateControls}><Pressable onPress={()=>setDateDraft(d=>new Date(d.getFullYear()-1,d.getMonth(),d.getDate()))} style={styles.dateArrow}><Text>−</Text></Pressable><Text style={styles.dateYear}>{dateDraft.getFullYear()}</Text><Pressable onPress={()=>setDateDraft(d=>new Date(d.getFullYear()+1,d.getMonth(),d.getDate()))} style={styles.dateArrow}><Text>+</Text></Pressable></View><View style={styles.calendarGrid}>{Array.from({length:12},(_,m)=><Pressable key={m} onPress={()=>setDateDraft(d=>new Date(d.getFullYear(),m,Math.min(d.getDate(),new Date(d.getFullYear(),m+1,0).getDate())))} style={[styles.monthCell,dateDraft.getMonth()===m&&styles.monthActive]}><Text style={dateDraft.getMonth()===m?styles.monthTextActive:styles.monthText}>{new Date(2020,m,1).toLocaleDateString('en-ZA',{month:'short'})}</Text></Pressable>)}</View><View style={styles.calendarGrid}>{Array.from({length:new Date(dateDraft.getFullYear(),dateDraft.getMonth()+1,0).getDate()},(_,i)=>i+1).map(day=><Pressable key={day} onPress={()=>setDateDraft(d=>new Date(d.getFullYear(),d.getMonth(),day))} style={[styles.dayCell,dateDraft.getDate()===day&&styles.monthActive]}><Text style={dateDraft.getDate()===day?styles.monthTextActive:styles.monthText}>{day}</Text></Pressable>)}</View><View style={styles.wizardActions}><Pressable onPress={()=>setDatePickerOpen(false)} style={styles.backBtn}><Text style={styles.backText}>Cancel</Text></Pressable><Pressable onPress={()=>{setExpiry(dateDraft.getFullYear()+'-'+String(dateDraft.getMonth()+1).padStart(2,'0')+'-'+String(dateDraft.getDate()).padStart(2,'0'));setDatePickerOpen(false);}} style={styles.submitBtn}><Text style={styles.submitText}>Use date</Text></Pressable></View></View></View></Modal>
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

        <Text style={styles.label}>Choose your taxi model</Text>
        <Text style={styles.helper}>Select the closest matching model. DrixGO will keep the exact registration and model details you submit for verification.</Text>
        <View style={styles.modelChoices}>
          {vehicleModels.map((item) => (
            <Pressable key={item.value} onPress={() => setModel(item.value)} style={[styles.modelChoice, model === item.value && styles.modelChoiceActive]}>
              <Text style={[styles.modelChoiceTitle, model === item.value && styles.modelChoiceTitleActive]}>{item.label}</Text>
              <Text style={[styles.modelChoiceEra, model === item.value && styles.modelChoiceTitleActive]}>{item.era} · {item.years}</Text>
            </Pressable>
          ))}
        </View>
        {model ? (
          <View style={styles.platePreview}>
            <Text style={styles.previewLabel}>VEHICLE REGISTRATION PREVIEW</Text>
            <Text style={styles.previewModel}>{model}</Text>
            <View style={styles.previewPlate}><Text style={styles.previewPlateText}>{plate.trim().toUpperCase() || 'ENTER PLATE'}</Text><Text style={styles.previewCountry}>ZA</Text></View>
            <Text style={styles.helper}>The plate shown here is the one you entered. DrixGO Control must verify it against the submitted vehicle evidence.</Text>
          </View>
        ) : null}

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
        <Text style={styles.label}>Four required vehicle photos</Text>
        <Text style={styles.helper}>Add a clear photo for each view. You can replace any photo before submission.</Text>
        {photoKinds.map(photo=><View key={photo.key} style={styles.photoRow}><View style={{flex:1}}><Text style={styles.photoTitle}>{photo.label}</Text>{vehiclePhotos[photo.key] ? <Image source={{uri:vehiclePhotos[photo.key]!}} style={styles.photoThumb}/> : <Text style={styles.helper}>Not added yet</Text>}</View><Pressable onPress={()=>void pickVehiclePhoto(photo.key)} style={styles.photoPick}><Text style={styles.photoPickText}>{vehiclePhotos[photo.key]?'Retake':'Add photo'}</Text></Pressable></View>)}
        </>}
        {kycStep === 2 && <>
        <Text style={styles.label}>Driver Age (years)</Text>
        <TextInput style={styles.input} value={driverAge} onChangeText={setDriverAge} keyboardType="number-pad" placeholder="Must be 18 or older" maxLength={3} />
        <Text style={styles.helper}>Your age is used for eligibility checks and reviewed against your identity documents. It is not shown on the public vehicle listing.</Text>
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

        <Text style={styles.label}>Licence Expiry</Text>
        <Pressable style={styles.input} onPress={()=>{setDateDraft(expiry?new Date(expiry+'T12:00:00'):new Date());setDatePickerOpen(true);}}><Text style={{color:expiry?COLORS.navy900:COLORS.slate500}}>{expiry || 'Choose expiry date'}</Text></Pressable>
        <Text style={styles.label}>Upload Compliance Documents (Private & Encrypted)</Text>
        <Text style={styles.helper}>Stored in a private bucket visible only to you and verified DrixGO Control administrators.</Text>
        {kycFileKinds.map(docItem => <View key={docItem.key} style={styles.photoRow}><View style={{ flex: 1 }}><Text style={styles.photoTitle}>{docItem.label}</Text><Text style={styles.helper}>{kycFiles[docItem.key] ? 'Attached' : 'Optional photo of document'}</Text></View><Pressable onPress={() => void pickKycFile(docItem.key)} style={styles.photoPick}><Text style={styles.photoPickText}>{kycFiles[docItem.key] ? 'Replace' : 'Attach'}</Text></Pressable></View>)}


        </>}
        {kycStep === 3 && <View style={styles.reviewBox}><Text style={styles.reviewTitle}>Check your details</Text><Text style={styles.reviewLine}>Vehicle: {plate.trim()} · {model.trim()}</Text><Text style={styles.reviewLine}>Capacity: {capacity} seats · Fare: R{baseFare} per seat</Text><Text style={styles.reviewLine}>Photos: {photoKinds.filter(photo=>vehiclePhotos[photo.key]).length}/4 selected</Text><Text style={styles.reviewLine}>Licence: {licenceCode} · PrDP: {pdpNumber.trim()}</Text><Text style={styles.reviewLine}>Permit: {permitRef.trim()} · Expiry: {expiry.trim()}</Text><Text style={styles.helper}>After submission, Control reviews the vehicle and documents. You cannot go online until approval.</Text></View>}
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
            if(kycStep===0&&(plate.trim().length<4||model.trim().length<3||!Number.isInteger(Number(year))||Number(year)<1980||Number(year)>new Date().getFullYear()||Number(capacity)<4||Number(capacity)>30||Number(baseFare)<=0)){setMsg({type:'err',text:'Check the plate, model, year (1980–current), seat capacity (4–30) and fare before continuing.'});return;}
            if(kycStep===1&&photoKinds.some(photo=>!vehiclePhotos[photo.key])){setMsg({type:'err',text:'Add all four photos before continuing.'});return;}
            if(kycStep===2&&(Number(driverAge)<18||Number(driverAge)>100||!Number.isInteger(Number(driverAge))||!licenceCodes.includes(licenceCode.toUpperCase())||!pdpNumber.trim()||!permitRef.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(expiry.trim()))){setMsg({type:'err',text:'Complete the licence code, PrDP, permit and YYYY-MM-DD expiry date.'});return;}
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
  modelChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  modelChoice: { width: '48%', minHeight: 70, borderWidth: 1, borderColor: COLORS.slate200, borderRadius: 10, padding: 10, backgroundColor: '#FFFFFF', justifyContent: 'center', gap: 4 },
  modelChoiceActive: { borderColor: COLORS.navy900, backgroundColor: '#EEF2F7' },
  modelChoiceTitle: { fontSize: 12, fontWeight: '800', color: COLORS.navy900 },
  modelChoiceEra: { fontSize: 10, color: COLORS.slate600 },
  modelChoiceTitleActive: { color: COLORS.navy900 },
  platePreview: { padding: 12, borderRadius: 12, backgroundColor: '#F4F6F8', gap: 8 },
  previewLabel: { fontSize: 9, letterSpacing: 1, color: COLORS.slate500, fontWeight: '800' },
  previewModel: { fontSize: 13, fontWeight: '800', color: COLORS.navy900 },
  previewPlate: { alignSelf: 'center', minWidth: 190, minHeight: 46, paddingHorizontal: 14, borderRadius: 5, borderWidth: 3, borderColor: '#1D4ED8', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  previewPlateText: { fontSize: 18, fontWeight: '900', letterSpacing: 2, color: '#111827' },
  previewCountry: { fontSize: 9, fontWeight: '900', color: '#1D4ED8' },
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
  photoRow:{flexDirection:'row',alignItems:'center',gap:10,padding:10,borderWidth:1,borderColor:COLORS.slate200,borderRadius:12},photoTitle:{fontSize:14,fontWeight:'600',color:COLORS.navy900},photoThumb:{width:76,height:58,borderRadius:8,marginTop:6},photoPick:{minHeight:44,justifyContent:'center',paddingHorizontal:12,backgroundColor:COLORS.navy900,borderRadius:10},photoPickText:{color:'#fff',fontWeight:'600'},dateOverlay:{flex:1,backgroundColor:'rgba(0,0,0,0.45)',justifyContent:'center',padding:18},dateCard:{backgroundColor:'#fff',borderRadius:16,padding:16,gap:12,maxHeight:'90%'},dateControls:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:24},dateArrow:{width:44,height:44,borderRadius:22,backgroundColor:COLORS.slate100,alignItems:'center',justifyContent:'center'},dateYear:{fontSize:20,fontWeight:'700',color:COLORS.navy900},calendarGrid:{flexDirection:'row',flexWrap:'wrap',gap:6},monthCell:{width:'15%',minHeight:36,alignItems:'center',justifyContent:'center',borderRadius:8},dayCell:{width:'11%',minHeight:34,alignItems:'center',justifyContent:'center',borderRadius:8},monthActive:{backgroundColor:COLORS.navy900},monthText:{fontSize:12,color:COLORS.navy900},monthTextActive:{fontSize:12,color:'#fff',fontWeight:'700'}
});
