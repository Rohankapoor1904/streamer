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
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { reportCrash } from '../utils/logger';
import { resetToHome } from '../navigation/navigationRef';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null, showDetails: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    // Report crash to persistent storage and crash reporting service.
    reportCrash(error, {
      componentStack: errorInfo?.componentStack,
    }).catch(() => {});

    this.setState({ error, errorInfo });
  }

  // ─── Handlers ─────────────────────────────────────────────────────────────

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null, showDetails: false });
  };

  handleGoHome = () => {
    resetToHome();
    this.setState({ hasError: false, error: null, errorInfo: null, showDetails: false });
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

          {/* Error detail (dev mode or user toggled in release) */}
          {this.state.error ? (
            <View style={{ width: '100%', marginBottom: 16 }}>
              {__DEV__ || this.state.showDetails ? (
                <View style={styles.devBox}>
                  <Text style={styles.devTitle}>{__DEV__ ? 'Dev mode — error detail' : 'Error Details'}</Text>
                  <Text style={styles.devText} selectable>{errorMessage}</Text>
                  {this.state.errorInfo?.componentStack ? (
                    <Text style={styles.devStack} selectable numberOfLines={12}>
                      {this.state.errorInfo.componentStack.trim()}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              <TouchableOpacity
                style={styles.detailsToggle}
                onPress={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
              >
                <Text style={styles.detailsToggleText}>
                  {this.state.showDetails ? 'Hide Error Details' : 'Show Error Details'}
                </Text>
                <Ionicons
                  name={this.state.showDetails ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color="#94A3B8"
                />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Buttons */}
          <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={this.handleRetry}>
            <Ionicons name="refresh-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>Retry</Text>
          </TouchableOpacity>

          <TouchableOpacity style={[styles.btn, styles.btnHome]} onPress={this.handleGoHome}>
            <Ionicons name="home-outline" size={18} color="#fff" />
            <Text style={styles.btnText}>Return to Home</Text>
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
    fontWeight: '700',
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
  btnHome: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  btnDanger: {
    backgroundColor: '#EF4444',
  },
  btnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  detailsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  detailsToggleText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
  },
  hint: {
    marginTop: 8,
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
  },
});

export default ErrorBoundary;
