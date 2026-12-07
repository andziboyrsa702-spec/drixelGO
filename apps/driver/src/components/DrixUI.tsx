import React, { ReactNode, useEffect, useRef } from 'react';
import {
  ActivityIndicator, Animated, Pressable, StyleSheet, Text, TextInput, View,
  ViewStyle, TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DrixTokens } from '@drixgo/shared';
const C = DrixTokens.color;

export function PrimaryButton({ label, onPress, disabled, loading, secondary = false, style }:{
  label:string; onPress:()=>void; disabled?:boolean; loading?:boolean; secondary?:boolean; style?:ViewStyle;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled||loading} onPress={onPress}
    style={[ui.button, secondary?ui.secondary:ui.primary, (disabled||loading)&&ui.disabled, style]}>
    {loading?<ActivityIndicator color={secondary?C.text:C.onPrimary}/>:<Text style={[ui.buttonText,secondary&&{color:C.text}]}>{label}</Text>}
  </Pressable>;
}
export function StatusPill({label,tone='neutral'}:{label:string;tone?:'neutral'|'success'|'warning'|'danger'}) {
  const palette={neutral:{bg:C.surfaceSubtle,fg:C.textSecondary},success:{bg:'#E8F3EA',fg:C.success},warning:{bg:C.warningSurface,fg:C.warning},danger:{bg:'#FDECEC',fg:C.danger}}[tone];
  return <View style={[ui.pill,{backgroundColor:palette.bg}]}><Text style={[ui.pillText,{color:palette.fg}]}>{label}</Text></View>;
}
export function Banner({title,body,action,onAction,tone='info'}:{title:string;body:string;action?:string;onAction?:()=>void;tone?:'info'|'warning'|'danger'}) {
  const colors=tone==='danger'?{bg:'#FDECEC',fg:C.danger}:tone==='warning'?{bg:C.warningSurface,fg:C.warning}:{bg:'#EEF3F7',fg:'#34495E'};
  return <View style={[ui.banner,{backgroundColor:colors.bg}]}><View style={{flex:1}}><Text style={[ui.bannerTitle,{color:colors.fg}]}>{title}</Text><Text style={[ui.bannerBody,{color:colors.fg}]}>{body}</Text></View>{action&&onAction&&<Pressable accessibilityRole="button" onPress={onAction} style={ui.action}><Text style={[ui.actionText,{color:colors.fg}]}>{action}</Text></Pressable>}</View>;
}
export function ListRow({icon,title,subtitle,action,children}:{icon:keyof typeof Ionicons.glyphMap;title:string;subtitle?:string;action?:()=>void;children?:ReactNode}) {
 const content=<><View style={ui.listIcon}><Ionicons name={icon} size={19} color={C.text}/></View><View style={{flex:1}}><Text style={ui.listTitle}>{title}</Text>{subtitle&&<Text style={ui.listSubtitle}>{subtitle}</Text>}</View>{children||<Ionicons name="chevron-forward" size={18} color={C.textMuted}/>}</>;
 return action?<Pressable accessibilityRole="button" onPress={action} style={ui.listRow}>{content}</Pressable>:<View style={ui.listRow}>{content}</View>;
}
export function Stepper({value,min=0,max=30,onChange,label}:{value:number;min?:number;max?:number;onChange:(v:number)=>void;label?:string}) {
 return <View style={ui.stepper}>{label&&<Text style={ui.stepLabel}>{label}</Text>}<View style={ui.stepControls}>
  <Pressable accessibilityRole="button" accessibilityLabel="Decrease" disabled={value<=min} onPress={()=>onChange(Math.max(min,value-1))} style={[ui.stepButton,value<=min&&ui.disabled]}><Ionicons name="remove" size={25} color={C.text}/></Pressable>
  <Text accessibilityLiveRegion="polite" style={ui.stepValue}>{value}</Text>
  <Pressable accessibilityRole="button" accessibilityLabel="Increase" disabled={value>=max} onPress={()=>onChange(Math.min(max,value+1))} style={[ui.stepButton,value>=max&&ui.disabled]}><Ionicons name="add" size={25} color={C.text}/></Pressable>
 </View></View>;
}
export function EmptyState({icon='file-tray-outline',title,body,action,onAction}:{icon?:keyof typeof Ionicons.glyphMap;title:string;body:string;action?:string;onAction?:()=>void}) {
 return <View style={ui.empty}><Ionicons name={icon} size={36} color={C.textMuted}/><Text style={ui.emptyTitle}>{title}</Text><Text style={ui.emptyBody}>{body}</Text>{action&&onAction&&<PrimaryButton label={action} onPress={onAction}/>}</View>;
}
export function Skeleton({height=18,width='100%'}:{height?:number;width?:number|`${number}%`}) {
 const opacity=useRef(new Animated.Value(.45)).current;
 useEffect(()=>{const loop=Animated.loop(Animated.sequence([Animated.timing(opacity,{toValue:.9,duration:650,useNativeDriver:true}),Animated.timing(opacity,{toValue:.45,duration:650,useNativeDriver:true})]));loop.start();return()=>loop.stop();},[opacity]);
 return <Animated.View style={{height,width,backgroundColor:C.surfaceSubtle,borderRadius:8,opacity}}/>;
}
export function Toast({message,tone='success',onDismiss}:{message:string;tone?:'success'|'error';onDismiss:()=>void}) {
 useEffect(()=>{const timer=setTimeout(onDismiss,3200);return()=>clearTimeout(timer);},[onDismiss]);
 return <View accessibilityLiveRegion="polite" style={[ui.toast,{backgroundColor:tone==='success'?C.success:C.danger}]}><Text style={ui.toastText}>{message}</Text><Pressable accessibilityLabel="Dismiss" onPress={onDismiss}><Ionicons name="close" size={19} color="#fff"/></Pressable></View>;
}
export function DrixCard({children,style}:{children:ReactNode;style?:ViewStyle}) { return <View style={[ui.card,style]}>{children}</View>; }
const ui=StyleSheet.create({
 button:{minHeight:48,borderRadius:12,alignItems:'center',justifyContent:'center',paddingHorizontal:18,paddingVertical:12},primary:{backgroundColor:C.primary},secondary:{backgroundColor:C.surface,borderWidth:1,borderColor:C.border},disabled:{opacity:.4},buttonText:{fontSize:14,fontWeight:'500',color:C.onPrimary},
 pill:{alignSelf:'flex-start',borderRadius:999,paddingHorizontal:10,paddingVertical:5},pillText:{fontSize:11,fontWeight:'500'},
 banner:{borderRadius:12,padding:12,flexDirection:'row',alignItems:'center',gap:12},bannerTitle:{fontSize:13,fontWeight:'500'},bannerBody:{fontSize:12,marginTop:3,lineHeight:17},action:{minHeight:44,justifyContent:'center',paddingHorizontal:6},actionText:{fontSize:12,fontWeight:'500'},
 listRow:{minHeight:64,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10,borderBottomWidth:.5,borderBottomColor:C.borderSubtle},listIcon:{width:40,height:40,borderRadius:12,backgroundColor:C.surfaceSubtle,alignItems:'center',justifyContent:'center'},listTitle:{fontSize:14,color:C.text,fontWeight:'500'},listSubtitle:{fontSize:12,color:C.textSecondary,marginTop:3},
 stepper:{gap:8},stepLabel:{fontSize:12,color:C.textSecondary},stepControls:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},stepButton:{width:56,height:56,borderRadius:28,backgroundColor:C.surfaceSubtle,alignItems:'center',justifyContent:'center'},stepValue:{fontSize:36,fontWeight:'500',color:C.text,minWidth:56,textAlign:'center'},
 empty:{padding:28,alignItems:'center',gap:10},emptyTitle:{fontSize:17,fontWeight:'500',color:C.text},emptyBody:{fontSize:13,color:C.textSecondary,textAlign:'center',lineHeight:19},
 toast:{borderRadius:12,padding:14,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},toastText:{color:'#fff',fontSize:13,fontWeight:'500'},card:{backgroundColor:C.surface,borderRadius:16,borderWidth:.5,borderColor:C.border,padding:16,gap:12}
});
