import React, { useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { updateUserPhoneAndName, uploadUserAvatar } from '@drixgo/shared';
import { usePassenger } from '../context/PassengerContext';
import { COLORS } from '../theme';

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    authUser,
    userProfile,
    signInEmail,
    signUpEmail,
    resendVerification,
    sendPasswordReset,
    logout,
    refreshProfile,
  } = usePassenger();

  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+27 ');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile) {
      setName(userProfile.displayName || '');
      setPhone(userProfile.phone || '+27 ');
    }
  }, [userProfile]);

  const handleAuthSubmit = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(email);
        setInfo('Password reset link sent. Check your email inbox.');
      } else if (mode === 'signin') {
        await signInEmail(email, password);
      } else {
        if (name.trim().length < 2) {
          throw new Error('Please enter your full name.');
        }
        const { needsEmailVerification } = await signUpEmail(name, phone, email, password);
        if (needsEmailVerification) {
          setInfo('Account created. Check your email to verify your address, then sign in.');
          setMode('signin');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarChange = async () => {
    if (!authUser) return;
    setAvatarBusy(true);
    setError(null);
    setInfo(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error('Allow photo-library access to choose your profile photo.');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.82,
      });
      const uri = !result.canceled ? result.assets[0]?.uri : undefined;
      if (!uri) return;
      await uploadUserAvatar(authUser.uid, uri);
      await refreshProfile();
      setInfo('Profile photo uploaded successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload your profile photo.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleProfileSave = async () => {
    if (!authUser) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await updateUserPhoneAndName(
        authUser.uid,
        name || authUser.displayName || 'DrixGO Commuter',
        phone
      );
      await refreshProfile();
      setInfo('Contact details saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={authModalOpen} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>
                {authUser ? 'Passenger Profile' : 'DrixGO Passenger'}
              </Text>
              <Text style={styles.headerSub}>The smarter way to move.</Text>
            </View>
            <Pressable onPress={() => setAuthModalOpen(false)} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={COLORS.white} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {authUser ? (
              <View style={styles.form}>
                <Pressable
                  onPress={() => void handleAvatarChange()}
                  disabled={avatarBusy}
                  style={{ alignSelf: 'center', alignItems: 'center', gap: 8, paddingVertical: 8 }}
                >
                  {userProfile?.avatarUrl ? (
                    <Image
                      source={{ uri: userProfile.avatarUrl }}
                      style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: COLORS.slate100 }}
                    />
                  ) : (
                    <View
                      style={{
                        width: 88,
                        height: 88,
                        borderRadius: 44,
                        backgroundColor: COLORS.slate100,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="person" size={36} color={COLORS.slate500} />
                    </View>
                  )}
                  <Text style={{ color: COLORS.navy800, fontSize: 12, fontWeight: '700' }}>
                    {avatarBusy ? 'Uploading photo…' : 'Add / change profile photo'}
                  </Text>
                </Pressable>

                <Text style={styles.metaText}>
                  Signed in as <Text style={styles.bold}>{authUser.email}</Text>
                </Text>

                {!authUser.emailVerified && (
                  <View style={styles.verifyBox}>
                    <Text style={styles.verifyText}>
                      Please verify your email to keep your DrixGO account secure.
                    </Text>
                    <View style={styles.verifyActions}>
                      <Pressable
                        onPress={async () => {
                          try {
                            await resendVerification();
                            setInfo('Verification email sent. Check your inbox.');
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Could not resend email.');
                          }
                        }}
                        style={styles.smallDarkBtn}
                      >
                        <Text style={styles.smallDarkBtnText}>Resend Email</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => void refreshProfile()}
                        style={styles.smallOutlineBtn}
                      >
                        <Text style={styles.smallOutlineBtnText}>I Verified</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="Your name"
                />

                <Text style={styles.label}>South African Mobile (+27)</Text>
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="+27 82 123 4567"
                />

                {error && <Text style={styles.errorBox}>{error}</Text>}
                {info && <Text style={styles.infoBox}>{info}</Text>}

                <Pressable disabled={busy} onPress={handleProfileSave} style={styles.primaryBtn}>
                  {busy ? (
                    <ActivityIndicator color={COLORS.navy900} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save Profile</Text>
                  )}
                </Pressable>

                <Pressable
                  onPress={async () => {
                    await logout();
                    setAuthModalOpen(false);
                  }}
                  style={styles.logoutBtn}
                >
                  <Ionicons name="log-out-outline" size={18} color={COLORS.red700} />
                  <Text style={styles.logoutText}>Sign Out</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.form}>
                <View style={styles.segment}>
                  <Pressable
                    onPress={() => {
                      setMode('signin');
                      setError(null);
                      setInfo(null);
                    }}
                    style={[styles.segmentBtn, mode === 'signin' && styles.segmentActive]}
                  >
                    <Text style={[styles.segmentText, mode === 'signin' && styles.segmentTextActive]}>
                      Sign In
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setMode('signup');
                      setError(null);
                      setInfo(null);
                    }}
                    style={[styles.segmentBtn, mode === 'signup' && styles.segmentActive]}
                  >
                    <Text style={[styles.segmentText, mode === 'signup' && styles.segmentTextActive]}>
                      Create Account
                    </Text>
                  </Pressable>
                </View>

                {mode === 'signup' && (
                  <>
                    <Text style={styles.label}>Full Name</Text>
                    <TextInput
                      style={styles.input}
                      value={name}
                      onChangeText={setName}
                      placeholder="e.g. Lerato Mokoena"
                    />
                    <Text style={styles.label}>Mobile Number (+27)</Text>
                    <TextInput
                      style={styles.input}
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      placeholder="+27 82 555 0194"
                    />
                  </>
                )}

                <Text style={styles.label}>Email Address</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="commuter@example.co.za"
                />

                {mode !== 'reset' && (
                  <>
                    <Text style={styles.label}>Password</Text>
                    <TextInput
                      style={styles.input}
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry
                      placeholder="Minimum 6 characters"
                    />
                  </>
                )}

                {error && <Text style={styles.errorBox}>{error}</Text>}
                {info && <Text style={styles.infoBox}>{info}</Text>}

                <Pressable disabled={busy} onPress={handleAuthSubmit} style={styles.primaryBtn}>
                  {busy ? (
                    <ActivityIndicator color={COLORS.navy900} />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {mode === 'reset'
                        ? 'Send Reset Link'
                        : mode === 'signin'
                          ? 'Sign In to DrixGO'
                          : 'Create Passenger Account'}
                    </Text>
                  )}
                </Pressable>

                {mode === 'signin' ? (
                  <Pressable
                    onPress={() => {
                      setMode('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    style={styles.linkBtn}
                  >
                    <Text style={styles.linkText}>Forgot your password?</Text>
                  </Pressable>
                ) : mode === 'reset' ? (
                  <Pressable
                    onPress={() => {
                      setMode('signin');
                      setError(null);
                      setInfo(null);
                    }}
                    style={styles.linkBtn}
                  >
                    <Text style={styles.linkText}>Back to Sign In</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,10,20,0.72)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    maxHeight: '88%',
  },
  header: {
    backgroundColor: COLORS.navy900,
    paddingHorizontal: 20,
    paddingVertical: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: COLORS.white, fontSize: 18, fontWeight: '800' },
  headerSub: { color: COLORS.slate300, fontSize: 12, marginTop: 2 },
  closeBtn: { padding: 6 },
  body: { padding: 20 },
  form: { gap: 12 },
  segment: {
    flexDirection: 'row',
    backgroundColor: COLORS.slate100,
    borderRadius: 12,
    padding: 4,
    marginBottom: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  segmentActive: { backgroundColor: COLORS.white },
  segmentText: { fontSize: 13, fontWeight: '600', color: COLORS.slate600 },
  segmentTextActive: { color: COLORS.navy900, fontWeight: '700' },
  metaText: { fontSize: 13, color: COLORS.slate600 },
  bold: { fontWeight: '700', color: COLORS.navy900 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.slate700, marginTop: 2 },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: COLORS.slate300,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 14,
    color: COLORS.navy900,
    backgroundColor: COLORS.white,
  },
  primaryBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.lime,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
  linkBtn: { alignItems: 'center', paddingVertical: 8 },
  linkText: { fontSize: 13, fontWeight: '600', color: COLORS.navy800 },
  logoutBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.red200,
    backgroundColor: COLORS.red50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  logoutText: { color: COLORS.red700, fontWeight: '700', fontSize: 14 },
  verifyBox: {
    backgroundColor: COLORS.amber100,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  verifyText: { fontSize: 12, color: '#92400E', lineHeight: 18 },
  verifyActions: { flexDirection: 'row', gap: 8 },
  smallDarkBtn: {
    backgroundColor: COLORS.navy900,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  smallDarkBtnText: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  smallOutlineBtn: {
    borderWidth: 1,
    borderColor: COLORS.navy900,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  smallOutlineBtnText: { color: COLORS.navy900, fontSize: 12, fontWeight: '700' },
  errorBox: {
    backgroundColor: COLORS.red50,
    color: COLORS.red700,
    padding: 12,
    borderRadius: 10,
    fontSize: 12,
  },
  infoBox: {
    backgroundColor: COLORS.emerald100,
    color: COLORS.emerald600,
    padding: 12,
    borderRadius: 10,
    fontSize: 12,
    fontWeight: '600',
  },
});
