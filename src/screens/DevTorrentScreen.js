import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useDownloadApp } from '../context/DownloadContext';
import { useTheme } from '../context/ThemeContext';
import { lightTheme, darkTheme } from '../styles/theme';
import Ionicons from '@expo/vector-icons/Ionicons';

const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const DEFAULT_HOST = 'localhost:3045';

// Public sample streams for testing VLC without requiring a gateway or debrid
const TEST_STREAMS = [
  { label: 'Big Buck Bunny (MP4/360p)', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
  { label: 'Elephant Dream (MP4)', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4' },
  { label: 'Sintel (MP4)', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4' },
];

export default function DevTorrentScreen() {
  const nav = useNavigation();
  const { settings } = useDownloadApp();
  const { theme: contextTheme } = useTheme();
  const theme = contextTheme || (settings?.darkMode ? darkTheme : lightTheme) || darkTheme;

  const [infoHash, setInfoHash] = useState('');
  const [host, setHost] = useState(DEFAULT_HOST);
  const [lastResp, setLastResp] = useState(null);
  const [directUrl, setDirectUrl] = useState('');

  useEffect(() => {
    AsyncStorage.getItem(GATEWAY_HOST_KEY).then((v) => { if (v && v.trim()) setHost(v); }).catch(() => { });
  }, []);

  const buildUrl = (path) => `http://${host}${path.startsWith('/') ? path : `/${path}`}`;

  const playGateway = () => {
    if (!infoHash.trim()) return Alert.alert('Missing', 'Enter an infoHash');
    const url = buildUrl(`/api/stream?infoHash=${encodeURIComponent(infoHash.trim())}`);
    nav.navigate('Player', { url, title: `Gateway ${infoHash.slice(0, 8)}` });
  };

  const apiCall = async (path) => {
    try {
      const res = await fetch(buildUrl(path));
      const body = await res.json().catch(() => null);
      setLastResp({ status: res.status, body });
    } catch (e) {
      setLastResp({ error: String(e) });
    }
  };

  const startDownload = () => {
    if (!infoHash.trim()) return Alert.alert('Missing', 'Enter an infoHash');
    apiCall(`/api/download?infoHash=${encodeURIComponent(infoHash.trim())}`);
  };

  const checkStatus = () => {
    if (!infoHash.trim()) return Alert.alert('Missing', 'Enter an infoHash');
    apiCall(`/api/download/status?infoHash=${encodeURIComponent(infoHash.trim())}`);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
          <TouchableOpacity style={styles.backBtn} onPress={() => nav.goBack()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: theme.colors.text }]}>Developer Tools</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          
          {/* Card 1: Torrent & Gateway Actions */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Torrent & Gateway Tools</Text>
            
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>Gateway Host</Text>
            <TextInput 
              style={[styles.input, { backgroundColor: theme.colors.inputBackground, color: theme.colors.text, borderColor: theme.colors.border }]} 
              value={host} 
              onChangeText={setHost} 
              autoCapitalize="none"
              placeholder="localhost:3045"
              placeholderTextColor={theme.colors.textTertiary}
            />

            <Text style={[styles.label, { color: theme.colors.textSecondary, marginTop: 12 }]}>InfoHash / Magnet Hash</Text>
            <TextInput 
              style={[styles.input, { backgroundColor: theme.colors.inputBackground, color: theme.colors.text, borderColor: theme.colors.border }]} 
              value={infoHash} 
              onChangeText={setInfoHash} 
              autoCapitalize="none"
              placeholder="Paste InfoHash here"
              placeholderTextColor={theme.colors.textTertiary}
            />

            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: theme.colors.success }]} onPress={playGateway}>
                <Ionicons name="play" size={16} color="#fff" />
                <Text style={styles.btnText}>Play stream (via Gateway)</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.row}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: theme.colors.warning }]} onPress={startDownload}>
                <Ionicons name="download-outline" size={16} color="#fff" />
                <Text style={styles.btnText}>Start Download</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: theme.colors.error }]} onPress={checkStatus}>
                <Ionicons name="information-circle-outline" size={16} color="#fff" />
                <Text style={styles.btnText}>Check Status</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Card 2: Test Player (Direct URL) */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Test Player (Direct URL)</Text>
            <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>Paste any HTTP/HTTPS video URL to test VLC playback directly</Text>
            <TextInput
              style={[styles.input, { backgroundColor: theme.colors.inputBackground, color: theme.colors.text, borderColor: theme.colors.border }]}
              value={directUrl}
              onChangeText={setDirectUrl}
              autoCapitalize="none"
              placeholder="https://example.com/video.mp4"
              placeholderTextColor={theme.colors.textTertiary}
            />
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: theme.colors.primary }]}
                onPress={() => {
                  const u = directUrl.trim();
                  if (!u) return Alert.alert('Missing', 'Enter a direct HTTP video URL');
                  nav.navigate('Player', { url: u, title: 'Direct URL Test' });
                }}
              >
                <Ionicons name="play-outline" size={16} color="#fff" />
                <Text style={styles.btnText}>Play Direct URL</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Card 3: Quick Test Streams */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Quick Test Streams</Text>
            <Text style={[styles.hint, { color: theme.colors.textSecondary, marginBottom: 8 }]}>Tap to load and play public test streams</Text>
            {TEST_STREAMS.map((t) => (
              <TouchableOpacity
                key={t.url}
                style={[styles.streamRowBtn, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border }]}
                onPress={() => {
                  setDirectUrl(t.url);
                  nav.navigate('Player', { url: t.url, title: t.label });
                }}
              >
                <Ionicons name="videocam-outline" size={18} color={theme.colors.primary} />
                <Text style={[styles.streamRowText, { color: theme.colors.text }]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Card 4: Last Response Box */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, marginBottom: 40 }]}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Last Response</Text>
            <View style={[styles.respBox, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border }]}>
              <ScrollView style={{ maxHeight: 200 }}>
                <Text selectable style={{ color: theme.colors.text, fontSize: 13, fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' }}>
                  {lastResp ? JSON.stringify(lastResp, null, 2) : 'No calls yet'}
                </Text>
              </ScrollView>
            </View>
          </View>
          
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  content: { padding: 16 },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  label: { fontSize: 13, fontWeight: '600', marginTop: 8 },
  hint: { fontSize: 13, lineHeight: 18, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    marginTop: 6,
  },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  streamRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  streamRowText: { fontSize: 13, fontWeight: '600' },
  respBox: { marginTop: 8, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 120 },
});
