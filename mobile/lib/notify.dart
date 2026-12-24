import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'homelab.dart';
import 'theme.dart';

/// Server notifications on this phone (android Push.kt). Quiet where there is none (tests, other platforms).
const _push = MethodChannel('homelab/push');

Future<({bool possible, bool decided, bool on})> pushState() async {
  try {
    final s = await _push.invokeMapMethod<String, bool>('state') ?? const {};
    return (possible: s['possible'] == true, decided: s['decided'] == true, on: s['on'] == true);
  } catch (_) {
    return (possible: false, decided: false, on: false);
  }
}

/// Joins this phone to the Pi's channel; Android asks for permission the first time. Returns what went wrong, or ''.
Future<String> pushOn(NotifyInfo info) async {
  if (!info.ready) return 'The server has no phone notifications set up yet';
  try {
    return await _push.invokeMethod<bool>('enable', {'topic': info.topic, 'key': info.key}) == true ? '' : 'Android blocks notifications from Homelab. Allow them in the phone\'s settings, then try again.';
  } on PlatformException catch (e) {
    return e.message ?? 'Notifications could not be turned on';
  } catch (_) {
    return 'This device has no push notifications';
  }
}

/// [remember]: turned off with the switch, so don't turn it on again by itself. Signing out forgets everything.
Future<void> pushOff({bool remember = false}) async {
  try {
    await _push.invokeMethod('disable', remember);
  } catch (_) {}
}

/// Once after signing in: turn notifications on unless they were turned off here, and refresh the key if the Pi has a new one.
Future<void> autoPush(Api api) async {
  final s = await pushState();
  if (!s.possible || (s.decided && !s.on)) return;
  try {
    await pushOn(await api.notifyInfo());
  } catch (_) {} // an older dashboard, or no answer: next start
}

/// This phone's own switch, one per kind of notification (the same ones the web dashboard shows), and a test.
class NotifySettings extends StatefulWidget {
  const NotifySettings({super.key, required this.api, required this.say});
  final Api api;
  final void Function(String) say;

  @override
  State<NotifySettings> createState() => _NotifySettingsState();
}

// the last answer, so reopening the panel draws the switches at once instead of growing them in
NotifyInfo? _lastInfo;
bool _lastHere = false, _lastPossible = false;

class _NotifySettingsState extends State<NotifySettings> {
  NotifyInfo? info = _lastInfo;
  String problem = '';
  bool here = _lastHere, possible = _lastPossible, busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final s = await pushState();
    try {
      final i = await widget.api.notifyInfo();
      _lastInfo = i;
      _lastHere = s.on;
      _lastPossible = s.possible;
      if (mounted) setState(() => (info = i, here = s.on, possible = s.possible, problem = ''));
    } on ApiError catch (e) {
      if (mounted) setState(() => problem = e.message);
    } catch (_) {
      if (mounted) setState(() => problem = 'The server did not answer');
    }
  }

  Future<void> _work(Future<String> Function() job) async {
    setState(() => busy = true);
    var said = '';
    try {
      said = await job();
    } on ApiError catch (e) {
      said = e.message;
    } catch (_) {
      said = 'The server did not answer';
    }
    await _load();
    if (!mounted) return;
    setState(() => busy = false);
    if (said.isNotEmpty) widget.say(said);
  }

  @override
  Widget build(BuildContext context) {
    final i = info;
    Widget row(String title, String about, bool on, ValueChanged<bool>? change) => SwitchListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(title, style: const TextStyle(fontSize: 14)),
      subtitle: Text(about, style: small),
      value: on,
      onChanged: busy ? null : change,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        row(
          'Notifications on this phone',
          problem.isNotEmpty
              ? problem
              : i == null
              ? 'Reading the settings'
              : !i.ready
              ? 'Not connected yet: the server\'s outside watcher is not set up.'
              : !possible
              ? 'This device has no push notifications.'
              : 'They arrive even when the app is closed.',
          here,
          i == null || !i.ready || !possible ? null : (v) => _work(() async => v ? pushOn(i) : pushOff(remember: true).then((_) => '')),
        ),
        if (i != null) ...[
          const Divider(height: 12),
          const Padding(padding: EdgeInsets.only(top: 4), child: Text('For every phone', style: small)),
          for (final t in i.types)
            row(t.name, t.about, t.on, (v) => _work(() async {
              await widget.api.notifySet({'set': '${t.id}=${v ? 'on' : 'off'}'});
              return '';
            })),
          const SizedBox(height: 4),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: busy || !i.ready
                  ? null
                  : () => _work(() async {
                      await widget.api.notifySet({'test': true});
                      return here ? 'Sent. It should arrive within a few seconds.' : 'Sent, but notifications are off on this phone.';
                    }),
              icon: const Icon(LucideIcons.bellRing, size: 15),
              label: const Text('Send a test'),
            ),
          ),
        ],
      ],
    );
  }
}
