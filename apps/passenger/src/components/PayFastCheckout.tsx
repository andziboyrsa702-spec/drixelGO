import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { getApp } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';
import WebView from 'react-native-webview';
import { COLORS } from '../theme';
import { createSupabasePayfastCheckout, supabase } from '@drixgo/shared';

type CheckoutResponse = {
  actionUrl: string;
  fields: Record<string, string>;
  paymentId: string;
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function PayFastCheckout({
  visible,
  bookingId,
  onClose,
}: {
  visible: boolean;
  bookingId: string;
  onClose: () => void;
}) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!visible || !bookingId) return;
    let active = true;
    setHtml(null);
    setError(null);
    setSubmitted(false);
    const createCheckout = async (): Promise<CheckoutResponse> => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) return createSupabasePayfastCheckout(bookingId);
      // Keep the existing Firebase checkout during the staged account migration.
      const legacyCheckout = httpsCallable<{ bookingId: string }, CheckoutResponse>(
        getFunctions(getApp(), 'us-central1'),
        'createPayfastCheckout',
      );
      const { data } = await legacyCheckout({ bookingId });
      return data;
    };
    createCheckout()
      .then((data) => {
        if (!active) return;
        const inputs = Object.entries(data.fields)
          .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`)
          .join('');
        setHtml(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><form id="payfast" method="post" action="${escapeHtml(data.actionUrl)}">${inputs}</form><script>document.getElementById('payfast').submit();</script></body></html>`);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not start secure checkout.');
      });
    return () => { active = false; };
  }, [visible, bookingId]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Secure PayFast checkout</Text>
            <Text style={styles.subtitle}>Your payment is processed by PayFast</Text>
          </View>
          <Pressable onPress={onClose} style={styles.close}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>
        {error ? (
          <View style={styles.message}>
            <Text style={styles.error}>{error}</Text>
            <Pressable onPress={onClose} style={styles.action}><Text style={styles.actionText}>Return to trips</Text></Pressable>
          </View>
        ) : submitted ? (
          <View style={styles.message}>
            <Text style={styles.title}>Payment submitted</Text>
            <Text style={styles.subtitle}>DrixGO is waiting for PayFast's verified payment confirmation. Your receipt will update automatically.</Text>
            <Pressable onPress={onClose} style={styles.action}><Text style={styles.actionText}>Return to trips</Text></Pressable>
          </View>
        ) : html ? (
          <WebView
            source={{ html }}
            originWhitelist={['*']}
            javaScriptEnabled
            onNavigationStateChange={(state) => {
              if (state.url.includes('/payment/success')) setSubmitted(true);
              if (state.url.includes('/payment/cancel')) setError('You cancelled the PayFast checkout.');
            }}
            startInLoadingState
            renderLoading={() => <ActivityIndicator style={styles.loading} color={COLORS.navy900} />}
          />
        ) : (
          <View style={styles.message}>
            <ActivityIndicator size="large" color={COLORS.navy900} />
            <Text style={styles.subtitle}>Preparing secure checkout…</Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.white },
  header: { padding: 16, paddingTop: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.slate200 },
  title: { fontSize: 16, fontWeight: '900', color: COLORS.navy900 },
  subtitle: { marginTop: 4, fontSize: 12, color: COLORS.slate600 },
  close: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: COLORS.slate100 },
  closeText: { fontWeight: '800', color: COLORS.navy900 },
  message: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 12 },
  error: { fontSize: 13, color: COLORS.red700, textAlign: 'center' },
  action: { backgroundColor: COLORS.navy900, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 12 },
  actionText: { color: COLORS.white, fontWeight: '800' },
  loading: { flex: 1 },
});
