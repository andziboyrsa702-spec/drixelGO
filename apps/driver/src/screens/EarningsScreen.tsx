import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { confirmCashPaymentReceived, formatTimestamp, formatZar, rateBookingParticipant } from '@drixgo/shared';
import { useDriver } from '../context/DriverContext';
import { COLORS } from '../theme';
import { EmptyState, StatusPill } from '../components/DrixUI';

type Period = 'Today' | 'Week' | 'Month';
const DAY = 86400000;
function dateMs(value:any):number {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return 0;
}
function periodStart(period:Period, now:Date):number {
  const start=new Date(now);
  start.setHours(0,0,0,0);
  if(period==='Week'){const day=(start.getDay()+6)%7;start.setDate(start.getDate()-day);}
  if(period==='Month')start.setDate(1);
  return start.getTime();
}
export function EarningsScreen() {
  const { firebaseUser, bookings, setAuthModalOpen } = useDriver();
  const [cashBusyId,setCashBusyId]=useState<string|null>(null);
  const [period,setPeriod]=useState<Period>('Today');
  const [expandedId,setExpandedId]=useState<string|null>(null);
  const now=new Date();
  const completed=useMemo(()=>bookings.filter(b=>b.status==='completed'),[bookings]);
  const filtered=useMemo(()=>completed.filter(b=>dateMs(b.createdAt)>=periodStart(period,now)),[completed,period]);
  const summary=useMemo(()=>{
    const gross=filtered.reduce((s,b)=>s+b.fareZar,0);
    const fee=filtered.reduce((s,b)=>s+b.platformFeeZar,0);
    const net=filtered.reduce((s,b)=>s+b.driverEarningsZar,0);
    const seats=filtered.reduce((s,b)=>s+b.seatsRequested,0);
    const cash=filtered.filter(b=>b.paymentMethod==='cash');
    const cashConfirmed=cash.filter(b=>b.paymentStatus==='paid');
    const cashGross=cashConfirmed.reduce((s,b)=>s+b.fareZar,0);
    const cashAwaiting=cash.filter(b=>b.paymentStatus!=='paid').reduce((s,b)=>s+b.fareZar,0);
    const feeOwed=cashConfirmed.reduce((s,b)=>s+b.platformFeeZar,0);
    const inApp=filtered.filter(b=>b.paymentMethod!=='cash'&&b.paymentStatus==='paid').reduce((s,b)=>s+b.driverEarningsZar,0);
    return {gross,fee,net,seats,cashGross,cashAwaiting,feeOwed,inApp};
  },[filtered]);
  const weekly=useMemo(()=>{
    const days=Array.from({length:7},(_,i)=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(6-i));return {label:d.toLocaleDateString('en-ZA',{weekday:'short'}),start:d.getTime(),value:0};});
    completed.forEach(b=>{const t=dateMs(b.createdAt);const day=days.find(x=>t>=x.start&&t<x.start+DAY);if(day)day.value+=b.driverEarningsZar;});
    return days;
  },[completed]);
  const maxBar=Math.max(1,...weekly.map(d=>d.value));
  if(!firebaseUser)return <View style={styles.gate}><Text style={styles.title}>Earnings</Text><Text style={styles.muted}>Sign in to view your completed trips and earnings.</Text><Pressable onPress={()=>setAuthModalOpen(true)} style={styles.primary}><Text style={styles.primaryText}>Sign In</Text></Pressable></View>;
  return <FlatList
    style={styles.root} contentContainerStyle={styles.content} data={filtered}
    keyExtractor={b=>b.id}
    ListHeaderComponent={<View style={styles.header}>
      <Text style={styles.pageTitle}>Earnings</Text>
      <View style={styles.segment}>{(['Today','Week','Month'] as Period[]).map(p=><Pressable key={p} onPress={()=>setPeriod(p)} style={[styles.segmentItem,period===p&&styles.segmentActive]}><Text style={[styles.segmentText,period===p&&styles.segmentTextActive]}>{p}</Text></Pressable>)}</View>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>NET DRIVER EARNINGS · {period.toUpperCase()}</Text>
        <Text style={styles.amount}>{formatZar(summary.net)}</Text>
        <View style={styles.stats}><View><Text style={styles.statValue}>{formatZar(summary.gross)}</Text><Text style={styles.statLabel}>Gross</Text></View><View><Text style={styles.statValue}>{formatZar(summary.fee)}</Text><Text style={styles.statLabel}>Platform fee</Text></View><View><Text style={styles.statValue}>{summary.seats}</Text><Text style={styles.statLabel}>Seats</Text></View></View>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Last 7 days</Text>
        <View style={styles.chart}>{weekly.map(d=><View key={d.label+String(d.start)} style={styles.barCol}><Text style={styles.barValue}>{d.value>0?Math.round(d.value):''}</Text><View style={styles.barTrack}><View style={[styles.bar,{height:Math.max(3,d.value/maxBar*76)}]}/></View><Text style={styles.barLabel}>{d.label}</Text></View>)}</View>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Payment breakdown</Text>
        <View style={styles.breakRow}><View><Text style={styles.breakTitle}>In-app earnings</Text><Text style={styles.muted}>Paid through DrixGO</Text></View><Text style={styles.breakAmount}>{formatZar(summary.inApp)}</Text></View>
        <View style={styles.breakRow}><View><Text style={styles.breakTitle}>Cash collected</Text><Text style={styles.muted}>Trips you confirmed as collected</Text></View><Text style={styles.breakAmount}>{formatZar(summary.cashGross)}</Text></View>
        <View style={styles.breakRow}><View><Text style={styles.breakTitle}>Cash awaiting confirmation</Text><Text style={styles.muted}>Not counted as collected yet</Text></View><Text style={styles.breakAmount}>{formatZar(summary.cashAwaiting)}</Text></View>
        <View style={styles.feeNotice}><Text style={styles.feeTitle}>Fee owed to DrixGO</Text><Text style={styles.feeAmount}>{formatZar(summary.feeOwed)}</Text><Text style={styles.feeCopy}>Platform fees associated with cash trips are tracked separately. This is the fee from cash trips you confirmed as collected. Driver cash confirmation does not settle the fee. Settlement must be verified against a connected payment provider or reconciled bank record.</Text></View>
      </View>
      <Text style={styles.listTitle}>{period} trips ({filtered.length})</Text>
    </View>}
    ListEmptyComponent={<EmptyState icon="car-outline" title={period==='Today'?'No trips yet today':'No trips in this period'} body="Go online to start earning."/>}
    renderItem={({item:b})=><Pressable style={styles.trip} onPress={()=>setExpandedId(expandedId===b.id?null:b.id)}>
      <View style={styles.tripTop}><View style={{flex:1}}><Text style={styles.tripTitle}>{b.routeName||'Completed trip'}</Text><Text style={styles.muted}>{formatTimestamp(b.createdAt)} · {b.seatsRequested} seat(s)</Text></View><Text style={styles.tripAmount}>+{formatZar(b.driverEarningsZar)}</Text></View>
      <View style={styles.tripBottom}><StatusPill label={b.paymentMethod==='cash'?(b.paymentStatus==='paid'?'Cash collected':'Cash not confirmed'):(b.paymentStatus==='paid'?'In-app paid':'In-app pending')} tone={b.paymentStatus==='paid'?'success':'warning'}/>{b.driverRating>0&&<Text style={styles.rating}>★ {b.driverRating.toFixed(1)}</Text>}<Ionicons name={expandedId===b.id?'chevron-up':'chevron-down'} size={17} color={COLORS.slate500}/></View>
      {expandedId===b.id&&<View style={styles.receipt}><Text style={styles.receiptLine}>Fare: {formatZar(b.fareZar)}</Text><Text style={styles.receiptLine}>Platform fee: {formatZar(b.platformFeeZar)}</Text><Text style={styles.receiptLine}>Driver net: {formatZar(b.driverEarningsZar)}</Text><Text style={styles.receiptLine}>Payment: {b.paymentMethod}</Text>
      {b.paymentMethod==='cash'&&b.paymentStatus!=='paid'&&<Pressable disabled={cashBusyId===b.id} style={styles.confirm} onPress={async()=>{setCashBusyId(b.id);try{await confirmCashPaymentReceived(b.id);}catch(e){Alert.alert('Could not confirm cash',e instanceof Error?e.message:'Please try again.');}finally{setCashBusyId(null);}}}><Text style={styles.confirmText}>{cashBusyId===b.id?'Saving…':'Confirm cash received'}</Text></Pressable>}
      {b.passengerRating===0&&<Pressable style={styles.rate} onPress={()=>Alert.alert('Rate passenger','Choose a rating after reviewing the completed trip.',[1,2,3,4,5].map(n=>({text:String(n),onPress:()=>void rateBookingParticipant(b.id,'passengerRating',n)})))}><Text style={styles.rateText}>Rate passenger</Text></Pressable>}
      </View>}
    </Pressable>}
  />;
}
const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:COLORS.surface},content:{padding:16,paddingBottom:30,gap:12},header:{gap:14,marginBottom:8},pageTitle:{fontSize:24,fontWeight:'500',color:COLORS.navy900},title:{fontSize:20,fontWeight:'500',color:COLORS.navy900},muted:{fontSize:12,color:COLORS.slate600,marginTop:3},gate:{flex:1,alignItems:'center',justifyContent:'center',padding:28,gap:12},primary:{backgroundColor:COLORS.navy900,borderRadius:12,minHeight:48,paddingHorizontal:22,justifyContent:'center'},primaryText:{color:'#fff',fontWeight:'500'},
 segment:{flexDirection:'row',backgroundColor:COLORS.slate100,borderRadius:12,padding:4},segmentItem:{flex:1,minHeight:40,alignItems:'center',justifyContent:'center',borderRadius:9},segmentActive:{backgroundColor:'#fff'},segmentText:{fontSize:13,color:COLORS.slate600},segmentTextActive:{color:COLORS.navy900,fontWeight:'500'},
 hero:{backgroundColor:COLORS.navy900,borderRadius:16,padding:18,gap:10},eyebrow:{fontSize:10,color:'#E6E2DB',letterSpacing:.6},amount:{fontSize:36,fontWeight:'500',color:'#fff'},stats:{flexDirection:'row',justifyContent:'space-between',paddingTop:12,borderTopWidth:.5,borderTopColor:'#777'},statValue:{fontSize:14,color:'#fff',fontWeight:'500'},statLabel:{fontSize:11,color:'#E6E2DB',marginTop:3},
 card:{backgroundColor:'#fff',borderRadius:16,borderWidth:.5,borderColor:COLORS.slate300,padding:16,gap:12},cardTitle:{fontSize:16,color:COLORS.navy900,fontWeight:'500'},chart:{height:120,flexDirection:'row',alignItems:'flex-end',justifyContent:'space-around'},barCol:{flex:1,alignItems:'center',justifyContent:'flex-end',height:120,gap:4},barValue:{fontSize:9,color:COLORS.slate500},barTrack:{height:78,width:15,justifyContent:'flex-end',backgroundColor:COLORS.slate100,borderRadius:6,overflow:'hidden'},bar:{width:'100%',backgroundColor:COLORS.accent,borderRadius:6},barLabel:{fontSize:10,color:COLORS.slate500},
 breakRow:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',paddingVertical:8},breakTitle:{fontSize:13,color:COLORS.navy900,fontWeight:'500'},breakAmount:{fontSize:15,color:COLORS.navy900,fontWeight:'500'},feeNotice:{backgroundColor:'#FFF4E0',borderRadius:12,padding:12,gap:4},feeTitle:{fontSize:12,color:'#8A3B00',fontWeight:'500'},feeAmount:{fontSize:22,color:'#8A3B00',fontWeight:'500'},feeCopy:{fontSize:11,color:'#75451E',lineHeight:16},
 listTitle:{fontSize:17,color:COLORS.navy900,fontWeight:'500'},trip:{backgroundColor:'#fff',borderRadius:14,borderWidth:.5,borderColor:COLORS.slate300,padding:14,gap:10},tripTop:{flexDirection:'row',alignItems:'center'},tripTitle:{fontSize:14,color:COLORS.navy900,fontWeight:'500'},tripAmount:{fontSize:15,color:COLORS.emerald600,fontWeight:'500'},tripBottom:{flexDirection:'row',alignItems:'center',gap:12},rating:{fontSize:12,color:COLORS.slate600},receipt:{borderTopWidth:.5,borderTopColor:COLORS.slate200,paddingTop:10,gap:7},receiptLine:{fontSize:12,color:COLORS.slate600},confirm:{backgroundColor:COLORS.navy900,borderRadius:10,minHeight:44,alignItems:'center',justifyContent:'center'},confirmText:{color:'#fff',fontSize:12,fontWeight:'500'},rate:{minHeight:44,justifyContent:'center'},rateText:{fontSize:12,color:COLORS.accent,fontWeight:'500'}
});
