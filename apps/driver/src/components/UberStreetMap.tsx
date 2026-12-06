import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import {
  buildUberMapHtml,
  UberMapHubMarker,
  UberMapPayload,
} from '@drixgo/shared';

interface UberStreetMapProps {
  payload: UberMapPayload;
  recenterKey?: number;
  onHubPress?: (hub: UberMapHubMarker) => void;
}

export function UberStreetMap({
  payload,
  recenterKey = 0,
  onHubPress,
}: UberStreetMapProps) {
  const webRef = useRef<WebView | null>(null);
  const readyRef = useRef(false);
  const initialCenterRef = useRef(payload.center);

  const html = useMemo(() => buildUberMapHtml(initialCenterRef.current), []);

  const pushState = (data: UberMapPayload & { recenterTrigger?: boolean }) => {
    if (!readyRef.current || !webRef.current) return;
    const serialized = JSON.stringify(data).replace(/</g, '\\u003c');
    webRef.current.injectJavaScript(`window.updateUberMap && window.updateUberMap(${serialized}); true;`);
  };

  useEffect(() => {
    pushState(payload);
  }, [payload]);

  useEffect(() => {
    if (recenterKey > 0 && readyRef.current && webRef.current) {
      webRef.current.injectJavaScript(
        `window.recenterUberMap && window.recenterUberMap(${payload.center.lat}, ${payload.center.lng}, 15); true;`
      );
    }
  }, [recenterKey]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        type: string;
        hub?: UberMapHubMarker;
      };
      if (msg.type === 'hubPress' && msg.hub) {
        onHubPress?.(msg.hub);
      }
    } catch {
      // ignore
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        source={{ html, baseUrl: 'https://drixgo.app' }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        onLoadEnd={() => {
          readyRef.current = true;
          pushState({ ...payload, recenterTrigger: true });
        }}
        onMessage={handleMessage}
        style={styles.webview}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F3F4F6' },
  webview: { flex: 1, backgroundColor: '#F3F4F6' },
});
