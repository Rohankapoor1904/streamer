/**
 * ErrorBoundary
 * Catches React render errors and shows a recovery UI instead of crashing.
 * Logs errors to persistent AsyncStorage via the app logger.
 */

import React from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logError } from '../utils/logger';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    // Fire-and-forget log to AsyncStorage.
    logError('[ErrorBoundary] Caught error', {
      error: error?.message || String(error),
      stack: error?.stack,
      componentStack: errorInfo?.componentStack,
    }).catch(() => {});

    this.setState({ error, errorInfo });
  }

  // â”€â”€â”€ Handlers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  handleResetData = () => {
    Alert.alert(
      'Reset App Data',
      'This clears all downloads, settings, and addons. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              await AsyncStorage.clear();
            } catch (_) {}
            this.handleRetry();
          },
        },
      ],
    );
  };

  // â”€â”€â”€ Render â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const errorMessage = this.state.error?.message || 'An unexpected error occurred.';

    return (
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Icon */}
          <View style={styles.iconWrap}>
            <Ionicons name="warning-outline" size={56} color="#F87171" />
          </View>

          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.subtitle}>
            Your data is safe. Tap Retry to continue.
          </Text>

          {/* Error detail (dev only) */}
          {__DEV__ && this.state.error ? (
            <View style={styles.devBox}>
              <Text style={styles.devTitle}>Dev mode â€” error detail</Text>
              <Text style={styles.devText} selectable>{errorMessage}</Text>
              {this.state.errorInfo?.componentStack ? (
                <Text style={styles.devStack} selectable numberOfLines={12}>
                  {this.state.errorInfo.componentStack.trim()}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* Buttons */}
          <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={this.handleRetry}>
            <Ionicons name="refresh-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>Retry</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={this.handleResetData}>
            <Ionicons name="trash-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>Reset App Data</Text>
          </TouchableOpacity>

          <Text style={styles.hint}>
            If the problem keeps occurring, force-quit and reopen the app.
          </Text>
        </ScrollView>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  scroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  iconWrap: {
    width: 96,
    height: 96,
    borderRadius: 28,
    backgroundColor: 'rgba(248, 113, 113, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#F8FAFC',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  devBox: {
    width: '100%',
    backgroundColor: '#1E293B',
    borderRadius: 14,
    padding: 16,
    marginBottom: 24,
  },
  devTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F87171',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  devText: {
    fontSize: 12,
    color: '#E2E8F0',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    marginBottom: 8,
  },
  devStack: {
    fontSize: 10,
    color: '#64748B',
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    paddingVertical: 14,
    borderRadius: 14,
    marginBottom: 12,
  },
  btnPrimary: {
    backgroundColor: '#3B82F6',
  },
  btnDanger: {
    backgroundColor: '#EF4444',
  },
  btnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  hint: {
    marginTop: 8,
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
  },
});

export default ErrorBoundary;
