import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'theme.dart';

// The fingerprint lock (the same idea as Montrack's). It covers the app; the login itself doesn't change.

const _store = FlutterSecureStorage();
const _key = 'lock';
final lockOn = ValueNotifier<bool>(false);

/// Signs out from the lock screen, for when the phone can't unlock it any more. Start sets it.
Future<void> Function()? forgetLogin;

/// Asks for a fingerprint or face, or the phone's PIN or pattern as a fallback. Null when it's the owner, an empty text
/// when they cancelled, else what's wrong. Tests swap it.
Future<String?> Function() askOwner = () async {
  try {
    return await LocalAuthentication().authenticate(localizedReason: 'Unlock homelab', persistAcrossBackgrounding: true) ? null : '';
  } on LocalAuthException catch (e) {
    return switch (e.code) {
      LocalAuthExceptionCode.noCredentialsSet => 'This phone has no fingerprint or screen lock yet. Set one up in Android settings first.',
      LocalAuthExceptionCode.temporaryLockout || LocalAuthExceptionCode.biometricLockout => 'Too many tries. Wait a moment, then try again.',
      _ => '',
    };
  } catch (_) {
    return 'The fingerprint check is not available right now.';
  }
};

/// With the lock on, the app switcher shows a blank card instead of the dashboard (Android 13 and newer).
void _apply(bool on) {
  lockOn.value = on;
  const MethodChannel('homelab/widget').invokeMethod('hideInRecents', on).catchError((_) => null);
}

/// Turning it on or off both need the owner: on, so nobody locks themselves out; off, so nobody else can remove it.
Future<String?> setLock(bool on) async {
  final problem = await askOwner();
  if (problem != null) return problem;
  await _store.write(key: _key, value: on ? '1' : '0');
  _apply(on);
  return null;
}

/// Covers everything, open dialogs included, until the owner unlocks it: at every start, and after a minute away.
class LockGate extends StatefulWidget {
  const LockGate({super.key, required this.child, this.now = DateTime.now});
  final Widget child;
  final DateTime Function() now;

  @override
  State<LockGate> createState() => _LockGateState();
}

class _LockGateState extends State<LockGate> {
  bool ready = false, locked = false, busy = false;
  String problem = '';
  DateTime? away;
  late final AppLifecycleListener _life;

  @override
  void initState() {
    super.initState();
    _life = AppLifecycleListener(
      onHide: () {
        if (!busy) away = widget.now(); // the fingerprint sheet itself can hide the app
      },
      onShow: () {
        final since = away;
        away = null;
        if (lockOn.value && !busy && !locked && since != null && widget.now().difference(since) >= const Duration(minutes: 1)) {
          setState(() => locked = true);
          _unlock();
        }
      },
    );
    _store.read(key: _key).catchError((_) => null).then((v) {
      if (!mounted) return;
      _apply(v == '1');
      setState(() {
        ready = true;
        locked = lockOn.value;
      });
      if (locked) _unlock();
    });
  }

  @override
  void dispose() {
    _life.dispose();
    super.dispose();
  }

  Future<void> _unlock() async {
    if (busy) return;
    busy = true;
    final answer = await askOwner();
    busy = false;
    if (!mounted) return;
    setState(() {
      locked = answer != null;
      problem = answer ?? '';
    });
  }

  Future<void> _signOut() async {
    await forgetLogin?.call();
    await _store.write(key: _key, value: '0').catchError((_) {});
    _apply(false);
    if (mounted) setState(() => locked = false);
  }

  @override
  Widget build(BuildContext context) {
    final cover = !ready || locked;
    // The app stays underneath, so locking doesn't lose your place.
    return Stack(
      children: [
        ExcludeFocus(
          excluding: cover,
          child: ExcludeSemantics(excluding: cover, child: widget.child),
        ),
        if (cover)
          Positioned.fill(
            child: Material(
              color: ground,
              // Nothing shows until we know whether the lock is on.
              child: !ready
                  ? null
                  : SafeArea(
                      child: Center(
                        child: SingleChildScrollView(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(LucideIcons.fingerprint, size: 48, color: accent),
                              const SizedBox(height: 20),
                              Semantics(
                                header: true,
                                child: const Text('homelab is locked', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, letterSpacing: -0.3)),
                              ),
                              const SizedBox(height: 8),
                              Semantics(
                                liveRegion: problem.isNotEmpty,
                                child: Text(
                                  problem.isEmpty ? 'Use your fingerprint or screen lock to open it.' : problem,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(color: problem.isEmpty ? muted : warn, height: 1.45),
                                ),
                              ),
                              const SizedBox(height: 28),
                              FilledButton.icon(onPressed: _unlock, icon: const Icon(LucideIcons.fingerprint, size: 18), label: const Text('Unlock')),
                              const SizedBox(height: 8),
                              TextButton(
                                onPressed: _signOut,
                                style: TextButton.styleFrom(foregroundColor: muted),
                                child: const Text('Sign out and use my password'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
            ),
          ),
      ],
    );
  }
}
